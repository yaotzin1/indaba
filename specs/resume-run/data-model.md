# Data model: Resume a failed or escalated run

Everything here is runtime state under `.indaba/` (gitignored) or an attribute on a span. Nothing is written into the
project's tracked files.

## What is read from the original run

Read only; the original's files are never opened for writing.

| Source | Gives |
| :--- | :--- |
| `.indaba/traces/<traceId>.events.jsonl` | the run's final status; each step's last status and reason (`step_status`); the root and step spans' attributes (`span_started`, `span_ended`); the `inputs_resolved` event |
| `.indaba/traces/<traceId>.board.jsonl` | the board's records, for `RunBoard.replay` |
| `.indaba/runs/<traceId>/landings.json` and `landings/` | the landed changes, in order |
| `.indaba/baselines/<taskId>/<stepId>.json` | the persisted guard baseline of a step |
| the workflow file at `indaba.workflow.source` (or the file the person names) | the parsed steps, for comparison |

A record that does not parse becomes an `unknown` record and makes the run not resumable (`recorded_before_resume`); it is never
guessed.

## Where a guard baseline is found (AC-14)

For each step the resume reads, by guard digest, which task saved the baseline and at which position. It starts from
`indaba.run.resume.baselines` of the original's root span, and what the original's own step spans record
(`indaba.step.baseline_guards`) replaces the carried entry for the same guard. The baseline files are not copied. A chain
therefore depends on the `.indaba/baselines/<taskId>/` folder of the run that first took a baseline, and the step fails
closed when that file is gone.

## `.indaba/runs/<traceId>/`

```ts
/** `landings.json`: written atomically (a temporary file in the same directory, then a rename) by `LandingRecorder` only. */
export interface LandingIndex {
  readonly version: 1;                       // anything else is not resumable
  readonly traceId: string;                  // the run that wrote it
  readonly baseCommit: string;               // the full object id the run worktree was created from
  readonly landings: readonly {
    readonly seq: number;                    // from 1, in the order the landings were applied to the run worktree
    readonly stepId: string;
    readonly file: string;                   // `landings/<seq>-<stepId>.patch`, relative to this folder
    readonly bytes: number;
    readonly sha256: string;                 // of the patch file's bytes, lowercase hexadecimal
    readonly carriedFrom?: string;           // set when a resume copied this landing from the run it continued (AC-24)
  }[];
  /** Set when a landing was too large to keep; the run is then not resumable (AC-05). */
  readonly incomplete?: { readonly stepId: string; readonly reason: 'landing_too_large' | 'write_failed' };
}
```

Rules:

- A patch file is the binary diff between two snapshots of the run worktree, before and after one completed step
  (`git write-tree`, then `git diff --binary`). It is written after the step's change is in the worktree. It is kept and
  applied byte for byte, because a file git treats as text need not be UTF-8.
- The file name is made of a sequence number and a step id that the parser has already restricted to `[A-Za-z0-9_-]`; it is
  checked again where the path is built, and the folder is `.indaba/runs/<traceId>` with `traceId` checked by `isRunId`.
- **Never holds** a prompt, an output text, an input value, an environment value or a path outside the project. It does hold
  **file content** (that is what a patch is), which is why it is never put in a trace, a log, a report or an HTTP answer, and
  why the folder is created with the owner's permissions only where the platform allows it.
- **Bounds.** A landing over `MAX_LANDING_BYTES` or a run over `MAX_RUN_LANDING_BYTES` sets `incomplete` and stops writing;
  recording never fails the run (AC-05).
- **Lifetime.** Created with the run's first landing. Removed when the run **completes** (a completed run is not resumable).
  Kept for a `failed`, `escalated` or `cancelled` run until a person removes the folder (C-07). A resume copies the landings it
  reuses into its own folder (`carriedFrom`), so removing an older run's folder never breaks a newer one (AC-24).
- **Limit stated plainly.** Files under `.indaba/` inside an isolated worktree are excluded from every landing (`diff()` resets
  `.indaba`), so they are not restored.

## Attributes recorded on the original run (new, AC-01 to AC-03)

See [`events.md`](events.md). The shape of the digests:

- `indaba.workflow.sha256`: SHA-256 of the file's bytes.
- `indaba.step.definition_digest`: SHA-256 of the canonical JSON (keys sorted, no whitespace) of the parsed `StepDefinition`
  together with the roles it names (`role`, `consensus_with`, `arbiter`) and the defaults that apply, so a change to a role
  that a step uses changes that step's digest.
  The canonical form is the one `specs/workflow-inputs` uses for `canonicalInputs`, extended to a step; stage 3 task T-04
  fixes the exact field list and a test pins it.
- `indaba.workflow.header_digest`: SHA-256 of the canonical JSON of the workflow's non-step part: `name`, `artifacts`, `inputs`
  declarations, `owners`, `max_parallel`, `max_waits`, `mcp` servers and `defaults`. Roles are **not** part of it: a role counts
  only through the digests of the steps that name it, so changing the role of a step that has yet to run is accepted.

## The comparison (AC-17)

```ts
export interface WorkflowComparison {
  readonly outcome: 'same' | 'changed_in_steps_that_run' | 'changed_where_it_matters';
  readonly changedSteps: readonly string[];       // steps whose definition digest differs
  readonly headerChanged: boolean;
  readonly reusedSetChanged: boolean;             // a reused step id removed, or its dependencies changed
}
```

`changed_where_it_matters` is the refusal `workflow_changed`: any reused step in `changedSteps`, `headerChanged` or
`reusedSetChanged`. A step id **added** to the file that depends only on reused steps is a step that will run (it was never
run); a step id **removed** that was not reused is accepted and shown.

## The new run

The resumed run is an ordinary run with:

- a new task id and trace id;
- `.indaba/traces/<newTraceId>.board.jsonl` starting with the carried-over accepted posts, each marked with the original's trace
  id, followed by the new run's own posts with the next `seq`;
- `.indaba/runs/<newTraceId>/` holding the copied landings and its own;
- a fresh `StepState` per step, with the reused steps set by `restore` and the others `PENDING`.

## State that is not restored (said plainly)

| State | Why not | What happens |
| :--- | :--- | :--- |
| The run worktree itself | Destroyed at the end of the original run | Rebuilt from the base commit and the landings (AC-09) |
| `text` input values | Never recorded (`workflow-inputs` C-10) | Supplied again; the digest must match (AC-13) |
| Retry counters, pending retry feedback, stall counters, waits | In memory; retry isolation | Start at zero; the resumed step has its full budget (AC-15) |
| Ownership requests and contest state | In memory | Not restored; steps that ran at the same time are not re-contested because they are reused |
| A debate's transcript and ledger of the running debate | In memory; `.indaba/artifacts/*.transcript.md` is under `.indaba/` of a worktree | A stopping debate restarts from round 1; `.indaba-decisions/` (committed) is unaffected |
| Files under `.indaba/` of an isolated worktree | Excluded from landings | A later step that reads one fails as it would for any missing input |
| The effects of a shell step outside the checkout | Not observable by Indaba | Left as they are; stated in the confirmation (AC-18) |
| The output text of a step | Redacted and possibly cut in the trace | Not read; no later step reads it (AC-12) |
| The options of the original command line (`--permissions`, `--timeout`, `--parallel`, `--confirm`) | Not recorded | Given again to `resume`; the confirmation shows what applies |

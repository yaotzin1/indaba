# API surface contract: Resume a failed or escalated run

> **Immutable during stage 6.** Nothing locks this file; it holds because agents hold it. An implementation that finds
> this wrong stops and returns to stage 3; it does not edit this file.

## Semver classification

**Minor (below 1.0).** Everything below is additive: a new command and four new options, new exports, new optional members of
existing types, new span attributes and one new event, one new HTTP resource and two new optional fields of existing
answers. No existing export, field, option, attribute or route changes its name, type or meaning. Classification by the rules
of `.agents/skills/api-surface`:

| Change | Class |
| :--- | :--- |
| `indaba resume` and `--from`, `--yes`, `--check`, `--source-path` | minor (new CLI surface) |
| New exports of `@indaba/core` and `@indaba/engine` | minor |
| `StepState.restore` (new method on an exported class) | minor |
| New span attributes and `indaba.run.resumed` | minor (nothing is renamed) |
| New members of `RunSummary`, `RunState` and `RunResponse`, all optional | minor |
| New resource `POST /api/v1/runs/{id}/resume` and new error codes | minor; `CONTRACT_VERSION` takes its next minor (`1.13.0` before R2, and `1.14.0` with it) |
| `WorkflowEngine` writes `.indaba/runs/<traceId>/` and records the attributes of AC-01 to AC-03 for every run | minor: new files and attributes, no change in what a run does |

The list of refusal codes is a closed union that readers must treat as open: a reader that meets an unknown `reason` shows the
plain-words message the answer carries. Adding a code later is then a minor.

## `@indaba/core`

Types and one pure function; no `node:` import, no I/O.

```ts
/** Why a run cannot be resumed. A reader treats an unknown member as "not resumable, see the message". */
export type ResumeRefusalCode =
  | 'run_not_found'
  | 'run_completed'
  | 'run_cancelled'
  | 'run_not_ended'
  | 'recorded_before_resume'
  | 'landing_missing'
  | 'landing_damaged'
  | 'landing_too_large'
  | 'expanded_graph'
  | 'resume_depth_exceeded'
  | 'workflow_not_found'
  | 'workflow_invalid'
  | 'workflow_changed'
  | 'inputs_changed'
  | 'inputs_required'
  | 'base_commit_missing'
  | 'landing_does_not_apply'
  | 'step_mismatch';

export interface ResumeRefusal {
  readonly code: ResumeRefusalCode;
  /** Plain words a person can act on. Never a path, a secret or file content. */
  readonly message: string;
  /** The step the refusal is about, when it is about one. */
  readonly stepId?: string;
}

/** What a resume would do, computed without changing anything. */
export interface ResumePlan {
  /** The first step, in declaration order, whose last status was FAILED or ESCALATED. */
  readonly stoppingStep: string;
  /** Steps whose result is reused and that are not run again, in the order they completed. */
  readonly reused: readonly string[];
  /** Steps that will run, in the order the engine would run them. */
  readonly willRun: readonly string[];
  /** Steps of `willRun` whose definition differs from the recorded one (AC-17). */
  readonly changedSteps: readonly string[];
  /** Reused steps that are `shell` steps: they are not run again and their outside effects stay as they are (AC-18). */
  readonly reusedShellSteps: readonly string[];
  /** The stopping step is a shell step, so AC-19's acknowledgement applies. */
  readonly rerunNeedsAcknowledgement: boolean;
  /** Commits between the recorded base and the project's `HEAD`; undefined when it could not be counted. */
  readonly baseMovedBy: number | undefined;
  /** The recorded base commit, abbreviated to 12 characters for display. */
  readonly baseCommit: string;
}

export type ResumeAssessment =
  | { readonly resumable: true; readonly plan: ResumePlan }
  | { readonly resumable: false; readonly refusal: ResumeRefusal };

export const MAX_RESUME_DEPTH = 5;           // a starting value, not a measurement
export const MAX_LANDING_BYTES = 33554432;   // 32 MiB per landing; a starting value
export const MAX_RUN_LANDING_BYTES = 268435456; // 256 MiB per run; a starting value
export const RESUME_STEP_REASON = 'Reused from run <id>: not run again.'; // the template; <id> is the original trace id

// StepState gains one method (the same one `specs/step-budgets` plans; whichever feature lands first adds it):
//   restore(status: StepStatus, attempts: number, reason?: string): void
// It sets the state without the transition check and is called only by the engine's resume start.
```

`StepStatusChanged` is unchanged: the reused step's record is emitted with `from: PENDING`, `to: COMPLETED` and the reason
above, which the transition table does not allow for a run, and is allowed here only through `restore`.

### The web contract (`packages/core/src/web-contract`, types only)

```ts
// RunSummary gains two optional members:
//   readonly resumedFrom?: string;               // trace id of the run this one continues
//   readonly resumedBy?: readonly string[];      // trace ids of the runs that continued this one, newest first, at most 10

// RunState and RunSnapshot gain one optional member (the type is `RunResumeLink`):
//   readonly resume?: {
//     readonly from: string;                      // original trace id
//     readonly step: string;                      // the step the resume started at
//     readonly reused: readonly string[];         // step ids not run in this run (a bounded number)
//     readonly depth: number;
//   };

// StepView gains one optional member:
//   readonly reused?: { readonly fromRun: string };   // set for a step shown COMPLETED but not run in this run; its cost is not a zero

/** What the page needs to show or hide the button. */
export interface ResumeOffer {
  readonly available: boolean;
  /** Present when `available`. */
  readonly plan?: ResumePlan;
  /** Present when not `available`. */
  readonly refusal?: ResumeRefusal;
}

// RunResponse gains one optional member:
//   readonly resume?: ResumeOffer;     // absent from a server that does not offer resume; the page then shows no button

export interface ResumeRunRequest {
  /** The step the person read; it must be the stopping step (AC-07). */
  readonly step: string;
  /** The `contentHash` of a `confirmation_required` answer, as for a start. */
  readonly confirmedHash?: string;
  /** The hash of the file whose `full` steps the person saw listed, as for a start. */
  readonly fullAccessConfirmedHash?: string;
  /** Readiness items confirmed for this run, as for a start. */
  readonly confirmed?: readonly string[];
  /** True when the person ticked the acknowledgement of AC-19. Never defaulted by the page. */
  readonly rerunAcknowledged?: boolean;
}
// The response is `StartRunResponse` (`{ startId }`); the page follows `GET /api/v1/starts/{startId}`.

export interface NotResumable extends ApiError {
  readonly code: 'not_resumable';
  readonly refusal: ResumeRefusal;
}
export interface StepMismatch extends ApiError {
  readonly code: 'step_mismatch';
  readonly stoppingStep: string;
}
export interface WorkflowChangedForResume extends ApiError {
  readonly code: 'workflow_changed';
  /** One plain sentence per change: which step, or the header. */
  readonly changes: readonly string[];
}
export interface RerunAcknowledgementRequired extends ApiError {
  readonly code: 'rerun_acknowledgement_required';
  readonly stepId: string;
  readonly commands: readonly string[];   // the stopping shell step's commands and `touches`, cut to bounded length
}
// `confirmation_required` and `full_access_required` are the existing answers; `confirmation_required` carries, for a
// resume, the `use` of only the steps that will run.
```

## `@indaba/engine`

```ts
export interface ResumeSource { /* the original run as read from disk; see data-model.md */ }
// `ResumeDecision`, the refusal of `decideResume`, takes an optional `changes: readonly string[]` for `workflow_changed`.
// `ResumeSource.baselines`: by step id, then by guard digest, a `RecordedBaseline`.
export interface RecordedBaseline {
  readonly taskId: string;  // the task whose folder under .indaba/baselines/ holds the file
  readonly index: number;   // the guard's position in the step when the baseline was taken
}
// A resumed run's root span carries these on as `indaba.run.resume.baselines` (events.md).

/** Reads the original's records and files and decides, changing nothing (AC-04, AC-06 to AC-08, AC-17). */
export function assessResume(input: {
  readonly projectDir: string;
  readonly runId: string;                       // checked with isRunId
  readonly workflowSource: { readonly bytes: Uint8Array; readonly relativePath: string } | undefined;
  readonly inputs: ResolvedInputs | undefined;  // the values supplied now, or undefined when only asking what is possible
  readonly step?: string;
  readonly source?: ResumeSource;               // as `readResumeSource` just read it, so it is not read twice
}): Promise<ResumeAssessment>;

/** Recorded in every run (AC-03). `WorkflowEngine` calls it; a plugin never does. */
export class LandingRecorder {
  record(landing: { readonly stepId: string; readonly patch: string }): Promise<void>; // never throws into the run
}

// RunOptions of WorkflowEngine gains two optional members:
//   readonly source?: { path: string; sha256: string; declared: WorkflowDefinition };
//       // what a run records so that it can be resumed; a run started without it cannot be resumed
//   readonly resume?: ResumeStart;   // { from: ResumeSource, plan: ResumePlan }; the engine restores, then runs `plan.willRun`
// WorkflowEngineOptions gains none.
// GitRunOptions gains `encoding?: 'utf8' | 'latin1'` for `stdin` and stdout.
// A landing patch is a string holding one character for each byte (`latin1`).
```

`ResumeStart` is built by `decideResume`, which checks the SHA-256 of every landing as it reads it, and is consumed by
`WorkflowEngine.run`. The engine does not check them a second time, so a caller must not build or change one by hand.

## `indaba` (CLI)

```text
Usage: indaba resume <run-id> [file] [options]

Resume a failed or escalated run from the step that stopped it. The steps that completed are not run again.

Options:
      --from <step>       The step the run stopped at. Given so a script says what it expects; any other step is refused.
      --yes               Acknowledge that a shell step that stopped runs again from its first command, when there is no terminal
      --check             Say whether the run can be resumed and what would happen, and start nothing (exit 0 or 1)
  (and every option of `indaba run` that applies to a new run: --workdir, --timeout, --parallel, --plugin, --permissions,
   --allow-full-access, --confirm, --input, --input-file, --verbose, --tui, and the log options)
```

`indaba run` gains one option:

```text
      --source-path <path>   The path of the workflow file to record, relative to --workdir, when the file run is a copy.
                             Used by `indaba ui`; the value is checked to stay inside the project and is recorded, never opened.
```

`indaba resume` accepts `--source-path` too. `indaba ui` passes it for every run and every resume that it starts, because
both run a copy of the workflow file.

The text goes into `docs/cli.md` (a test fails otherwise). Exit codes are in AC-28.

## `@indaba/server`

```ts
// RunControl gains two OPTIONAL members, so an implementation written before them stays valid (the CLI supplies them,
// so the server itself spawns nothing):
//   resumeOffer(runId: string): Promise<ResumeOffer>;           // `available: false` with a refusal, never a throw for a refusal
//   resume(runId: string, request: ResumeRunRequest): Promise<StartRunResponse>;
//     // rejects with RunControlError whose `code` is one of: bad_request, resume_in_progress, run_not_found, not_resumable, step_mismatch, workflow_not_found,
//     // workflow_invalid, workflow_changed, confirmation_required, full_access_required, rerun_acknowledgement_required,
//     // inputs_required, too_many_runs, start_failed
```

| Method and path | Needs | Answers |
| :--- | :--- | :--- |
| `GET /api/v1/runs/{id}` | token | existing answer plus `resume` |
| `GET /api/v1/runs` | token | existing answer; `RunSummary` gains `resumedFrom` and `resumedBy` |
| `POST /api/v1/runs/{id}/resume` | token, `Origin`, JSON body | `202 StartRunResponse`; `400 bad_request` (a step or a field of the wrong shape); `404 run_not_found`; `404 workflow_not_found`; `409 not_resumable`, `resume_in_progress`, `step_mismatch`, `workflow_changed`, `confirmation_required`, `full_access_required`, `rerun_acknowledgement_required`, `inputs_required`; `422 workflow_invalid`; `429 too_many_runs`; `500 start_failed` |

The resource is allowed only when `runs` was given to `startServer` and has `resume` (as `POST /runs` is), otherwise
`404 runs_unavailable`, and `GET /api/v1/runs/{id}` carries no `resume` without `resumeOffer`. `{id}` is checked with
`isRunId`; `step` is checked against the step-id alphabet (at most 256 characters) before any other use; a body field
other than the five of `ResumeRunRequest` is ignored; bodies over `MAX_BODY_BYTES` are `413`; a body that is not
`application/json` is `415`. The child is started as

```text
indaba resume --workdir <root> --task-id <startId> --from=<step> --source-path=<file> [--allow-full-access=page] [--yes]
              [--confirm <id>]... -- <runId> <copy>
```

with an argument array and no shell. The only values of the request that reach the command line are the checked run id,
the checked step and the confirmed readiness ids, as for a start. `<file>` comes from the scan of the run's project.

How the answers are made:

- A resume **never stores** a confirmation. Its `use` covers the steps that will run, everything that an `on_failure`
  retry of one of them resets (the target and the steps that depend on it, reused ones included), and the roles that own
  paths. A later start of the whole file therefore asks again.
- `resume_in_progress` is answered while a resume of the same run, started by this server, is alive.
- `full_access_required` lists the `full` steps of the **whole** file, as a start does and as the child checks them.
- `inputs_required` is answered for every workflow that declares a `text` input, and for an input with no recorded value.
- `landing_does_not_apply` is found only when the child rebuilds the worktree, so it appears as a failed start in
  `GET /api/v1/starts/{startId}` rather than as an answer of this resource.
- `resumeOffer` makes the same checks as a resume without a step, the recorded inputs included, and writes nothing.

## Files and records

- `.indaba/runs/<traceId>/landings/<seq>-<stepId>.patch` and `.indaba/runs/<traceId>/landings.json`
  ([`data-model.md`](data-model.md)). Gitignored with the rest of `.indaba/`. Never served, never put in a report folder.
- The new span attributes and the event are in [`events.md`](events.md).

## Log records (existing contract, new names)

`engine.resume`: `resume assessed` (run id, resumable, refusal code), `resume started` (original run id, step, reused count),
`landing recorded` (step id, bytes), `landing not recorded` (step id, reason code). `cli.resume`: `resume refused` (code).
Fixed sentences with the ids and counts in fields. Never a patch, a path outside the project, a step output, an input value or
an environment value.

## Not changed

No runner, guard or plugin contract. No workflow field. No existing CLI option, route or attribute changes meaning.

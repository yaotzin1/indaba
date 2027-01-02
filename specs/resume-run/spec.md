# Specification: Resume a failed or escalated run from the step that stopped it

> **Status**: Release R1 (engine, trace and `indaba resume`) is implemented. Release R2 (the HTTP resource and the contract
> types) is not, and neither is the later page slice. The decisions in section 8 are **proposed, awaiting the maintainer**.
> **Stage entry**: 1
> **Semver impact**: minor (below 1.0): a new CLI command and options, new optional exports, new optional members of
> existing contract types, new span attributes and one new span event, one new HTTP resource. Confirmed in
> [`api-surface.md`](api-surface.md). **Nothing changes for a person who never resumes**, except that every run now writes
> a little more runtime state (section 3, AC-01 to AC-04).
> **Builds on**: [`specs/workflow-engine`](../workflow-engine/spec.md) (step state, `on_failure`, retries),
> [`specs/git-workspace`](../git-workspace/spec.md) (the run worktree and its landings),
> [`specs/observability`](../observability/spec.md) (spans, attributes, cost honesty),
> [`specs/web-app-actions`](../web-app-actions/spec.md) (how the page starts a run), and
> [`specs/workflow-inputs`](../workflow-inputs/spec.md) (what a run records of its inputs).
> **Meets**: [`specs/step-budgets`](../step-budgets/spec.md) (it specifies `indaba run <file> --resume <taskId>` for a run
> that stopped on a spending cap and **kept** its worktree; this feature is a different one, see section 8, C-01),
> [`specs/frozen-guard`](../frozen-guard/spec.md) (a persisted baseline that a resume must not re-hash),
> [`specs/run-blackboard`](../run-blackboard/spec.md) (`RunBoard.replay`), and
> [`specs/single-step-run`](../single-step-run/spec.md) (it names resuming from a failure as a different feature: this one).

---

## 1. The problem

A run that ends `failed` or `escalated` can be started again only from its first step. On the web page that is the
**Run again** button; in a terminal it is the same `indaba run` command. A run of eight steps that stopped at step seven
therefore pays for steps one to six a second time: the agent calls, the minutes and, for a hosted agent, the money. For a
person who runs Indaba for a regular task and does not read traces, there is no way to say "carry on from where it
stopped".

The maintainer asked for **Resume from `<step>`** on the web Runs list and the run page, and for the equivalent in the
CLI. The hard part is not the button. A run is not a list of finished results that can be read back; it is a sequence of
effects on a worktree, a board and, sometimes, the outside world. This specification therefore starts from what the code
records today, and says plainly what it cannot give back.

### What a run records today

This was established by reading `packages/engine`, `packages/core` and `packages/cli` on 2026-12-22, not by running a
resumed run (there is none). Where a claim could not be confirmed it says so.

| What | Where it lives today | Survives the end of the run? |
| :--- | :--- | :--- |
| Every span, with its attributes and events | `.indaba/traces/<traceId>.jsonl` (the span exporter) and `<traceId>.events.jsonl` (the event writer) | Yes |
| Step status changes with their reason | `step_status` records in `<traceId>.events.jsonl` | Yes |
| Step output text and reasoning text | `output` and `thought` records in the same file: redacted, each record cut when long, and cut off for the whole run when the output allowance runs out (a `truncated` record) | Yes, but **not faithful**: it is redacted and may be cut |
| The run board (notes posted by steps) | `.indaba/traces/<traceId>.board.jsonl`, append-only; `RunBoard.replay` in `@indaba/core` rebuilds a board from its records | Yes |
| The structure of the workflow (step ids, dependencies, `on_failure`) | The root span's `indaba.workflow.structure` attribute | Yes |
| The resolved inputs | The root span's `indaba.inputs.count`, `indaba.inputs.digest`, `indaba.inputs.asked`, and the `inputs_resolved` event: the **values** of `choice`, `number`, `boolean` and `path` inputs, but a `text` input only as its length | Yes, but **text values are not recorded** |
| The persisted guard baseline of a step | `.indaba/baselines/<taskId>/<stepId>.json`, written before attempt 1 and loaded when it exists (`loadStepGuardBaselines`) | Yes; nothing deletes it |
| The run worktree and everything the steps landed in it | `.indaba/worktrees/<taskId>`, created lazily by the first isolated step from `HEAD` | **No.** `WorkflowEngine.run` calls `workspace.destroy()` on every ending, `failed`, `escalated` and `cancelled` included |
| The change an isolated step landed | Computed in `land()` as a binary diff and applied to the run worktree; written outside the worktree only if the workflow declares an `artifacts.patch` path, and then overwritten after each successful step | Only as that one declared file |
| Files written by steps that are **not** isolated | The project directory itself | Yes, and nothing records which files |
| The workflow file, its path and its hash | Not recorded. A run the web page starts runs a copy at `.indaba/run-inputs/<startId>.yml` that is deleted when the child exits | **No** |
| The commit the run worktree was created from | Not recorded (no `base` attribute exists) | **No** |
| Retry counters, pending retry feedback, ownership state, the debate transcript of a running debate | In memory in `WorkflowEngine.run` | **No** |
| Files under `.indaba/` of an isolated worktree (for example `.indaba/artifacts/<step>.transcript.md` of a debate) | In the worktree; `diff()` excludes `.indaba` | **No** |

Three consequences decide the shape of this feature:

1. **After a run ends there is nothing to resume into.** The worktree is gone, the workflow file may have changed and the
   starting commit is not written down. A resume that only reads the existing trace cannot rebuild the state the next
   step needs. The engine has to start recording more, and a run recorded before it did so cannot be resumed (AC-04).
2. **Later steps do not read earlier steps' text.** `PromptBuilder` gives a step its goal, the inputs, the selected
   context, the named input artifacts (files), the board digest, the ownership outcomes, the required outputs and the
   failure of the last attempt. No step receives another step's output text. What a completed step leaves for the next one
   is therefore **files** (in the worktree or the project) and **board notes**. That is what a resume must restore, and
   the redacted output text in the trace is not a substitute for either.
3. **Some state cannot come back.** The values of `text` inputs, memory-only state and anything a step did outside the
   checkout are in the "not restored" part of section 3 and in section 5, said plainly instead of papered over.

## 2. User stories

- **US-01.** As a person who runs a workflow of several steps, when a step fails or escalates I resume from that step and
  the steps that already completed are not paid for again.
- **US-02.** As that person, before anything runs I am told which steps will be reused, which will run, and, when the step
  that stopped is a shell step, that its commands will run again from their start.
- **US-03.** As a person who fixed the workflow file after a failure (a better goal, a corrected command), I resume with
  the fix, and I am refused only when the change would make a reused result untrue.
- **US-04.** As a person following a run, I see that a run continues another, which steps it did not run, and what each of
  the two runs cost, without a number that was not measured.
- **US-05.** As a person who uses the web page, I press **Resume from `<step>`** on the Runs list or the run page, and
  confirm in the same way I confirm a start.
- **US-06.** As a developer or an agent working in a terminal, I run one command and get the same behaviour, with exit
  codes a script can use.
- **US-07.** As a person who changes nothing, my runs behave as before.

## 3. Acceptance criteria

Release tags: **R1** is the engine, the trace and the CLI; **R2** is the HTTP resource and the contract types for the page;
the buttons themselves are a later slice of `@indaba/web` that this specification only makes possible (section 4).

**What a run must record so that it can be resumed (R1)**

- [ ] AC-01. The root span of every run carries `indaba.workflow.source` (the workflow's path relative to the project
      directory, forward slashes), `indaba.workflow.sha256` (SHA-256 of the file's bytes, lowercase hexadecimal) and
      `indaba.workflow.header_digest` (the digest of everything in the workflow that is not a step, see
      [`data-model.md`](data-model.md)). A run started from a copy (the web page's `.indaba/run-inputs/<startId>.yml`)
      records the path of the file it is a copy of, given by `--source-path` (api-surface.md), never the copy's path.
- [ ] AC-02. The span of every step records `indaba.step.definition_digest`, the SHA-256 of the canonical JSON of the
      parsed step definition, so a later run can tell which steps changed without storing the workflow text.
- [ ] AC-03. When the run worktree is created, the engine records the commit it was made from (`indaba.workspace.base_commit`
      on the root span, as a full object id). Each time an isolated step's change is landed in the run worktree, the
      engine writes that change, as the binary diff `land()` already computes, to
      `.indaba/runs/<traceId>/landings/<seq>-<stepId>.patch` and records `indaba.landing` on the step span (sequence number,
      byte count, SHA-256). The files and their lifetime are in [`data-model.md`](data-model.md).
- [ ] AC-04. A run is **resumable** only if its trace holds all of the attributes above for every step that completed, its
      landing files are intact (the SHA-256 matches), and its status is `failed` or `escalated`. A run recorded before this
      feature, a run whose trace is incomplete, a `cancelled` run and a run that has not ended are **not resumable**, and the
      reason is one of a closed list of codes (api-surface.md) shown in plain words. Nothing is guessed.
- [ ] AC-05. A landing larger than `MAX_LANDING_BYTES` is not written; the run is then recorded as not resumable
      (`landing_too_large`) and **continues normally**. Recording never fails a run and never changes its result.

**Choosing the step (R1)**

- [ ] AC-06. The **stopping step** of a run is the first step, in declaration order, whose last recorded status is `FAILED`
      or `ESCALATED`. The offer is "resume from the stopping step". Every step whose last status is `COMPLETED` is
      **reused**; every other step (the stopping step, other failed steps, steps that stayed `PENDING`) is **run**, in
      dependency order, as in any run.
- [ ] AC-07. A request that names a step other than the stopping step is refused with `step_mismatch` and names the current
      stopping step. The step is named in a request so that a page showing a stale run cannot resume a different step than
      the one the person read.
- [ ] AC-08. A run whose graph was **expanded while it ran** (a `for_each` step or a plugin's graph expander added steps)
      is not resumable in this release (`expanded_graph`), because the added steps depend on files read at that time.

**What a resume restores (R1)**

- [ ] AC-09. A resume creates a **new** run worktree from the **recorded base commit** (never from the current `HEAD`), then
      applies the recorded landings of the reused isolated steps in their recorded order. If the base commit no longer
      exists or a landing does not apply, the resume is refused (`base_commit_missing`, `landing_does_not_apply`) before any
      step runs, the new worktree is removed, and nothing is changed in the project.
- [ ] AC-10. The resumed run **never reuses the original worktree**: it does not exist (section 1). If a future feature
      keeps a worktree, adopting it is that feature's rule (section 8, C-01).
- [ ] AC-11. The run board of the original is replayed with `RunBoard.replay`: the posts that were **accepted** become the
      starting board of the resumed run, written at the head of the new run's board file and marked as carried over.
      Posts that were discarded (a failed attempt) are not carried over. The original's board file is never modified.
- [ ] AC-12. A reused step's **files** are those its landing carried (isolated step) or those already in the project
      (non-isolated step). A resume does **not** read a step's output text from the trace to rebuild anything, because that
      text is redacted and may be cut.
- [ ] AC-13. **Inputs.** A resume of a workflow that declares `inputs` must supply the values again, in the same ways as a
      run (`--input`, `--input-file`, a prompt at a terminal). The values of `choice`, `number`, `boolean` and `path` inputs
      default to the recorded ones; a `text` input has no recorded value and must always be supplied. The digest of the
      resolved inputs must equal the recorded `indaba.inputs.digest`, or the resume is refused (`inputs_changed`).
      When the request comes from the web page, which has no way to supply input values today, a run with a `text` input
      is refused with `inputs_required`.
- [ ] AC-14. **The guard baselines.** The resumed step's persisted guard baseline (`.indaba/baselines/<originalTaskId>/<stepId>.json`)
      is loaded and used if it exists, so a `frozen` guard is judged against the files as they were before the original's
      first attempt and never against a tree the failed attempts changed. A baseline belongs to the guard it was taken for,
      not to its position in the list. A guard that was added to the step or edited since has no earlier baseline and takes
      a new one. If the file is missing or corrupt for a guard that had a baseline, the step **fails closed** with the reason
      of `specs/frozen-guard`. A guard that keeps no
      persisted baseline (`diff_within_scope`, `read` fingerprints) computes it at the start of the resumed step, in the
      restored worktree, exactly as it does at the start of any attempt.
- [ ] AC-15. **Retry counters.** The resumed run starts with every counter at zero: the `on_failure` retries of every step,
      the stall retries and the waits. The resumed step therefore has its full `max_retries` again, bounded by this one
      resume. The first prompt of the resumed step carries **no** failure text from the original run; retry isolation
      (`retry-isolation`) holds inside the new run exactly as in any run, and the original's accumulated history is never
      replayed.
- [ ] AC-16. A reused step is shown `COMPLETED` in the new run without a step span and without an attempt, so a view cannot
      mistake it for a step that ran. A step's attempt count is the number of times it entered `RUNNING` **in this run**.

**Workflow changes (R1)**

- [ ] AC-17. The file is read from `indaba.workflow.source` unless the person names a file. Its parsed steps are compared with
      the recorded digests, and the outcome is one of: **same** (the SHA-256 is equal), **changed only in steps that will
      run** (accepted, listed in the confirmation), or **changed in a reused step, in the header, in the dependencies of a
      reused step, or in the set of step ids of the reused steps** (refused, `workflow_changed`, naming what changed).
      Rationale: the usual reason to resume is that the person has just fixed the stopping step.

**Side effects of completed steps (R1)**

- [ ] AC-18. A completed step is **never run again by a resume**, whatever it does, unless an `on_failure` retry sends the
      work back to it in the new run (C-02); the plan names such a step first (`resume-safety` AC-04). A resume does not undo, verify or replay
      what a reused shell step did outside the checkout (a pushed branch, an opened pull request, an installed package, a
      file outside the project), and the confirmation says so in those words.
- [ ] AC-19. The step that stopped the run **is** run again from its first command or first call, because a partial step
      cannot be continued. When it is a shell step, the confirmation lists its commands and its `touches`, and says that
      commands that already ran in the first attempt will run again. The person must acknowledge this before the run starts
      (section 4 for the exact controls). A resume of an agent step needs no extra acknowledgement beyond a start's.
- [ ] AC-20. The new run records which steps it did not execute (AC-23), so a person reading the trace can never believe that
      a reused shell step ran twice.

**Confirmation and permissions (R1, R2)**

- [ ] AC-21. A resume needs everything a start needs: the confirmation of what the workflow file will use (the per-content
      hash of `specs/web-app-actions` AC-04), the acknowledgement of steps at the level `full` (every time), the readiness
      confirmations, and a plugin set. It needs one thing more: the acknowledgement of AC-19 when the stopping step is a
      shell step. A resume that lacks one is refused with the code a start uses, and nothing runs.
- [ ] AC-22. A run id given to the command or taken from a URL is checked with `isRunId` (lowercase hexadecimal) before any
      path is built; a step name is checked against the step-id alphabet and then against the run's recorded steps. Every
      path read from a record (a landing file, the recorded workflow path) is resolved against its root and rejected if it
      leaves it, before any read, write or git call (`paths-confined`).

**Identity and observability (R1)**

- [ ] AC-23. A resume is a **new run**: a new task id, a new trace id, new trace, event and board files. It **never writes to
      the original's trace**. The new root span carries `indaba.run.resumed_from` (the original trace id),
      `indaba.run.resume.step`, `indaba.run.resume.reused_count`, `indaba.run.resume.depth` and the recorded-state
      attributes, and the new root span gets the event `indaba.run.resumed` ([`events.md`](events.md)). Each reused step
      gets one `step_status` record from `PENDING` to `COMPLETED` with the fixed reason `Reused from run <id>: not run again.`
- [ ] AC-24. A run may be resumed again. The second resume names the **latest** run as its original and is self-contained:
      the new run copies the landing files of the steps it reused into its own `.indaba/runs/<traceId>/landings/`, so
      removing an older run's folder cannot break a newer run. The chain length (`depth`) is bounded by `MAX_RESUME_DEPTH`.
- [ ] AC-25. **Cost.** The cost of a run is the cost of **its own** calls, as today. A reused step adds nothing to the new
      run and shows no cost (not a zero): the page shows the step as reused with a link to the run that paid for it. The
      original's cost is never rewritten. A view that shows the two runs together shows each figure and, only when both are
      fully priced, their sum; a run with unpriced calls keeps the words `unknown` or `at least` (`no-invented-numbers`).
- [ ] AC-26. No secret, prompt, step output, text input or file content is in any new span attribute, event or log record of
      this feature. A landing file holds file content and is therefore never put in a trace, a log, an `indaba report`
      folder or an HTTP answer.

**The CLI (R1)**

- [ ] AC-27. `indaba resume <run-id> [file] [options]` resumes a run found under the project's `.indaba/traces`. It accepts
      the options of `indaba run` that apply to a new run (`--workdir`, `--timeout`, `--parallel`, `--plugin`, `--permissions`,
      `--allow-full-access`, `--confirm`, `--input`, `--input-file`, `--verbose`, `--tui`, the log options) and adds
      `--from <step>` (AC-07), `--yes` (acknowledges AC-19 without a terminal) and `--check` (prints the assessment and the
      refusal, if any, and starts nothing). `--check` has exit code 0 when a resume would start and 1 when it would be refused.
- [ ] AC-28. Exit codes follow `indaba run`: 0 when the resumed run completes, 1 when it fails or the resume is refused, 2 when
      it escalates or needs an answer that cannot be asked (an input, an acknowledgement, with no terminal and no `--yes`),
      130 when cancelled. A refusal prints the code and plain words on stderr and changes nothing on disk.
- [ ] AC-29. `indaba resume` with no terminal and no `--yes`, for a stopping shell step, exits 2 and starts nothing.

**The web contract and resource (R2)**

- [ ] AC-30. `GET /api/v1/runs/{id}` also answers `resume`: whether the run is resumable, the stopping step, the steps that
      would be reused, and, when it is not resumable, the refusal code. `GET /api/v1/runs` lists `resumedFrom` and
      `resumedBy` for the runs a view should link.
- [ ] AC-31. `POST /api/v1/runs/{id}/resume` with a body naming the step starts the resume as a child process in the same way
      `POST /api/v1/runs` starts a run (an argument array, no shell, `cwd` the root, the confirmed bytes written with `wx`
      to `.indaba/run-inputs/<startId>.yml`), and answers `202` with a `startId` that `GET /api/v1/starts/{startId}` follows.
      It needs the token, the `Host` check and an `Origin`, as every write does. The refusals are in api-surface.md.
- [ ] AC-32. The page never sends a path, a flag or a trace file name. The server finds the workflow file by looking the
      recorded relative path up in a fresh scan of the root that holds the run, and answers `workflow_not_found` when it is
      not there.
- [ ] AC-33. **For the later page slice.** The buttons **Resume from `<step>`** on the Runs row and on the run page are shown
      only when `resume.available` is true; when it is false the run page shows the reason in plain words and the Runs row
      shows no button. The label **Run again** stays, with its tooltip, for every ended run. The confirmation lists the
      reused steps, the steps that will run, the changed steps, the stopping shell step's commands, the reuse limits of
      AC-18, and the full-access steps.

**Compatibility (R1)**

- [ ] AC-34. A workflow, a run and a command that do not use `resume` behave as before; the only differences are the new
      attributes in the root and step spans and the files under `.indaba/runs/`. A test pins that a run without a resume
      produces the same step statuses, events and exit code as before.

## 4. Non-goals

- **The buttons.** This specification defines the contract the page needs. Building **Resume from `<step>`** is a later
  slice of `@indaba/web` and is not part of R1 or R2.
- **Resuming from a step that did not stop the run.** A person who wants to redo a completed step uses **Run again** or the
  future "run one step" (`specs/single-step-run`).
- **Resuming inside a step.** A step that stopped is run again from its start. A debate that stopped restarts from its
  first round, as `specs/step-budgets` AC-19 already says for its own resume. An agent's own session is not reopened.
- **Resuming a run that was cancelled, or that is still running or has no end record** (a crash or `kill -9`). Its state is
  not known to be consistent.
- **Cross-machine resume.** The landing files, the baselines and the base commit are local to one checkout.
- **Resuming a run that expanded its graph while it ran** (AC-08) and **a run recorded before this feature** (AC-04).
- **Undoing a side effect**, **verifying** it still holds, or **replaying** a reused step's commands (AC-18).
- **Keeping the run worktree after a failure.** That is `step-budgets`' kept-worktree design and a different trade-off
  (section 8, C-01).
- **A new workflow field.** Whether a step can be declared safe to repeat (`idempotent`) is a question for later
  (section 8, C-06); no workflow field is added here.
- **Carrying the original's cost into the new run's figures**, and **budget caps across the two runs.** Each run has its own
  figures and its own caps (section 8, C-09).
- **A retention policy or a cleaner for `.indaba/runs/`** beyond the lifetime rule in `data-model.md`.

## 5. Behaviour on failure

| Situation | What happens | Exit code or answer |
| :--- | :--- | :--- |
| The run id is not lowercase hexadecimal, or no trace has that id | Refused before any path is built | CLI 1; HTTP `404 run_not_found` |
| The run is `completed`, `cancelled`, still running, or has no end record | Not resumable: `not_resumable` with `reason` of `run_completed`, `run_cancelled`, `run_not_ended` | CLI 1; HTTP `409 not_resumable` |
| The run was recorded before this feature, or is missing an attribute or a landing file | `not_resumable`, `reason: recorded_before_resume`, or `landing_missing` / `landing_damaged` (SHA-256 differs), naming the step | CLI 1; HTTP `409` |
| A landing was too large to record | `landing_too_large` | CLI 1; HTTP `409` |
| The run expanded its graph | `expanded_graph` | CLI 1; HTTP `409` |
| `--from` or the request names a step that is not the stopping step | `step_mismatch`, naming the stopping step | CLI 1; HTTP `409 step_mismatch` |
| The workflow file is gone, unreadable or no longer valid | `workflow_not_found` or `workflow_invalid` with the problems `indaba validate` prints | CLI 1; HTTP `404` / `422` |
| The workflow changed in a reused step, the header, or the set of reused steps | `workflow_changed`, listing what changed | CLI 1; HTTP `409` |
| The workflow changed only in steps that will run | Accepted; the confirmation lists the changed steps | proceeds |
| The inputs digest differs, or a `text` input is not supplied | `inputs_changed` / `inputs_required` | CLI 2 without a terminal (1 for a digest mismatch); HTTP `409` |
| The base commit is not in the repository | `base_commit_missing`; nothing is created | CLI 1; HTTP `409` |
| The project has moved on (`HEAD` differs from the base commit) | Not a refusal: the confirmation says so with the number of commits, and isolated steps still start from the recorded base (C-05) | proceeds |
| A recorded landing does not apply to the base | `landing_does_not_apply`; the new worktree is removed; the project is untouched | CLI 1; HTTP `409` |
| A path in a record leaves its root | Refused before any read or write, as `paths-confined` requires | CLI 1; HTTP `409 not_resumable` |
| The stopping step is a shell step and the person has not acknowledged the re-run | Not started | CLI 2 without terminal and `--yes`; HTTP `409 rerun_acknowledgement_required` |
| A step at the level `full` is not acknowledged | As a start: refused | CLI exit as `run`; HTTP `409 full_access_required` |
| The first run of this content is not confirmed | As a start | HTTP `409 confirmation_required` |
| More than `MAX_CONCURRENT_RUNS` are alive | As a start | HTTP `429 too_many_runs` |
| The resume depth reaches `MAX_RESUME_DEPTH` | `resume_depth_exceeded` | CLI 1; HTTP `409` |
| A persisted guard baseline of the resumed step is missing or corrupt | The step fails closed, with the reason of `frozen-guard` | the new run `failed` or `escalated` as its `on_failure` says |
| The new run fails again | It is an ordinary failed run and is resumable in turn (AC-24) | as any run |
| The new run is cancelled | The new worktree is torn down as in any run; the original is untouched and still resumable | 130 |
| The process dies while writing a landing file | The file is written atomically (temporary file, then rename); a missing file makes the run `landing_missing`, never a partial restore | not resumable |

## 6. Clarifications that could be settled from the code

- **Is the worktree kept after a failure?** No. `WorkflowEngine.run` destroys it on every ending. Resume therefore rebuilds
  the state from landing files (AC-03, AC-09). Research: [`research.md`](research.md).
- **Does a step read another step's output?** No, only files and board notes (section 1). Resume restores those.
- **Are input values stored?** Not the `text` ones. `choice`, `number`, `boolean` and `path` values are in the
  `inputs_resolved` event; the digest is on the root span. AC-13 follows from that.
- **Is the workflow file recorded?** No (neither path nor hash). AC-01 adds both.
- **Does the Tracer support span links?** I found no link member in the observability contract, so the link between two runs
  is an attribute (`indaba.run.resumed_from`), not an OpenTelemetry span link.

## 7. What was not established

- **Whether a git object a checkpoint wrote survives.** The step-stall checkpoint writes a tree object that no reference
  holds. Whether `git gc` prunes it before a resume needs it depends on the repository's configuration, which I did not
  test. The design avoids the question by writing patch files (research.md, option B).
- **How large a landing is in practice.** `MAX_LANDING_BYTES` is a starting value, not a measurement (section 8, C-07).
- **How `RunBoard.replay` copes with records marked as carried over.** The function exists; whether a new record kind or a
  field is needed is a stage 3 task (`tasks.md`, T-07).
- **Whether every run's `COMPLETED` steps have a span with the digest.** A step expanded by a plugin may not; AC-08 refuses
  those runs, so this is covered, but a test against a real expanded run is part of T-10.
- **Where the web server finds a run's project root when several roots are served.** `RunControl` already scans roots; the
  resume resource uses the root whose `.indaba/traces` holds the run. Two roots with the same trace id are not expected
  (the id is random) and the behaviour is not specified.

## 8. Clarifications

Everything below is **Proposed, awaiting the maintainer**. Each has a proposed default that the plan follows until the
maintainer decides.

- **C-01. The relation to `specs/step-budgets`' `--resume`.** `specs/step-budgets` (not built) defines
  `indaba run <file> --resume <taskId>` for a run stopped on a spending cap, which **keeps** the worktree and writes
  `.indaba/resume/<taskId>.json`. That is a continuation of one run; this feature is a new run that restores state.
  **Proposed:** a separate command, `indaba resume <run-id>`, so the two never share a flag; when both exist, a kept worktree
  could be adopted by `indaba resume` instead of rebuilding from landings. Rejected: reusing `--resume` for both (two
  meanings for one flag, two state files).
- **C-02. Resume offered from the stopping step only.** **Proposed:** yes, for the reason in AC-06 and AC-07. When the
  stopping step has `on_failure: retry_step` to an earlier step, a failure of the resumed step re-runs that earlier step by
  the engine's normal route, as in any run. Open question for the maintainer: should the page also offer the retry target
  as a resume point? (Not by default.)
- **C-03. What the confirmation for a stopping shell step is.** **Proposed:** a controls pair, `--yes` on the CLI and
  `rerunAcknowledged: true` in the request body, which the page sets from a checkbox the person ticks, never defaulted.
- **C-04. The workflow-change rule (AC-17).** **Proposed:** accept a change only in steps that will run; refuse a change in a
  reused step, the header or the reused set. Alternative: refuse any change of the file's hash and make the person start a
  new run, which is simpler but defeats the commonest reason for a resume. Rejected: ignore changes.
- **C-05. Resume from the recorded base commit, not from the current `HEAD`.** **Proposed:** yes, with a visible note when the
  project moved on. A follow-up could offer "continue on the current `HEAD`" and would need its own conflict handling.
- **C-06. Declaring a step safe to repeat.** **Proposed:** no workflow field now. A later optional `idempotent: true` on a
  shell step could lift the acknowledgement of AC-19 for that step; it is a workflow field and therefore its own spec.
- **C-07. Landing storage.** **Proposed:** patch files, `MAX_LANDING_BYTES` of 32 MiB per landing and 256 MiB per run (starting
  values, not measurements), removed when the run completes, kept otherwise until a person removes the folder. Open
  question: should the run's own end write a notice with the size, and should `indaba` get a cleaner command?
- **C-08. A text input is never stored.** **Proposed:** yes (AC-13), so a person re-types it. Alternative: store it under
  `.indaba/` with the person's consent. Rejected for now: it contradicts `workflow-inputs` C-10.
- **C-09. Budget caps and spend.** **Proposed:** the resumed run has its own caps and its own spend. When `step-budgets` is
  built it must decide whether a resume of a stopped-on-cap run counts earlier spend; this specification does not.
- **C-10. The run id's reach.** **Proposed:** a resume is offered only for a run found in the project the person works in;
  the CLI does not search other folders.
- **C-11. What `indaba.run.resume.depth` limits.** **Proposed:** `MAX_RESUME_DEPTH = 5` (a starting value), so a loop of
  failing resumes ends with a message instead of a growing chain.

## Artifacts not written

None. Every optional artifact is written: `plan.md`, `research.md`, `data-model.md`, `events.md` and `tasks.md`.

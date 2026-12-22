# Plan: Resume a failed or escalated run

Stage 3. The contracts are in [`api-surface.md`](api-surface.md) and [`events.md`](events.md); the data in
[`data-model.md`](data-model.md); the options weighed in [`research.md`](research.md). The decisions of section 8 of
[`spec.md`](spec.md) are proposed, awaiting the maintainer, and this plan follows their proposed defaults.

## Where each part belongs (rule `core-pure`, skill `architect`)

| Package | Holds | Why there |
| :--- | :--- | :--- |
| `@indaba/core` | `ResumeRefusalCode`, `ResumeRefusal`, `ResumePlan`, `ResumeAssessment`, the constants, `StepState.restore`, the web-contract types, the pure comparison of two step-digest maps (`compareWorkflowDigests`) | pure data and a pure function; no `node:` import, no I/O |
| `@indaba/engine` | `assessResume`, `LandingRecorder`, the readers of the original's records, the digests (`createHash` is `node:`), the base-commit record, the resume start in `WorkflowEngine.run`, the restore of the worktree | reads files and runs git |
| `indaba` (CLI) | `indaba resume`, `--source-path`, the composition, the terminal acknowledgement, the child start for the page (`run-control/`) | the composition root and the only place that spawns |
| `@indaba/server` | `POST /api/v1/runs/{id}/resume`, `resume` in `RunResponse`, the list members, the `RunControl` members | the HTTP contract only; it spawns nothing |
| `@indaba/web` | **Not in this plan.** The buttons are a later slice (spec section 4) | |
| `@indaba/runners`, `@indaba/tui` | Nothing | |

## Seams

1. **Recording (every run).** `WorkflowEngine.run` adds the root attributes (AC-01), the base commit when the worktree is
   created (AC-03) and, in `land()`'s success path, hands `change` to `LandingRecorder`. The recorder writes the patch with a
   temporary file and a rename, then updates `landings.json` the same way, and swallows its own failure after logging
   `landing not recorded` and setting `indaba.run.landings_complete` false (AC-05). **The landing record is made before the
   landing is applied**, so a crash between the two leaves a patch that was never applied, which a resume ignores because the
   step never reached `COMPLETED`.
2. **Assessment.** `assessResume` reads the original's events and attributes through the existing trace reader (a read-only
   consumer), checks each landing's SHA-256, re-parses the workflow file, compares digests, checks the base commit with
   `git cat-file -e` through the existing `Git` wrapper (argument array), and counts the commits the project moved with a bounded
   `git rev-list --count`. It changes nothing on disk and is what `--check` and the page's `resume` field call.
3. **Start.** `WorkflowEngine.run` with `options.resume`: build the `StepState`s (`restore` for reused steps), create the worktree
   at the recorded base **without** going through `HEAD` (a new method on the manager takes a commit), apply each landing with
   `git apply --binary --index` in order, replay the board, write the carried-over records and landings, emit
   `indaba.run.resumed`, then continue in the ordinary loop with the reused steps already `COMPLETED`. Everything after is the
   existing code: retries, stall, ownership, guards and teardown are unchanged.
4. **Guards.** The resumed step's baseline-capable guards load the original's persisted baseline through
   `loadStepGuardBaselines(projectDir, originalTaskId, stepId)`, which the engine passes in; a corrupt file fails closed as
   `frozen-guard` already specifies. Other guards compute at the start of the step.
5. **CLI.** `indaba resume` parses like `indaba run` (one options table shared, so a new `run` option is never missing from
   `resume`), calls `assessResume`, prints the confirmation (plain words, the lists of AC-33's content), asks for the
   acknowledgement at a terminal or needs `--yes`, then calls the same composition code as `run` with `resume`.
6. **Page support.** `RunControl.resume` mirrors `start`: validate, assess, confirm, write the exact bytes to
   `.indaba/run-inputs/<startId>.yml` with `wx`, spawn `indaba resume ...` with an argument array, track the child like any run.
   The server answers `resume` in `GET /runs/{id}` by calling `resumeOffer`, which is `assessResume` without inputs.

## Trade-offs

- **Recording is on for every run.** The cost is one file per isolated landing and a few attributes. The alternative, recording
  only when the run later fails, is impossible: the engine cannot know. The patch is removed when the run completes (data-model).
- **A reused step has no span.** A viewer must therefore read `step_status` (and `StepView.reused`) rather than spans to show
  it; the benefit is that no number can be attributed to a step that did not run.
- **No change to teardown.** The worktree is still destroyed on every ending; the resume rebuilds. This keeps the failure
  paths of `WorkflowEngine.run` as they are.
- **The base commit is recorded, so a rebased or garbage-collected base makes a run unresumable.** That is a refusal with a
  clear code, not a silent change of base (C-05).

## Rule check (`workflow.ai.yml`)

- `core-pure`: only types and a pure function in core; the digests use `node:crypto` in the engine.
- `engine-deterministic`: no clock, id or environment in the decision logic; the new task id comes from the injected
  `IdGenerator`; `compareWorkflowDigests` orders by declaration order.
- `retry-isolation`: AC-15; counters restart at zero and no history is carried.
- `no-shell-interpolation`: git and the child are started with argument arrays.
- `paths-confined`: AC-22, tested with a record that names `..`.
- `secrets-never-logged`: AC-26; a test greps the new attributes, events and log records for a planted secret.
- `otel-genai`: a resumed run is its own trace; the link is an attribute because the tracer has no link (spec section 6).
- `no-invented-numbers`: AC-25; a reused step shows no cost; sizes are bytes counted, limits are labelled starting values.
- `docs-move-with-change`: `docs/cli.md` (every option), `docs/web-view.md`, `docs/workflow-format.md` (what a run records),
  `README.md`, `CHANGELOG.md`, `specs/DEPENDENCY_MAP.md`, and the documentation site build.
- `tested-coverage`: the tests are listed in `tasks.md`; the floor stays 85%.

## Order of delivery

R1 (engine, trace, CLI) is a pull request of its own and is useful without the page. R2 (the server resource and the contract
types) follows. The web buttons are a third slice in `@indaba/web` that depends on R2 only. The shared pieces with other specs:
`StepState.restore` (also planned by `step-budgets`), `RunBoard.replay` (implemented in `run-blackboard`), and the
`confirmation_required` and `full_access_required` answers (implemented in `web-app-actions` and `agent-permissions`).

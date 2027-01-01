# Tasks: Resume a failed or escalated run

Stage 4. Order: domain first, infrastructure second, console and documentation last. Each task names the criteria it
satisfies; `[x]` means done. A task of R2 or of a later slice left `[ ]` is not implemented;
`review.md` Known gaps names what R1 still lacks.

## R1: the engine, the trace and the CLI

**Core**

- [x] T-01. Add `ResumeRefusalCode`, `ResumeRefusal`, `ResumePlan`, `ResumeAssessment` and the constants to `@indaba/core`
      (api-surface.md). Tests: the architecture test still passes. (AC-04, AC-06)
- [x] T-02. Add `StepState.restore` with tests for every status and for a reason; confirm `specs/step-budgets` has not added it
      first. (AC-16)
- [x] T-03. Add the pure `compareWorkflowDigests` (outcomes of data-model.md) with a table test: same, changed step that runs,
      changed reused step, header change, removed reused step, added step. (AC-17)

**Engine: recording**

- [x] T-04. Define the canonical step form and the header form, add `indaba.step.definition_digest`, `indaba.workflow.sha256`
      and `indaba.workflow.header_digest`; a test pins that a role change changes the digests of the steps using it and that
      key order does not matter. (AC-01, AC-02)
- [x] T-05. Record `indaba.workflow.source` (and `--source-path`) and `indaba.workspace.base_commit`. A test creates a worktree
      and reads the commit back. (AC-01, AC-03)
- [x] T-06. Write `LandingRecorder`: atomic write, SHA-256, `landings.json`, the bounds, never throws into the run, removes the
      folder when the run completes. Tests: a failing disk does not change the run's result; a landing over the bound sets
      `incomplete`; the folder is gone after a completed run and present after a failed one. (AC-03, AC-05)

**Engine: restoring**

- [x] T-07. Replay the board: confirm `RunBoard.replay` accepts a carried-over marker or add the smallest change to
      `run-blackboard`'s record that needs it; test that accepted posts are carried over, discarded ones are not, and the
      original file is byte-identical afterwards. (AC-11)
- [x] T-08. `assessResume`: reads the records, checks each SHA-256, parses the workflow, compares, checks the base commit and
      the move. One test per refusal code in spec section 5, using a temporary git repository fixture. (AC-04, AC-06 to AC-08,
      AC-13, AC-17, AC-22)
- [x] T-09. A manager method that creates a worktree at a given commit, and the engine's resume start: restore states, apply
      landings in order, copy them (`carriedFrom`), emit `indaba.run.resumed` and the `step_status` records, then run.
      Tests: a three-step workflow whose third step fails, resumed, runs only step three; the second step's file is present;
      a damaged landing refuses and removes the new worktree; the original trace is byte-identical after. (AC-09, AC-10,
      AC-12, AC-16, AC-18, AC-20, AC-23, AC-24)
- [x] T-10. Check the shipped examples for the limits of data-model.md (a later step reading a `.indaba/` file, an expanded
      graph) and record what was found in `review.md` Known gaps. (AC-08)
- [x] T-11. Guards on resume: the resumed step loads the original's persisted baseline; a corrupt file fails closed; counters
      start at zero and the first prompt carries no feedback (a test on the built prompt). (AC-14, AC-15)
- [x] T-12. Security tests: a record with `..` in a landing name or the recorded path is refused before any read; a planted
      secret in an input, an output and a landing never appears in the new attributes, events or log records. (AC-22, AC-26)
- [x] T-13. Depth bound: the sixth resume of a chain is refused. (AC-24)

**CLI**

- [x] T-14. `indaba resume` and `--from`, `--yes`, `--check`; the shared options table; the confirmation text; exit codes
      (AC-27 to AC-29). `--source-path` on `run`. Tests: a table of exit codes, `--check` changes nothing on disk.
- [x] T-15. `docs/cli.md`, `docs/workflow-format.md` (what a run records), `docs/getting-started.md` or the page that explains
      failed runs, `README.md`, `CHANGELOG.md`, `specs/DEPENDENCY_MAP.md`, and the documentation site build. (AC-34)
- [x] T-16. A test that a run which is never resumed has the same step statuses, events and exit code as before. (AC-34)

## R2: the server and the contract

- [ ] T-17. Web-contract types and the `CONTRACT_VERSION` minor bump. (AC-30)
- [ ] T-18. `RunControl.resumeOffer` and `RunControl.resume` in the CLI's `run-control/`; the resource in `@indaba/server`;
      `RunSummary.resumedFrom` and `resumedBy` from the reader. Tests mirror `run-control.test.ts` for a start: each answer
      of api-surface.md, the exact-bytes rule, the concurrency limit, the `Origin` rule, an id and a step of the wrong shape.
      (AC-30 to AC-32)
- [ ] T-19. Update `docs/web-view.md` and the contract table of `docs/web-view-development.md`. (AC-30)

## Later slice (not part of this specification's release)

- [ ] T-20. `@indaba/web`: the buttons **Resume from `<step>`**, the confirmation, the reused-step marker, the link between runs,
      the cost display of AC-25, and the screenshots and every page of the documentation and the GitHub Pages site that
      shows the Runs list or the run page. (AC-33)

## Stage 5: analysis

Cross-check of the artifacts, done while writing them:

| Check | Result |
| :--- | :--- |
| Every acceptance criterion has a task | AC-01 to AC-03: T-04, T-05, T-06; AC-04, AC-05: T-06, T-08; AC-06 to AC-08: T-08; AC-09 to AC-12: T-07, T-09; AC-13: T-08, T-14; AC-14, AC-15: T-11; AC-16: T-02, T-09; AC-17: T-03, T-08; AC-18 to AC-20: T-09, T-14; AC-21: T-14, T-18; AC-22: T-08, T-12; AC-23, AC-24: T-09, T-13; AC-25: T-20 and the web-contract of T-17; AC-26: T-12; AC-27 to AC-29: T-14; AC-30 to AC-32: T-17, T-18; AC-33: T-20; AC-34: T-16 |
| Every contract name in `api-surface.md` appears in `plan.md` | yes |
| Every attribute in `events.md` is set by a task | `indaba.run.*` and the landing attributes: T-06, T-09; the digests: T-04; `base_commit` and `source`: T-05 |
| Section 5 of the spec (behaviour on failure) has a test | one per row in T-08, T-09, T-11, T-14, T-18 |
| Conflicts with other specs | `specs/step-budgets` defines `--resume <taskId>` (not built): avoided by the command name (C-01). `StepState.restore` is wanted by both: shared in T-02. `specs/frozen-guard` AC-06: honoured by T-11. `specs/workflow-inputs` C-10 (text never stored): honoured by AC-13. `specs/single-step-run` names this feature as separate: consistent |
| What the analysis could not settle | the real size of a landing; whether `RunBoard.replay` needs a marker; the shipped examples' use of `.indaba/` files (T-07, T-10); and C-01 to C-11 of the spec |

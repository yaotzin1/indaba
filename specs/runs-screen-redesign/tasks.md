# Tasks: Runs screen redesign

- [ ] T-01. The three `RunSummary` fields in `@indaba/core`, and the server reading them from the trace, with tests on traces
  that end, fail, escalate, run and are cut off (AC-05 to AC-08).
- [ ] T-02. `runs-model.ts`: `summaryOf`, `filterRuns`, `durationMs`, with tests for the empty window, a partial cost and an
  unknown cost (AC-01 to AC-04, AC-07).
- [ ] T-03. Measure the list on this repository's runs and set the cap of the strip's window; record the number and its source in `plan.md`.
- [ ] T-04. The header, the strip and the filter bar (AC-01 to AC-04, AC-14).
- [ ] T-05. The columns, the run id copy button, the cost titles and the clock (AC-05 to AC-10).
- [ ] T-06. **Stop** and **Re-run** on the row through the existing actions (AC-11, AC-12).
- [ ] T-07. Keyboard path, themes, a real-browser check (AC-15).
- [ ] T-08. Docs page, CHANGELOG, `node scripts/build-site.mjs --check`, `pnpm qa`, the node gates.

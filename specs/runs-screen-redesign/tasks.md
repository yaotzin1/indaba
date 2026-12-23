# Tasks: Runs screen redesign

- [x] T-01. The three `RunSummary` fields in `@indaba/core`, and the server reading them from the trace, with tests on traces
  that end, fail, escalate, run and are cut off (AC-05 to AC-08). `endedAt` and `stoppedAt` are read; `goal` is declared but no trace records one (plan.md).
- [x] T-02. `runs-model.ts`: `summaryOf`, `filterRuns`, `durationMs`, with tests for the empty window, a partial cost and an
  unknown cost (AC-01 to AC-04, AC-07).
- [x] T-03. Measure the list on this repository's runs and set the cap of the strip's window; record the number and its source in `plan.md`.
- [x] T-04. The header, the strip and the filter bar (AC-01 to AC-04, AC-14).
- [x] T-05. The columns, the run id copy button, the cost titles and the clock (AC-05 to AC-10).
- [x] T-06. **Stop** and **Run again** on the row through the existing actions (AC-11, AC-12).
- [x] T-07. Keyboard path and themes (AC-15). Checked in real headless Chrome (hover and focus reveal, Copy, Run again, Stop, clock, narrow layout, light and dark, a Tab pass); what was not checked is in review.md.
- [x] T-08. Docs page, CHANGELOG, `node scripts/build-site.mjs --check`, `pnpm qa`, the node gates.

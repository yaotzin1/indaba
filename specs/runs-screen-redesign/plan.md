# Plan: Runs screen redesign

| File | Change |
| :--- | :--- |
| `packages/core/src/web-contract/run.ts` | the three optional fields of `RunSummary` |
| `packages/server/src/**` (the module that builds a `RunSummary` from a trace) | read `endedAt`, `stoppedAt` and `goal` from the trace it already parses; no new file is read |
| `packages/web/src/runs-model.ts` (new) | the strip, the filters and the duration as pure functions |
| `packages/web/src/ui/RunsScreen.ts` | header, strip, filter bar, columns, row actions, clock for running rows |
| `packages/web/src/messages.ts`, `styles.css`, `docs/`, `CHANGELOG.md` | texts, styles, the page that describes the screen |

**Seams.** Every figure of the strip comes from `summaryOf`, so the percentage rule (no finished run reads "none", never 0%)
and the cost rule (lower bound, unknown, never invented zero) are tested without a browser. The running clock is one
`setInterval` of the screen that stops when the tab is hidden, so no row owns a timer.

**Trade-offs.** The strip needs every run of the window, not the visible page, so the list resource must be asked for all
runs of seven days; a project with thousands of runs needs the server to cap the answer, and the strip then says "at least"
(task T-03 measures the cost on this repository's runs before the cap is chosen; it is not chosen in advance).

## Measurement for T-03 (2026-12-22)

**What was measured.** `TraceReader.listRuns()`, the call behind the runs list resource, was timed on this repository's own
run folder (`.indaba/traces`, 181 files, 6.7 MB), through a throw-away Vitest file that was not committed. The list held
69 runs, of which 14 started in the seven days before the measurement, and two runs of the call took 208 ms and 159 ms
(about 2 to 3 ms per run). The call reads every run's file whatever the cap is, so time grows with the number of runs.

**The cap.** `STRIP_RUN_CAP` is 500 runs, about seven times the 69 measured. The 1.5 s for 500 runs is an estimate
extrapolated linearly from those two measurements, not a measurement. The page already receives the whole list, so the cap
bounds only what the strip counts: when more than 500 runs exist and a run beyond the cap started in the seven days, the
cost reads "at least" and its tooltip says why (`capWindow` in `runs-model.ts`). The server's work is not capped by this
change, so a project with thousands of runs would still pay the full read; capping that is a separate decision.

## Deviations found while implementing

- **The goal is not recorded by any run.** AC-08 and the data model say the goal comes from the run's trace, but no span
  attribute or event of today's engine carries it and the workflow model has no top-level goal. The contract field
  `goal` and the goal line of the row exist and are tested, and nothing fills the field yet. Writing it needs the engine
  to record it (a span attribute, which the spec classes as outside this change), so it is left for a follow-up spec.
- **Run a workflow keeps opening the Run panel.** AC-14 says the button goes to the Workflows screen, but that screen has no
  Run action in this branch, so going there would remove the only way to start a run from the page.
- **Run again and inputs.** The maintainer asked that a workflow declaring `inputs` opens the existing launch form, empty,
  instead of starting at once. The page has no launch form: `WorkflowSummary` does not carry `inputs`, `StartRunRequest`
  has no field for them, and the Run panel only confirms what a workflow will use before it starts. **Run again** therefore
  goes through the same Run panel path as **Run**, which is the only path that exists. A launch form needs a contract change
  (the workflow's inputs on `WorkflowSummary`, values on `StartRunRequest`), which `api-surface.md` does not allow in this
  change, so it is left for its own spec.
- **The header button.** **Run a workflow** keeps opening the Run panel for now. Once the Workflows screen change (#272)
  has merged, it should link to the Workflows screen, as AC-14 says.

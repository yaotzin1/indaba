# Review: Runs screen redesign

> **Status**: reviewed 2026-12-22 by the implementing agent alone. No second reviewer read it, and no real browser was used.

Stages run: implement (T-01 to T-08), verify and review. The specification, plan and tasks were written before; this change
did not redo stages 1 to 5. `api-surface.md` was not changed.

1. **Boundary and layering.** The three fields are declarations in `@indaba/core`'s web contract. `@indaba/engine` fills
   `endedAt` and `stoppedAt` from the records its reducer already builds (`stoppedStep` in `trace-reader.ts`), and
   `@indaba/server` only cleans them. The strip, the filters and the duration are pure functions in
   `packages/web/src/runs-model.ts`, and the screen holds the one clock, so no row owns a timer.
2. **Determinism and failure isolation.** The model functions take `now` as an argument and read no clock. A trace with no
   end, no step or an unreadable id leaves the field absent and the row stays. A refused **Stop** shows the existing
   message and leaves the row unchanged, and a failed workflow read removes only the Re-run buttons.
3. **Public surface and semver.** `RunSummary` gains three optional fields, which is a minor below 1.0, as
   `api-surface.md` classifies it. The server's contract version moves from 1.11.0 to 1.12.0 and the tests that assert it
   were updated. `summaryOf`, `filterRuns` and `durationMs` are in the private `@indaba/web`. Two deviations from the
   specification are recorded in `plan.md`: `goal` is declared and rendered but no run records one, and **Run a workflow**
   still opens the Run panel because the Workflows screen has no Run action in this branch.
4. **Security.** The goal and the step id are drawn as React text. The server runs `sanitize` over both, and the step id
   is also held to the step-id pattern before it is read. The run id is shown whole only in `title` and in the clipboard
   call. No path is added, and **Stop** and **Re-run** reuse the existing origin checks and confirmations.
5. **Observability and honest numbers.** No span or event is added. The strip's rate and cost come from `summaryOf`: a rate
   with no finished run reads "no finished runs", and a cost with nothing known reads "unknown". The cap of 500 runs is
   a chosen number, and the 1.5 s it implies is an extrapolation from 69 runs read in about 0.2 s, labelled so in `plan.md`.
6. **Dependencies and packaging.** No dependency is added.
7. **Verification.** `pnpm qa` and the node gates are reported in the hand-off, not copied here. The new tests cover the
   model (empty window, partial and unknown cost, cap), the reader (ended, failed, escalated, running, cut off and
   odd-id traces), the server's cleaning, and the screen (strip, pills, dropdown, search, columns, copy, the ticking and
   hidden-tab clock, **Stop**, **Re-run** and each reason it is disabled). The built page was opened once in Chrome on Windows (copied traces of this repository's own runs, light and dark), which
showed the strip, the pills, the columns, the step after the state and the durations. In that look, the hover reveal of
the row buttons, **Stop**, **Re-run**, **Copy**, the phone layout, a screen reader and Linux and macOS were not tried. The
running clock was seen only in the unit tests. Two real screenshots were added (`docs/assets/web-view-runs-light.png` and
`-dark.png`); they are PNG conversions of the 1266 by 677 Chrome captures, smaller than the 1280 by 860 of the older images.
The two older `web-view-run-*.png` images show the single Run screen, which this change does not alter, so they are not stale.
In those captures, runs of December 18 whose traces have no end count as "Active runs", because a trace of a run that died
does not say so; that is how the list already read their state.

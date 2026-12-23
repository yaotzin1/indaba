# Review: Runs screen redesign

> **Status**: reviewed 2026-12-22 by the implementing agent alone; no second reviewer read it.

Stages run: implement (T-01 to T-08), verify and review. The specification, plan and tasks were written before; this change
did not redo stages 1 to 5. `api-surface.md` was not changed.

1. **Boundary and layering.** The three fields are declarations in `@indaba/core`'s web contract. `@indaba/engine` fills
   `endedAt` and `stoppedAt` from the records its reducer already builds (`stoppedStep` in `trace-reader.ts`), and
   `@indaba/server` only cleans them. The strip, the filters and the duration are pure functions in
   `packages/web/src/runs-model.ts`, and the screen holds the one clock, so no row owns a timer.
2. **Determinism and failure isolation.** The model functions take `now` as an argument and read no clock. A trace with no
   end, no step or an unreadable id leaves the field absent and the row stays. A refused **Stop** shows the existing
   message and leaves the row unchanged, and a failed workflow read removes only the Run again buttons.
3. **Public surface and semver.** `RunSummary` gains three optional fields, which is a minor below 1.0, as
   `api-surface.md` classifies it. The server's contract version moves from 1.11.0 to 1.12.0 and the tests that assert it
   were updated. `summaryOf`, `filterRuns` and `durationMs` are in the private `@indaba/web`. Two deviations from the
   specification are recorded in `plan.md`: `goal` is declared and rendered but no run records one, and **Run again** has
   no launch form for a workflow with `inputs`, because the page has none. **Run a workflow** goes to the Workflows screen.
4. **Security.** The goal and the step id are drawn as React text. The server runs `sanitize` over both, and the step id
   is also held to the step-id pattern before it is read. The run id is shown whole only in `title` and in the clipboard
   call. No path is added, and **Stop** and **Run again** reuse the existing origin checks and confirmations.
5. **Observability and honest numbers.** No span or event is added. The strip's rate and cost come from `summaryOf`: a rate
   with no finished run reads "no finished runs", and a cost with nothing known reads "unknown". The cap of 500 runs is
   a chosen number, and the 1.5 s it implies is an extrapolation from 69 runs read in about 0.2 s, labelled so in `plan.md`.
6. **Dependencies and packaging.** No dependency is added.
7. **Verification.** `pnpm qa` and the node gates are reported in the hand-off, not copied here. The new tests cover the
   model (empty window, partial and unknown cost, cap), the reader (ended, failed, escalated, running, cut off and
   odd-id traces), the server's cleaning, and the screen (strip, pills, dropdown, search, columns, copy, the ticking and
   hidden-tab clock, **Stop**, **Run again** and each reason it is disabled). The built page was driven in real Chrome (headless, over the DevTools protocol, with a scratch project of invented
workflows, a scratch `APPDATA` and a server started with `indaba ui`) on Windows. Checked there:

- The row buttons are hidden at rest (opacity 0) and shown on hover and on keyboard focus; a Tab pass reached **Copy** and
  **Run again** of every row that has them, with a visible focus outline of 3 px.
- **Copy** wrote the whole run id to the clipboard, showed "Copied" and did not open the run.
- **Run again** started a real scratch run through the Run panel (the first-run confirmation, then the run), and its `title`
  says the earlier inputs are not replayed.
- A running row showed `@ sync` and a duration that counted up each second (7 s, then 10 s) and the strip counted it as
  active; **Stop** asked first, then stopped the run, which showed as cancelled.
- The narrow layout at 390 px wide (light and dark) turned the list into cards with no horizontal overflow (page width equal
  to the viewport).
- One defect was found and fixed with a test: "Stopping..." stayed under the title after the run had ended.

Not checked: a screen reader, a real phone, the layout between 560 and 1280 px, Edge, Firefox and Safari, Linux and macOS,
the hidden-tab pause of the clock in a real browser (unit-tested only), and a **Stop** refused with `not_started_here`
(unit-tested only). **Run again** for a workflow with `inputs` could not be checked: the page has no launch form (see
`plan.md`). Two real screenshots were added (`docs/assets/web-view-runs-light.png` and `-dark.png`, 1280 by 900, from
invented workflows, with no pointer drawn). The two older `web-view-run-*.png` images show the single Run screen, which
this change does not alter, so they are not stale.

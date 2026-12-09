# Tasks: telemetry-web

> Stage 4. Pure scales and the model hook first, then the components, then the screen and the route, documentation
> last. `[ ]` open, `[x]` done. One pull request, after `telemetry-model` is merged.

- [ ] T-01 `scale.ts` and `palette.ts` (AC-06). Tests: ticks for tiny, huge and equal ranges; an empty domain; a time
  scale; the palette's contrast ratios against both themes computed from the variables; every series has its own pattern.
- [ ] T-02 `model.ts`: `telemetryOf` over the store's run, memoised; the filter (AC-02, AC-04). Tests: the totals equal
  the Run screen's header; a filter narrows calls and rows and totals consistently; unknown filter values are ignored.
- [ ] T-03 `router.ts`: the telemetry route and its query (AC-01, AC-04). Tests: parse and `hrefOf` round-trip; Back and
  Forward; a bad query is ignored.
- [ ] T-04 `charts/`: `BarChart`, `StackedBars`, `LineChart`, `TimelineChart`, `OutlierStrip` (AC-03, AC-06, AC-07).
  Tests in happy-dom: marks from a small model; an unknown value gets its own mark; each chart has `role="img"` and a
  label; markup-like names stay text; keyboard focus moves between marks.
- [ ] T-05 `tables.ts` and `TelemetryScreen.ts`: strip, picker, filter bar, tables, pause (AC-03, AC-04, AC-05, AC-08).
  Tests: every chart has a table with the same numbers; pausing stops the redraw and resuming catches up; a trace with
  no rounds shows `not recorded` where a round chart would be.
- [ ] T-06 `RunScreen.ts`: the tab and the dynamic import (AC-01). Tests: opening the Run screen loads no chart module;
  opening the tab does; the built output has the charts in their own file (a check of the Vite output, run by `pnpm
  build` in the test).
- [ ] T-07 live (AC-05). Tests: events arriving while the tab is open change the figures; the same finished run looks
  the same as it did live.
- [ ] T-08 the layers test of the page still passes (imports only core's pure functions and types); the server tests pass
  untouched (AC-09).
- [ ] T-09 docs: `docs/web-view.md`, `docs/web-view-development.md` (the chart modules and the import rule),
  `docs/playbook.md`, `docs/ai-playbook.md`, `README.md` if it names views, `CHANGELOG.md`, `docs/whats-new.md`,
  `specs/DEPENDENCY_MAP.md`; run `pnpm site`. Manual: `indaba ui` on a real run, light and dark, keyboard only once;
  say what was and was not seen.

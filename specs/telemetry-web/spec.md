# Specification: the telemetry view in the web view (`telemetry-web`)

> **Status**: Stages 1 and 2 done (2026-12-09; epic C-01 to C-06 confirmed). Stages 3 to 5 done (plan, tasks, analysis). No code.
> **Stage entry**: 1
> **Semver impact**: minor (provisional): a new screen in the page of `indaba ui`; the page is not a public API, but a
> route is added.
> **Epic**: [`telemetry-epic`](../telemetry-epic/spec.md), feature `TEL-3`. **Needs**: [`telemetry-model`](../telemetry-model/spec.md).
> **Builds on**: [`web-app`](../web-app/spec.md) (the Run screen, `CostTable`), [`message-rendering`](../message-rendering/spec.md).

---

## 1. The problem

The web view's Run screen has a cost table. The web has room for what a terminal does not: real charts, hover, wide
tables. A person who opens `indaba ui` to see where a run's money went finds a table of steps.

## 2. User stories

- **US-01.** As a person on the Run screen, a `Telemetry` tab (route `/runs/<id>/telemetry`) shows the telemetry of the
  run, and Back and Forward follow it like any route.
- **US-02.** As that person, I see a totals strip, then charts and tables: **cost and tokens by step, agent, round,
  participant and attempt** (bar and stacked-bar charts with a sortable table beside each), **cumulative cost and tokens
  over time** (lines), a **timeline** of calls (one bar per call, parallel steps in parallel lanes), **cost per call**
  (a strip that shows the one outlier), and **attempt waste** (the share spent on attempts that did not complete a step).
- **US-03.** As that person, hovering or focusing a mark shows its numbers; clicking a call opens its step on the Run
  screen; a filter narrows every chart and table to a step, an agent or a time range, and the filter is in the address.
- **US-04.** As that person, the page keeps updating while the run works, with a pause control, and a finished run
  looks the same as it did live.
- **US-05.** As a person who cannot use colour or a pointer, every chart has its table, charts are labelled for a screen
  reader, and nothing depends on colour or on hover.

## 3. Acceptance criteria

- [ ] AC-01 (US-01) The route and tab exist; the Runs list links to it; the page never loads a chart module until the tab
  opens, so the Run screen loads as fast as before.
- [ ] AC-02 (US-02) All figures come from `telemetryOf`, imported from `@indaba/core` (the page may import its pure
  functions). The page adds up nothing; a test fails when it does (it greps the telemetry modules for `reduce` over a
  price or token field, or compares against the model over fixtures).
- [ ] AC-03 (US-02) The views of US-02 exist, each with its table; the totals strip equals the Run screen's header
  (epic AC-02, AC-05 of the model).
- [ ] AC-04 (US-03) Tooltips, click-through and the filter work with the keyboard; the filter is in the query of the
  address, so a link shares the view.
- [ ] AC-05 (US-04) The view updates from the existing event stream; pausing stops the redraw but not the stream; a
  `paused` mark shows, and resuming catches up.
- [ ] AC-06 (US-05) Contrast, text alternatives and the table of every chart meet the existing page's accessibility
  rules; mark colours come from a palette whose colours differ in lightness as well as hue, and each series also has its
  own shape or pattern; light and dark themes both work.
- [ ] AC-07 Charts are drawn as SVG by Indaba's own code from the model (epic R-03; C-03: no library). No agent text is
  ever inserted as markup; names go in as text.
- [ ] AC-08 A trace missing a field (epic AC-07) shows `not recorded` in the place of the chart that needs it.
- [ ] AC-09 The server and the CLI do not change for this feature (the history endpoint is `telemetry-history`): the page reads the run it reads today. C-02 adds cache tokens, so
  the server's cleaning of text fields is extended to the new fields.

## 4. Parity

See the table in [`telemetry-tui`](../telemetry-tui/spec.md) section 4; the web view shows everything the dashboard shows.

## 5. Non-goals

No chart editing, saved dashboards or layouts; no remote data; no change to the server's authentication.

## Artifacts not written

- `data-model.md`: no new state beyond the route's filter, in the address.
- `events.md`: no span or event.
- `research.md`: no dependency is added (C-03).

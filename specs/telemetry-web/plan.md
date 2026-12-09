# Plan: telemetry-web

> Stage 3. Contract: [`api-surface.md`](api-surface.md). Needs `telemetry-model`. Order: [`../telemetry-epic/plan.md`](../telemetry-epic/plan.md).

## Modules touched (`@indaba/web`)

| Path | Change |
| :--- | :--- |
| `src/ui/router.ts` | `Route` gains `{ name: 'telemetry', runId, filter }`; `parseRoute` and `hrefOf` read and write `/runs/<id>/telemetry` and its query (`step`, `agent`, `from`, `to`, `view`) |
| `src/ui/RunScreen.ts` | a `Telemetry` tab link beside the run's own view; the tab's page is loaded with a dynamic `import()` so the charts are a separate file the Run screen does not load (AC-01) |
| `src/telemetry/model.ts` (new) | calls `telemetryOf` over the run from the page's store, memoised on the run's identity; applies the filter by narrowing the model's calls and recomputing rows locally from the filtered calls with the same core functions |
| `src/telemetry/scale.ts` (new) | pure: linear and time scales, "nice" ticks, band scales; no DOM |
| `src/telemetry/palette.ts` (new) | the series colours as CSS variables with a pattern id for each series; light and dark |
| `src/telemetry/charts/` (new) | React components that return SVG from props: `LineChart`, `BarChart`, `StackedBars`, `TimelineChart`, `OutlierStrip`; each takes the model rows and a `describe` text for the screen reader |
| `src/telemetry/TelemetryScreen.ts` (new) | totals strip, view picker, filter bar, charts and their tables, pause control |
| `src/telemetry/tables.ts` (new) | column definitions of the `apsw-gridwright` tables (already a dependency); one per breakdown and one for calls |
| `src/styles.css` | the palette variables, chart text and axis styles, focus rings |
| `src/messages.ts` | every new label, in the page's message table |

No change to `@indaba/server`: the page reads the run it reads today, and the optional cache numbers pass through
the server's cleaning like the other numbers (no text field is added).

## Charts

| Chart | Marks | Interaction |
| :--- | :--- | :--- |
| Spend by step, agent, round, participant, attempt | horizontal bars (stacked by input, output, reasoning where known) | hover or focus shows the row; click filters |
| Over time | two lines (cumulative cost, cumulative tokens) with a step shape (C-01), a marker on each call end | hover shows time and values; a drag or the filter fields set a time range |
| Timeline | one bar per call in lanes by step; open end for a running call; failed in a second pattern | click opens the step on the Run screen |
| Cost per call | a strip of one mark per call on a log-free linear scale, the largest labelled | hover |
| Attempt waste | one stacked bar: completed versus failed or escalated attempts | hover |

Every chart is `role="img"` with an `aria-label` from its `describe` text, sits beside a table with the same numbers,
and has keyboard focus on its marks (arrow keys move, Enter acts). Series differ by colour **and** pattern; the palette
checks contrast against both themes in a test that computes ratios from the variables.

## Live and pause

The page already receives the run's events through its store; `TelemetryScreen` subscribes to the same store. Pausing
keeps the last model in component state and shows `paused`; resuming drops it. No second connection is opened.

## Security

Agent-supplied names appear as React text children and attribute strings, never as markup; SVG `title` and `aria-label`
are built from text, not from markup; a test feeds a name that looks like markup and checks the DOM has it as text.

## Trade-offs

- **Hand-drawn SVG** (C-03): about five chart components and a small scale module, against a library's size, licence tree
  and styling limits. Cost: more code to test; benefit: no dependency, exact control of the accessible table and patterns.
- **Filter in the address.** Shareable and Back-friendly; costs a parse step and a bound on accepted values (unknown
  values are ignored, never an error).
- **Recompute rows from filtered calls** rather than ship filtered rows from the model: one more use of core's functions,
  no new model API.

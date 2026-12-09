# Plan: telemetry-tui

> Stage 3. Contract: [`api-surface.md`](api-surface.md). Needs `telemetry-model`. Order: [`../telemetry-epic/plan.md`](../telemetry-epic/plan.md).

## Modules touched (`@indaba/tui`)

| Path | Change |
| :--- | :--- |
| `src/ink/app.ts` | `keyName`: a key with `meta` and the input `t` is `alt-t`; every other `meta` key is still dropped. The app computes the model from the run with `useMemo` on the run's identity and passes it down |
| `src/ui-state.ts` | `KeyName` gains `alt-t`; `UiState` gains `view: 'run' \| 'telemetry'` and a `telemetry` sub-state (panel, sort column and direction, scroll, frozen). `reduceUi` routes keys by `view`; in `telemetry` view the run view's keys do not act |
| `src/telemetry-state.ts` (new) | the sub-state's reducer: panel switching (`tab`, `1`..`4`), sort, scroll, `f` freeze, `esc` and `alt-t` back |
| `src/telemetry-screen.ts` (new) | `renderTelemetry(model, state, size, style)` returns lines; calls the panel renderers |
| `src/charts.ts` (new) | pure helpers: `barRow`, `columnChart`, `timelineRows`, `table`; glyph sets for the two modes |
| `src/screen.ts` | draws `renderTelemetry` instead of the run screen when `view` is `telemetry`; the key line shows the telemetry keys; the title says which view |
| `src/replay.ts` | opening a finished run uses the same screen (no change if it goes through `App`; a test says so) |

Home's key table (`keymap.ts`) is for Home and is not touched; the dashboard's key line is in `screen.ts` and the new
keys are added to its source table so the `?` text and the documentation come from one place, as `tui-home` does.

## Glyphs and width

- Two sets, chosen by the `ascii` prop the app already has: blocks `▁▂▃▄▅▆▇█` for curves with the full block `█` for
  bars, or ASCII `.:-=+*#@` for curves with `#` for bars. A test lists every character the screen can emit and fails on any
  outside the two sets plus box-drawing the dashboard already uses.
- Width comes from the size parameter; at 80 columns each panel has a layout of its own; under the width a chart
  needs, the table is shown and a line says "chart needs N columns".
- The colour is a parameter; with none, series differ by glyph, and every bar prints its value.

## Panels

| Panel | Content | Data |
| :--- | :--- | :--- |
| Spend | one table at a time: steps, agents, rounds, participants, attempts (`left`/`right` change which); a bar per row for the share; sort by column | `steps`, `agents`, `rounds`, `participants`, `attempts` |
| Over time | two curves on one time axis (cost, tokens) as column charts of the same width; first and last time, last value | `series` |
| Timeline | one row per call: name, a bar placed on the time axis, cost; failed and open marks; scroll | `calls` (`callsDropped` is shown) |
| Calls | every call as a row with all its figures; sort | `calls` |

Header strip (always): cost, input, output, reasoning, calls, wall, agent time, parallelism, `frozen` mark.

## Live and freeze

The app already folds records a few times a second (`flushMs`). The model is recomputed from the folded run, not per
record. Freeze keeps the model that was on screen in `telemetry.frozenModel`; unfreeze drops it. Recomputing is linear in
the calls and is bounded by the model's own bounds.

## Trade-offs

- **`alt+t` over a letter.** Chosen by the maintainer (C-06). The cost is terminal reach, handled by a plain-letter
  alternate only if a terminal shows the need; the table entry already allows more than one key.
- **Column charts, not braille.** Braille gives more resolution but is not in the safe glyph subset and reads badly in
  many fonts; blocks are enough for a curve of a run's size.
- **Own drawing code, no library** (epic R-02): the helpers are small, pure and tested directly.

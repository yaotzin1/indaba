# Specification: the telemetry view in the dashboard (`telemetry-tui`)

> **Status**: Stages 1 and 2 done (2026-12-09; epic C-01 to C-06 confirmed). Stages 3 to 5 next. No code.
> **Stage entry**: 1
> **Semver impact**: minor (provisional): a new view and one key in `@indaba/tui`; no change to existing keys.
> **Epic**: [`telemetry-epic`](../telemetry-epic/spec.md), feature `TEL-2`. **Needs**: [`telemetry-model`](../telemetry-model/spec.md).
> **Builds on**: [`tui`](../tui/spec.md), [`tui-agent-panes`](../tui-agent-panes/spec.md) (focus, panes), [`tui-home`](../tui-home/spec.md) (the key table).

---

## 1. The problem

The dashboard of a run shows steps, the output of one, and the board. It has no place for the question "what is this run
spending?" beyond one cost word per step.

## 2. User stories

- **US-01.** As a person in the dashboard of a run, one key switches to the telemetry view and the same key (or Esc)
  returns, keeping the selected step and the scroll of the run view.
- **US-02.** As that person, I read a header strip of totals, then panels I can move between: **Spend** (cost and tokens
  by step, agent, round, participant and attempt, as tables ordered by any column and as bars), **Over time** (the
  cumulative cost and token curves), **Timeline** (one row per call on a time axis) and **Calls** (every call as a
  table row with its figures).
- **US-03.** As that person, the view moves as the run works, and I can freeze it to read, and unfreeze.
- **US-04.** As that person on a narrow or colourless terminal, the same numbers are in tables and the charts degrade
  to something readable.

## 3. Acceptance criteria

- [ ] AC-01 (US-01) `alt+t` (C-06) opens the telemetry view from the run
  screen and from a run opened out of Home; it is in the key table with its label, and a plain-letter alternate that no view uses is added to the same entry if the plan finds a terminal where `alt+t` does not arrive; so the key line, the `?` overlay and
  the documentation come from one table, as in `tui-home` AC-03. The view is read-only and starting or stopping a run
  is unaffected.
- [ ] AC-02 (US-02) All figures come from `telemetryOf` (epic AC-01). The header strip shows cost, tokens (input, output,
  reasoning), calls, wall time, agent time and the largest parallelism, each with `unknown` or `at least` per epic AC-02.
- [ ] AC-03 (US-02) The four panels switch with `tab` and a number key; the panel with the arrow keys is marked as in
  `tui-pane-focus`. Tables order by the column named with a key and show the share of the total; bars are drawn
  from the table's rows.
- [ ] AC-04 (US-02) **Over time** draws the cumulative cost and the cumulative tokens as two lines of block-glyph
  columns on a shared time axis, labelled with the first and last time and the last value; **Timeline** draws one row
  per call (up to the rows that fit; the rest by scrolling) as a bar from its start to its end on the run's time
  axis, with its step, agent and cost beside it, a mark for a failed call and an open end for a running one.
- [ ] AC-05 (US-03) While the run works the view redraws when the run view changes and no faster than the dashboard
  already redraws; `f` freezes the numbers shown (a `frozen` mark appears), and unfreezing catches up in one redraw.
- [ ] AC-06 (US-04) At 80 columns every panel is usable. Below that, the charts give way to their tables and say so.
  With `NO_COLOR` or a terminal with no colour, charts use only shape (glyph density and position) and every bar has
  its number printed.
- [ ] AC-07 Glyphs and styles are from the terminal-safe subset the dashboard already uses; a test fails when a chart
  writes a character outside it. Agent-supplied names go through the sanitizer.
- [ ] AC-08 A replay (`indaba watch <run>` on a finished run) shows the same view from the trace.
- [ ] AC-09 `watch --plain` is unchanged. The drawing functions are pure (model and size in, lines out), so they are tested
  without a terminal, and the screens at 80 and a wider width are covered by snapshot-free tests of their content.

## 4. Parity with the web view and `--plain`

| Capability | Dashboard | Web view (`telemetry-web`) | `--plain` / CLI |
| :--- | :--- | :--- | :--- |
| Totals strip | yes | yes | the existing cost line |
| Spend tables and bars | yes | yes | `indaba telemetry` (`telemetry-history`) |
| Over time | yes (block glyphs) | yes (SVG) | no |
| Timeline | yes | yes | no |
| Calls table | yes | yes | `indaba telemetry --csv` |
| Freeze | `f` | pause control | n/a |

## 5. Non-goals

No mouse requirement; no chart library; no editing; no history across runs (`telemetry-history`).

## Artifacts not written

- `data-model.md`: no new state beyond the view's selected panel, sort and frozen flag, which live in `ui-state`.
- `events.md`: no span or event.
- `research.md`: no dependency.
- `plan.md`: written at stages 3 and 4.
- `tasks.md`: written at stages 3 and 4.

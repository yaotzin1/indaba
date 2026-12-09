# Tasks: telemetry-tui

> Stage 4. Pure drawing first, then state, then the screen and the key, documentation last. `[ ]` open, `[x]` done.
> One pull request, after `telemetry-model` is merged.

- [ ] T-01 `ink/app.ts`: `keyName` returns `alt-t` for `meta` + `t` and still drops every other `meta` key (AC-01).
  Tests: `alt+t` reaches the reducer; `alt+x`, `ctrl+t` and a plain `t` are as before.
- [ ] T-02 `charts.ts`: `barRow`, `columnChart`, `timelineRows`, `table` with both glyph sets (AC-04, AC-06, AC-07).
  Tests: exact lines for a small model; an empty series; one point; all-unknown values draw an unknown mark, not a
  zero bar; every bar prints its value; a test lists the characters emitted and fails outside the two sets.
- [ ] T-03 `telemetry-state.ts` and `ui-state.ts`: `view`, panel, sort, scroll, freeze, back (AC-01, AC-03, AC-05).
  Tests: `alt-t` toggles and `esc` returns with the run view's selection and scroll untouched; `tab` and `1`..`4`
  switch panels; sort flips; `f` freezes and unfreezes; keys of the run view do nothing while in telemetry.
- [ ] T-04 `telemetry-screen.ts`: the header strip and the four panels (AC-02, AC-03, AC-04). Tests at 80 columns and a
  wider width: each panel's content; `unknown` and `at least` shown from the counts; `callsDropped` shown; names pass the
  sanitizer (a name with a control sequence is shown without it).
- [ ] T-05 `screen.ts`: draws the telemetry screen for the `telemetry` view; key line and `?` text from one table
  (AC-01). Tests: the key line in both views; the table lists `alt+t`; the documentation test of keys still passes.
- [ ] T-06 live and replay (AC-05, AC-08). Tests: records arriving while in telemetry change the numbers; frozen, they
  do not, and unfreezing catches up; a finished run opened with `indaba watch <run>` shows the same view.
- [ ] T-07 narrow and plain (AC-06). Tests: under the width a chart needs, the table and the "needs N columns" line;
  `NO_COLOR` and ASCII mode.
- [ ] T-08 `watch --plain` unchanged (AC-09): the existing plain-output tests pass untouched.
- [ ] T-09 docs: `docs/terminal.md` (the view, `alt+t`, panels, freeze), `docs/getting-started.md` if it lists keys,
  `docs/playbook.md`, `docs/ai-playbook.md`, `README.md` if the feature list names views, `CHANGELOG.md`,
  `docs/whats-new.md`, `specs/DEPENDENCY_MAP.md`; run `pnpm site`. Manual: a real two-agent run in a terminal, once
  in Windows Terminal; say whether `alt+t` arrived and, if not, which alternate was added.

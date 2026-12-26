# Review: tui-redesign

> **Status**: self-review by the author. No independent read by another agent and no human review has been done.

## Stages

Specify, clarify, plan, tasks, implement, verify and this review were run. Analyze was done as part of planning and has no
separate record. The clarifications were decided by the author and were not put to the maintainer.

## Acceptance criteria

| AC | Evidence |
| :--- | :--- |
| AC-01 alternate screen | `redesign-screens.test.ts` for Home (default, `false`, abort). The dashboard, settings and inputs screens pass the same option but have no test of their own for it. |
| AC-02, AC-03 frames and footer | "every size fits the terminal" at six sizes, `layout.test.ts`, `pane-focus.test.ts` |
| AC-04 rows | `home-screen.test.ts`, `screen.test.ts`; frames read by eye at 80, 120, 130 and 180 columns |
| AC-05 glyphs and ASCII | the size test checks every drawn character in ASCII mode; `trace-plain.test.ts` |
| AC-06 to AC-09 Home | `redesign-models.test.ts`, `redesign-screens.test.ts`. The once-a-second tick has no test of its own. |
| AC-10 to AC-14 dashboard | `redesign-run.test.ts`, `redesign-screens.test.ts`, `screen.test.ts` |
| AC-15 to AC-18 lists | `redesign-models.test.ts`, `redesign-run.test.ts`, `workflows-screen.test.ts`, `run-flow-screen.test.ts` |

## Expectations changed on purpose

Layout widths and row counts (frames), the marks `√`, `×` and `□`, two spaces in the key line, the short key word
`Enter open`, the inspector under the list below 80 columns, and earlier attempts shown on request instead of always.

## Self-review

1. **Boundary and layering.** Nothing in `core`, `runners` or the CLI changed. The engine change is two glyphs. Only
   `ink/adapter.ts` imports `ink` and `react`, and `layers.test.ts` passes. No concrete runner is named.
2. **Determinism and failure isolation.** The pure models and screen builders read no clock or environment; `now` is passed
   in. The once-a-second timers are removed when nothing runs or the screen closes. A bulk edit changes entries one at a
   time, counts failures and keeps the successes. No process or worktree is created by new code.
3. **Public surface and semver.** Breaking under 0.x, recorded in `api-surface.md` and `CHANGELOG.md`. The types of the new
   pure modules are internal except where an exported type names them.
4. **Security.** No new shell, path, URL or HTTP use. Trace and registry text is sanitized before it is drawn, and the size
   test feeds an OSC title and a screen clear through Home. The dashboard and the workflow lists have no new hostile-input
   test. New log records carry an action and a count, with no typed text.
5. **Observability and honest numbers.** No span or attribute changed. An unknown cost says `unknown`, a partial one
   `at least`, no finished run gives no rate, and a step with an unknown cost has no bar.
6. **Dependencies and packaging.** No dependency changed. `pnpm build` and `pnpm smoke` pass on the packed install.
7. **Verification.** `pnpm qa` (310 test files, 5781 passed, 9 skipped, 95.86% statements), `pnpm e2e`, `pnpm build`,
   `pnpm smoke` and the node gates exited 0. They were run on Linux only; Windows and macOS are left to CI.

## Not done, and known

- Nobody has run the screens on a real Windows Terminal or xterm. Every check used a fake terminal or a rendered string.
- The SVG screenshots in `docs/assets` are drawn from rendered frames with invented run data, and they are not captures of a real terminal.
- Very narrow terminals clip the header's cost sentence and drop table columns.
- The web rules are mirrored by hand in `runs-model.ts` and `run-model.ts`, and no test compares the two copies.

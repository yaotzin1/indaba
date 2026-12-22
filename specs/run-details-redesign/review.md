# Review: Run details redesign

> **Status**: self-reviewed on `feat/run-details-redesign` (2026-12-22) by the implementing agent; not yet reviewed by a person.

## 1. Boundary and layering

All changes are in `@indaba/web` (the page) and one change of `docs/` and `CHANGELOG.md`. The new `run-model.ts` is pure and
imports only `@indaba/core` functions and the page's own modules; the layers test of the web package passes. Nothing in
`@indaba/core`, the engine or the server changed.

## 2. Determinism and failure isolation

The helpers (`attemptsOf`, `commandRows`, `attemptOutput`, `visibleOutput`, `costShares`, `failurePolicySentence`,
`findMatches`, `lineKind`) are pure and read no clock. The one new use of time is the page's existing one-second tick, which
now skips a hidden tab. A cut-off or unreadable trace shows what could be read; a clipboard that refuses says so for three
seconds.

## 3. Public surface and semver

Minor, as `api-surface.md` states. No export of a published package, option, workflow field, event or span attribute
changed; one browser-storage key (`indaba.run.graphCollapsed`) and one address parameter (`?view=graph` on a workflow
address) were added. **Gap against the contract (C-03):** the trace keeps output per command (T-01, recorded in `plan.md`),
so selecting a command needs no change, but the command's text is recorded only on the span (`indaba.label`) and is not in
`RunnerView`. AC-10 asks for the text; the page shows the runner's name there. `api-surface.md` was not edited, as the rule
requires.

## 4. Security

Output, commands, runner names and tooltips are drawn through React as text; search marks text and never builds markup;
tests feed markup to the viewer, the search and the tables and find no element. No link is made from output (Markdown keeps
its existing `http`/`https` rule). **Copy** writes to the clipboard only after a click. No path or secret is added. The
security audit reports no findings.

## 5. Observability and honest numbers

No span or event changed. A cost that is unknown is drawn as "unknown" with no bar, and a step with a price of zero is the
only one that can show a share of 0. The share is of the known costs and the card says so. The **(i)** text states how many
calls have no price; nothing is estimated. The budget row was removed because the contract has none.

## 6. Dependencies and packaging

None added. The cost table and the step list no longer use `apsw-gridwright` (still used by the Runs screen and others).

## 7. Verification

- `pnpm lint`: no errors (pre-existing warnings and infos only). `pnpm typecheck`: clean.
- `pnpm vitest run --coverage packages/web`: 24 files, 576 tests pass; the new and changed files are at 91 to 100 percent
  statements (`run-model.ts` 100, `OutputViewer.ts` 100, `StepPanel.ts` 99, `StepsGrid.ts` 100, `RunScreen.ts` 92).
- The full `pnpm qa` run on this machine had 77 failures in 17 engine test files, all 30-second timeouts of
  git-worktree tests under load; `worktree-refs.test.ts` passed when run alone. No file of the engine changed.
- `node scripts/check-workflow.mjs`, `node scripts/security-audit.mjs --source`, `node scripts/build-site.mjs --check`,
  `node scripts/sync-agent-docs.mjs --check` and `node --test scripts/*.test.mjs` pass.
- Screenshots: `docs/assets/web-view-run-dark.png` and `web-view-run-light.png` were replaced by real captures of the built page (Chrome, 1130 by 1064 pixels, converted from the browser's JPEG to PNG); no image is drawn or generated. The README and `docs/web-view.md` alt text and caption were rewritten; `node scripts/build-site.mjs` wrote 36 pages. The Work graph images are of another screen and were not touched.
- Real browser (T-08, partly done): the built page was served with `scripts/try-ui.mjs --demo` and opened in Chrome in the
  dark theme at one window size. Checked by eye and by script: the header actions, **Copy**, the graph at the height of
  its rows with the dashed retry label, the badges in the step list, the output box, the sticky `position` of the right
  column. Not checked in a browser: the light theme, a long failing run, narrow widths, the **Expand** dialog, scrolling of
  the sticky column, and keyboard use. Those rest on the jsdom tests only.

## Known gaps

- AC-10: the text of a command (see section 3). It needs an optional `label` on `RunnerView`, filled from `indaba.label` in
  `packages/engine/src/trace/view.ts`; the contract must be amended at stage 3 first.
- The browser checks listed in section 7.
- **Re-run** finds the workflow in the registry by its name (the run's own entry wins a tie), because a run records the
  name and not the file.

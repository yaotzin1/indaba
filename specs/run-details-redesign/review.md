# Review: Run details redesign

> **Status**: self-reviewed on `feat/run-details-redesign` (2026-12-22) by the implementing agent; not yet reviewed by a person.

## 1. Boundary and layering

The changes are in `@indaba/web` (the page), `docs/` and `CHANGELOG.md`, plus the one approved optional field: `label` on
`RunnerView` in `@indaba/core`, filled in `packages/engine/src/trace/view.ts` and cleaned again in `packages/server/src/runs.ts`.
The new `run-model.ts` is pure and imports only `@indaba/core` functions and the page's own modules; the layers test of the
web package passes.

## 2. Determinism and failure isolation

The helpers (`attemptsOf`, `commandRows`, `attemptOutput`, `visibleOutput`, `costShares`, `failurePolicySentence`,
`findMatches`, `lineKind`) are pure and read no clock. The one new use of time is the page's existing one-second tick, which
now skips a hidden tab. A cut-off or unreadable trace shows what could be read; a clipboard that refuses says so for three
seconds.

## 3. Public surface and semver

Minor, as `api-surface.md` states. No export of a published package, option, workflow field, event or span attribute
changed; one browser-storage key (`indaba.run.graphCollapsed`) was added, and Edit workflow uses the `?view=graph` address parameter and the `initialView` prop that #272 added (this branch's own copies were removed in the merge
 with main). **C-03 resolved:** the trace keeps output per command (T-01, recorded in `plan.md`), but the command's text was
recorded only on the span (`indaba.label`). The maintainer approved one optional field, `RunnerView.label`, a minor change;
`api-surface.md` and `spec.md` were amended first. `CONTRACT_VERSION` stays 1.11.0, the way `requestedModel` (#201) added an
optional field of the same view without a bump, so this change does not depend on the order of the merges of #274.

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
- Screenshots: `docs/assets/web-view-run-dark.png` and `web-view-run-light.png` are real captures of the built page from the demo run, taken with headless Chrome over the DevTools protocol (1280 by 1140 pixels, PNG, no mouse pointer).; no image is drawn or generated. The README and `docs/web-view.md` alt text and caption were rewritten; `node scripts/build-site.mjs` wrote 36 pages. The Work graph images are of another screen and were not touched.
- Real browser, second pass (2026-12-22, demo run, `scripts/try-ui.mjs --demo`): **checked** in the light theme the page, the
  tries as tabs (ArrowLeft moved the selection and the output), search (1 of 2, Enter moves to the next, 0 of 0 for no match),
  the **Expand** dialog (focus moves in, Escape closes it and returns focus), widths of 1280, 760 and 420 px in both themes
  (no horizontal overflow of the page at any of them), and the sticky column in a window 420 px high (it stays inside the
  window and scrolls inside itself). The command table shows the recorded command with the runner beside it. **Found, not
  fixed:** at 420 px the dashed retry label "If fails: retry (up to 2 times)" is cut by the graph card's edge (the graph can be
  panned). **Not checked in a browser:** a long failing run with several tries, and a cost card with a partial cost (both
  covered by jsdom tests only; the demo has one retry and no model calls), keyboard use of the Tab key through the whole page,
  and a window resized by the operating system (the Chrome extension's window resize did not change the viewport, so widths
  were set by device emulation).
- Real browser (T-08, first pass, partly done): the built page was served with `scripts/try-ui.mjs --demo` and opened in Chrome in the
  dark theme at one window size. Checked by eye and by script: the header actions, **Copy**, the graph at the height of
  its rows with the dashed retry label, the badges in the step list, the output box, the sticky `position` of the right
  column. Not checked in a browser: the light theme, a long failing run, narrow widths, the **Expand** dialog, scrolling of
  the sticky column, and keyboard use. Those rest on the jsdom tests only.

## Known gaps

- **Run again** with a workflow that declares inputs cannot open an inputs form: the page has none yet ("Not there yet" in
  `docs/web-view.md`), and the start request carries no inputs. It uses the start panel, and its tooltip says earlier inputs
  are not replayed.
- The retry label is cut at 420 px, and the browser checks listed as not done in section 7.
- **Run again** finds the workflow in the registry by its name (the run's own entry wins a tie), because a run records the
  name and not the file.

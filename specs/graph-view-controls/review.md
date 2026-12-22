# Review: Graph view controls

> **Status**: implemented and verified by the gates; one manual check is not done (see section 7). Stages run: 1 to 8 of
> the feature track. The specification, the contract, the plan and the tasks were written before the code; `api-surface.md`
> was not edited during stage 6. The pure parts (`view-settings.ts`, `wrapRows`, `proposedStepIds`, the failure sentence)
> were written with their tests together, and the screens after them.

## 1. Boundary and layering

Only `packages/web` changes (private, bundled into `@indaba/server`). `@indaba/core`, the engine, the runners, the server
and the CLI are untouched. `packages/web/src` still imports only types from `@indaba/core` and names no built-in runner:
the "API" badge is decided from the catalog's capability flags, passed to `buildWorkflowGraph` as a set of runner names
(`GraphView` builds it from `catalog.runners`, the same rule `stepBrickEdit` uses for the API brick).

## 2. Determinism and failure isolation

`wrapRows` is a pure function of the laid-out graph and the width: ranks are the distinct x of the dagre layout, rows are
cut greedily in rank order, and positions and `bends` are arithmetic on those values, so the same workflow and direction
give the same picture (tested, AC-05). Zoom is view state of `RunGraph` and never enters the layout. A stored value that
is not a known word is ignored, and a refusing store only loses persistence. An edge whose end is missing or whose target
lies in an earlier row keeps the ordinary edge (tested), so a cycle or a dangling reference still draws as before.

## 3. Public surface and semver

Minor, as `api-surface.md` says: nothing published changes. Two differences from the table of that file, both inside
the private package and neither a change of an exported signature of a published package:

- `buildWorkflowGraph` gained an optional fourth parameter, `apiRunners`, so that the card can say **API**. The
  contract lists the function as unchanged. The default (an empty set) keeps every existing call the same.
- Helpers the contract does not list were added for the same features: `withProposedSteps` and `markNew`
  (`graph-model.ts`, the draft with the proposal's steps appended on a copy), `effectiveDirection` and
  `DEFAULT_VIEW_SETTINGS` (`view-settings.ts`), `stepZoom`, `routePath` and `routeLabelAt` (`RunGraph.ts`).
  `AssistantPanel` gained an optional `onPending` prop and `SourceScreen` optional `from` and `store` props. They belong
  in the contract's table at the next revision of the spec; they were needed because the contract names only
  `proposedStepIds`, which cannot by itself put a step on the canvas.

No workflow field, CLI option, HTTP resource, event or span attribute changed. One browser storage key was added,
`indaba.graph-view`, holding `{ "direction"?, "grid" }`.

## 4. Security

The only new input is the stored value, which is parsed with `JSON.parse` in a `try`, read field by field with
`Reflect.get`, and compared with fixed words; it is never used as markup or a style. The proposal's step ids reach the
page as React text children, and the proposal's step object is drawn without being written anywhere before **Apply**.
No file, process, path or secret is involved. `node scripts/security-audit.mjs --source` is clean.

## 5. Observability and honest numbers

No span or attribute is added. The retry count in a failure label is `max_retries` as recorded; with none recorded the
sentence has no parenthesis ("If a fails: retry b"). The zoom value is the real zoom of the canvas, rounded to a percent.
The contrast of the new colour pairs was calculated from the theme tokens, not guessed: every pair is at least 5.1:1 in
the light theme and 5.8:1 in the dark theme (the badges use the existing `--run`, `--ok`, `--esc` and `--pend` pairs and
`--brand` on `--brand-wash`; the **New** mark is `--brand-ink` on `--brand`, 6.4:1 and 9.6:1).

## 6. Acceptance criteria

| AC | Result |
| :--- | :--- |
| AC-01 | Done and tested: the **Layout** group sits beside the tabs after a divider, two `aria-pressed` buttons, on the Graph tab only. Keyboard operation is the native button behaviour. |
| AC-02 | Done and tested: the default follows the width until a choice, and the choice holds at every width and on the expanded canvas. |
| AC-03 | Done and tested: one key, local storage only, an invalid value is ignored, refused storage is tolerated. |
| AC-04 | Done by construction and partly tested: the selection lives in `GraphView` state by step id, so a new layout keeps it; the canvas is remounted at the new direction and fits itself. "In view" was not checked in a browser. |
| AC-05 to AC-07 | Done and tested in `graph-controls.test.ts`: whole ranks, no split rank, vertical never wraps, deterministic, cross-row routes avoid every card (the test intersects each segment with each card), and the retry label is the specified sentence. |
| AC-08, AC-09 | Done and tested: zoom 25% to 200% in steps, **Fit** (never above 100%), **Grid** (stored), **Auto-layout**, keys `+`, `=`, `-`, `0`. The zoom is the React Flow viewport; happy-dom has no layout, so the tests observe the buttons, the displayed value and the wiring, not a real viewport change. |
| AC-10 | Partly met: handles and brick drop stay React Flow's own, which maps pointers through the viewport. A zoomed canvas is moved by dragging its background, as before; the maintainer decided on 2026-12-22 that the spec follows this implementation (AC-10 was rewritten, and so was the plan). The keyboard path of every canvas action is unchanged. Checked at 50% and 200% in a real browser (section 7). |
| AC-11 | Done: the hint names the panel beside the canvas, the handles and **Layout**. It says "beside the canvas" where the spec says "below", because the settings panel sits beside the canvas on a wide screen. |
| AC-12, AC-13 | Done and tested: icon, id, kind badge, one-line goal or role (complete in `title`), command pill, a thicker accent outline for the selected step. |
| AC-14 | Done and tested: the steps added by the pending proposal are drawn dashed with **New**, listed in the step list, not selectable and not connectable; an id the draft already has is not drawn as new; a discard removes them. Apply makes them ordinary because the applied draft then contains them. |
| AC-15 | Contrast calculated (section 5); every control has a text label and a focus ring. The three themes use only theme variables. Dark and light were captured and read in a browser (section 7). |
| AC-16 | Done: every new sentence is in `messages.ts`. |

Also done at the maintainer's request: the editor's back link reads **← Workflows** or **← Runs** according to the screen
the person came from (`App` remembers the previous route), and the failure label reads "If <step> fails: retry <target>
(up to N times)".

## 7. What was verified in a real browser, and what was not

Checked on 2026-12-22 in headless Chrome 159 (Windows, driven over the DevTools protocol with real mouse and key events),
serving the built web view with `indaba ui` on a scratch project that held a 14-step workflow with retry routes:

- **Layout.** Horizontal wraps the 14 steps into three rows of whole ranks (6, 6 and 2); Vertical gives one column with
  the handles at the top and bottom; the choice is stored under `indaba.graph-view` and operated by Enter on a focused button.
- **Routes.** The routes between rows run through the gaps and the left margin. **A defect was found and fixed:** a route of
  waiting and a failure route shared one lane and one margin, so the failure route hid the other. They now run on lanes of
  their own (`WAITS_LANE`, `FAILURE_LANE`, `FAILURE_MARGIN`).
- **Zoom 50% and 200%.** A real drag from a step's output handle to another step's input handle made the dependency at 50%
  and again at 200% (after disconnecting it in the panel); a brick dropped on the canvas at 200% added a step (real drag
  events); dragging the background moves the zoomed canvas.
- **Toolbar.** Zoom out and in with the value, **Fit**, **Grid** (class and stored value change, Space on the focused
  button), **Auto-layout**, and the keys `+`, `-` and `0` with focus on a toolbar button.
- **Themes.** Dark and light (the system setting, emulated) were captured and read; the System choice is the default.

Not verified:

- **The New mark in a real browser.** The scratch server had no assistant profile, so no proposal was made; the mark is
  covered by the tests only.
- **Dragging between the two failure handles.** The failure-out and failure-in handles of a card sit at the same point, so a
  press there starts from the top one. That is how the canvas behaved before this change; it was not changed or fixed here, and
  connecting failure routes by drag is therefore not claimed. The panel and the **Retry a step** brick set a failure route.
- Drag-and-drop was driven by real drag events, but only with the zoom set by the toolbar; a touch screen was not tried.
- A route to a step that is in an earlier row than its source, and a card selected by Tab and Enter, were not looked at.
- The mutation suite was not run.
- **Screenshots.** `docs/assets/web-view-editor-dark.png` and `web-view-editor-light.png` are real captures (no pointer) of
  the editor with the canvas expanded, for an invented nine-step workflow, at 1600 by 760 pixels and a device scale of 2, so
  the files are 3200 pixels wide (wider than the 1280 of the Run images, which keeps the small card text readable). They are
  shown in `docs/web-view.md`. The Run images show another screen and are not stale.
- **A finding for the maintainer.** With three columns, the canvas of a wrapped graph is narrow, so **Fit** gives a small zoom
  (31% to 51% in these captures) and the card text is small until **Expand the canvas** is used.
- **A "return to" label** is reachable only for a draft that has a problem, because `retry_step` without `max_retries` of at
  least 1 is invalid; the label then says only what the file says.

## 8. Findings of this review

1. `proposedStepIds` alone could not draw a step, so `withProposedSteps` and `markNew` were added (section 3).
2. The empty-canvas message must not show while a proposal would add the first steps of a new workflow; the check now
   counts the drawn nodes, not the steps of the draft.
3. The old failure label ("run implement again, up to 2") was replaced; its test was updated to the new sentence.

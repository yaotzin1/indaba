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
| AC-10 | Partly met: handles and brick drop stay React Flow's own, which maps pointers through the viewport. The page does not scroll inside the canvas; a zoomed canvas is moved by dragging it, as before (the plan's own fallback of using the library's viewport). The keyboard path of every canvas action is unchanged. **Not checked at 50% and 200% in a real browser** (T-06). |
| AC-11 | Done: the hint names the panel beside the canvas, the handles and **Layout**. It says "beside the canvas" where the spec says "below", because the settings panel sits beside the canvas on a wide screen. |
| AC-12, AC-13 | Done and tested: icon, id, kind badge, one-line goal or role (complete in `title`), command pill, a thicker accent outline for the selected step. |
| AC-14 | Done and tested: the steps added by the pending proposal are drawn dashed with **New**, listed in the step list, not selectable and not connectable; an id the draft already has is not drawn as new; a discard removes them. Apply makes them ordinary because the applied draft then contains them. |
| AC-15 | Contrast calculated (section 5); every control has a text label and a focus ring. The three themes use only theme variables. Not looked at in a browser. |
| AC-16 | Done: every new sentence is in `messages.ts`. |

Also done at the maintainer's request: the editor's back link reads **← Workflows** or **← Runs** according to the screen
the person came from (`App` remembers the previous route), and the failure label reads "If <step> fails: retry <target>
(up to N times)".

## 7. What was not verified

- **No real browser check was made.** T-06 asks for handles and drag and drop at 50% and 200%, T-08 for the three themes
  by eye, and AC-04 for the selected step staying in view. The tests run in happy-dom, which has no layout, so they prove
  the model, the controls and the wiring but not the pixels. This needs one pass by a person with `indaba ui`.
- The wrapped routes are straight segments with square corners; how they look next to the cards was reasoned from the
  geometry and tested for not crossing a card, not looked at.
- The mutation suite was not run.
- **Screenshots.** `docs/assets/web-view-run-dark.png` and `web-view-run-light.png` (embedded in `README.md` and
  `docs/web-view.md`) show the Run screen, which this change does not alter (the run graph keeps its cards and its
  direction), and the `work-graph-*.png` images show the work graph; no existing image shows the editor's Graph tab, so no
  image is stale and none was replaced. No new screenshot of the Graph tab was captured: no browser session was driven
  in this environment, and a drawn mock-up would not be a screenshot. A real capture of the Graph tab in the light and dark
  themes (for example `web-view-editor-dark.png` and `web-view-editor-light.png`) is left for the parent. The caption
  in `docs/web-view.md` that says "of an earlier version" belongs to the Run screen and was left alone.

## 8. Findings of this review

1. `proposedStepIds` alone could not draw a step, so `withProposedSteps` and `markNew` were added (section 3).
2. The empty-canvas message must not show while a proposal would add the first steps of a new workflow; the check now
   counts the drawn nodes, not the steps of the draft.
3. The old failure label ("run implement again, up to 2") was replaced; its test was updated to the new sentence.

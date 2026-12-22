# Plan: Graph view controls

## Modules touched

| File | Change |
| :--- | :--- |
| `packages/web/src/graph-model.ts` | `wrapRows`: after `dagre` has laid out an `LR` graph, group nodes by rank (their x), cut the ranks into rows no wider than `MAX_ROW_WIDTH`, shift each row down by the height of the rows above, and reroute the edges that cross rows (AC-05 to AC-07) |
| `packages/web/src/view-settings.ts` (new) | the two stored choices, read defensively, written in a `try` (AC-03, AC-09) |
| `packages/web/src/assistant-api.ts` | `proposedStepIds` (AC-14) |
| `packages/web/src/ui/GraphView.ts`, `WorkCanvas.ts` | the toolbar, zoom as the canvas library's own viewport, moved by dragging the background, the cards, the **New** mark |
| `packages/web/src/ui/WorkScreen.ts` | the **Layout** control next to the tabs, visible on the Graph tab only (AC-01) |
| `packages/web/src/messages.ts`, `styles.css` | sentences and styles (AC-16, AC-15) |
| `docs/web.md` (or the page that describes the Graph tab), `CHANGELOG.md` | what a person sees; the docs site builds |

## Seams

- The layout stays a pure function of the workflow, the direction and the width constant, so it is tested without a
  browser: the same input gives the same rows (AC-05).
- Zoom is view state of the canvas component and never enters the layout, so a zoom does not move a step.
- The assistant's pending proposal already reaches the screen; the canvas reads its added ids and draws them from the
  proposal's own step object, so nothing is added to the draft before **Apply**.

## Trade-offs

- **Wrapping by whole ranks** keeps parallel branches together, at the price of rows of unequal length. A fixed two-row
  layout was rejected (C-01).
- **Zoom by CSS transform** keeps the handles and the drag and drop working, because the canvas library already maps
  pointer positions through the transform; if it does not, the task T-06 says so and the zoom moves to the library's own
  viewport instead.
- **`MAX_ROW_WIDTH` at 1,600 px** is a design choice, not a measurement; it is a constant so it can change in one place.

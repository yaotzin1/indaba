# Specification: Graph view controls (direction, zoom, grid, auto-layout, step badges)

> **Status**: Draft
> **Stage entry**: 1
> **Semver impact**: minor (below 1.0): a visible change to the web view, no change to a published package's exports
> **Parent**: [`specs/web-app-editing-graph`](../web-app-editing-graph/spec.md). Where this file is silent, that spec rules.
> **Source**: a wireframe and brief from the maintainer of 2026-12-22 (the "Graph tab redesign").

---

## 1. The problem

The Graph tab of a workflow shows the steps as a left-to-right graph on a wide screen and a top-to-bottom graph on a
narrow one. The person cannot choose, so a workflow of fourteen steps becomes one very wide row that has to be scrolled,
and a person who prefers a vertical pipeline cannot have one on a large screen. The canvas has one control, **Expand
canvas**: there is no zoom, no way to fit the whole graph in view, no way to hide the dot grid, and no way to ask for the
automatic layout again after dragging the view around. A step that the assistant proposes appears only after **Apply**, so
a person cannot see which steps are about to be added while they decide.

## 2. User stories

- **US-01.** As a person editing a workflow, I switch the graph between **Horizontal** and **Vertical** from the bar that
  holds **Form**, **Graph** and **Source**, and the choice stays when I come back to the page.
- **US-02.** As that person, a long chain does not become a single row wider than my screen: the horizontal layout wraps
  it into rows, and a failure route still reads as a loop back.
- **US-03.** As that person, I zoom in and out, fit the whole graph in the canvas, hide the grid and ask for the automatic
  layout again, all from the canvas toolbar and all by keyboard.
- **US-04.** As that person, every step card says what kind of step it is (Agent, Shell, API, Control, Debate) and how much
  it does (its commands, or its role), so I recognise a step without opening it.
- **US-05.** As that person, a step that a pending assistant proposal would add is marked **New** until I apply or reject
  the proposal, so I see what will change on the canvas before I decide.

## 3. Acceptance criteria

**Direction**

- [ ] AC-01. The bar under the page title has, to the right of the **Form**, **Graph** and **Source** tabs and after a
  divider, a labelled control **Layout** with two choices, **Horizontal** and **Vertical**. It is a group of two buttons
  with `aria-pressed`, reachable by Tab and operated by Enter and Space. It shows only while the Graph tab is open.
- [ ] AC-02. With no choice made, the direction is what it is today: horizontal on a wide screen and vertical on a narrow
  one. After a choice, that choice holds on every screen width, in the editor and on the expanded canvas.
- [ ] AC-03. The choice is a view setting of the browser, stored under one key in the browser's local storage, like the
  theme. It is never written to the workflow file, to the server or to a trace. A stored value that is neither
  `horizontal` nor `vertical` is ignored and the default of AC-02 applies.
- [ ] AC-04. Choosing a direction lays the graph out again at once and keeps the selected step selected and in view. No
  step, edge or failure route is lost or added by the change.

**Layout**

- [ ] AC-05. The layout stays deterministic (parent C-03): the same workflow and direction always give the same
  positions. It still comes from `dagre`; the only addition is the wrapping of AC-06.
- [ ] AC-06. In the horizontal direction, a chain of steps whose ranks would make the graph wider than
  `MAX_ROW_WIDTH` (a constant in `graph-model.ts`, 1,600 px at zoom 100%) is cut into rows of whole ranks: a rank is never
  split, ranks keep their order, and each row starts under the first rank of the row above. A graph that fits stays in one
  row. The vertical direction never wraps.
- [ ] AC-07. A route that joins two steps in different rows is drawn as one edge that leaves the end of its row and
  enters the start of the next, without crossing a step card. A failure route (`retry_step`) is drawn dashed in the
  failure colour. A route with a retry count (`max_retries`) is labelled "retry <step> (up to N times)", for example "If
  verify_fixes fails: retry fix (up to 2 times)"; a route with no count is labelled "return to <step>", for example "If
  approval_gate fails: return to review". The label says nothing it cannot read from the file.

**Canvas toolbar**

- [ ] AC-08. The canvas toolbar has **Zoom**, with a button to zoom out, a button to zoom in and the current value in
  percent; **Fit**, which sets the zoom so the whole graph is in view (never above 100%); **Grid**, which shows or hides
  the dot grid; and **Auto-layout**, which sets the zoom to fit and scrolls to the start of the graph. Each is a button
  with a text name, so no control is an icon alone.
- [ ] AC-09. The zoom runs from 25% to 200% in steps of 25%. The keys `+`, `-` and `0` act on it when the canvas has focus.
  The zoom is not stored; the grid choice is stored like AC-03.
- [ ] AC-10. A zoomed canvas is moved by dragging its background, and the page itself does not scroll over it. The
  connecting handles and dragging a brick onto the canvas work at every zoom, and so does the keyboard path of every
  canvas action (parent AC-20), which goes through the step list and the step panel and does not depend on the zoom.
- [ ] AC-11. The hint under the canvas says that a step is selected to edit it below, that a handle is dragged to
  connect, and that the direction is chosen in the bar above.

**Step cards**

- [ ] AC-12. A step card shows its icon, its id, a badge with its type (**Agent**, **Shell**, **API**, **Control**,
  **Debate**), one subtitle line (the goal, else the role) and, for a step with commands, a pill with their number
  ("3 commands"). A subtitle longer than the card is cut with an ellipsis and complete in the card's `title`.
- [ ] AC-13. The selected step has a visible outline in the accent colour that is not colour alone (a thicker border). A
  step with a problem keeps its existing problem marker.
- [ ] AC-14. While the assistant panel holds a proposal that is not applied or rejected, each step that it adds
  (`addStep`) is drawn on the canvas, dashed and marked **New**, and appears in the step list for screen readers. **Apply**
  makes it an ordinary step; **Reject** and **Forget conversation** remove it. A step the person adds with a brick is never
  marked **New**.

**Accessibility and themes**

- [ ] AC-15. Every control has a visible label, a focus ring and a name for assistive technology. The page works in the
  light, dark and system themes, using the existing theme variables and no new hard-coded colour pair that fails a
  4.5:1 contrast ratio.
- [ ] AC-16. The new texts are in `messages.ts` with the others; no sentence is written in a component.
- [ ] AC-17. The header of the editor has a back link: **← Workflows** or **← Runs**, by the screen the person came
  from, as the router's state records it. Opened by a direct address, or with no such state, it is **← Workflows**.

## 4. Non-goals

- A direction, zoom or grid in the workflow file. The file format does not change (clarified, C-03).
- Dragging a step card to a free position. The layout stays automatic.
- A fixed two-row "serpentine" layout. Wrapping is by width, so parallel branches keep working (C-01).
- A different graph on the run screen. Only the editor's canvas changes; the run graph keeps its automatic direction.
- A minimap, an undo history for layout and a saved view per workflow.
- New colours for the brand. The logo and the palette of the theme stay.

## 5. Behaviour on failure

| Situation | Expected behaviour |
| :--- | :--- |
| the browser refuses local storage | the choices hold for the page's life only; nothing is shown to the person as an error |
| a workflow with no steps | the toolbar is shown, **Fit** and **Auto-layout** do nothing, the empty message stays |
| the proposal names a step id that already exists | it is not drawn as **New**; the proposal's own check reports it as today |
| a workflow with a cycle or a missing `depends_on` target | drawn as today, with the problem marker; wrapping ignores the edge that has no target |

## 6. Security and data handling

The only new input is the stored value of AC-03 and AC-09, which is compared with fixed words and never used as markup or
a style value. No path, command or secret is involved. The proposal's step ids are drawn as text.

## 7. Where it lives

`packages/web` only: `graph-model.ts` (the wrapping, a pure function with tests), `ui/GraphView.ts` and `ui/WorkCanvas.ts`
(the toolbar and the cards), a small `view-settings.ts` for the stored choices, `messages.ts`, `styles.css`. No change to
`@indaba/core`, the server or the CLI. `packages/web` is private, so no published export changes.

## 8. Clarifications

- **C-01.** Horizontal wraps by width; a fixed two-row layout was rejected because it breaks for parallel steps (answered
  2026-12-22).
- **C-02.** **New** means "added by the assistant's pending proposal", not "differs from the saved file" (answered
  2026-12-22).
- **C-03.** Direction and grid are remembered per browser and never written to the file (answered 2026-12-22).
- **C-04.** The wireframe shows two plus buttons in the zoom control; the spec has one zoom out and one zoom in.
- **C-06.** Horizontal wraps by width, confirmed again on 2026-12-22: a fixed two-row layout breaks for very short and very
  long workflows.
- **C-05.** The wireframe's "Stages" strip above the canvas is the existing step list (`nav.step-list`) and stays.

## Artifacts not written

- `events.md`: the feature emits no event and adds no span.
- `data-model.md`: no value object or schema changes; the stored choices are two strings.
- `research.md`: the one choice (wrapping against a fixed layout) is recorded in C-01.

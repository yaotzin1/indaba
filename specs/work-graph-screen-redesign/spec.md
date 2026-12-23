# Specification: Work graph screen redesign (compact header, readable labels, outer arcs, colour modes, two-tab pane)

> **Status**: Implemented (see review.md)
> **Stage entry**: 1
> **Semver impact**: minor (below 1.0): visible changes to the web view; additive fields of the web contract only if C-02 is accepted
> **Parent**: [`specs/work-graph-web`](../work-graph-web/spec.md) and [`specs/work-graph-feature-rules`](../work-graph-feature-rules/spec.md). Where this
> file is silent, those rule. It changes the **top-level Graph screen** (the radial picture of the project), not the Graph
> tab of the workflow editor ([`graph-view-controls`](../graph-view-controls/spec.md)): the two share a name and nothing else.
> **Source**: a brief and a screenshot of the maintainer, 2026-12-22.

---

## 1. The problem

The radial picture already exists, with a side pane, a period, rules, zoom and a list view. Three things make it hard to
read. The labels on the left and the bottom half run upside down. The outer ring is hundreds of small file dots with
"+116" and "+38" labels, which is noise before anything is selected. A person cannot colour the picture by anything but
the package, and the technical groups (unsorted, shared files, other features) look like features. The header takes
three lines before the picture starts, and the side pane puts the period, the rules and the details in one long column
that is cut off on a small screen.

## 2. User stories

- **US-01.** As a person exploring the project, I read every label left to right, whatever its place on the circle.
- **US-02.** As that person, I see how many files each feature has as an arc on the outer ring, and see single files only
  when I zoom in or select a feature.
- **US-03.** As that person, I colour the picture by package, by how active a feature is, or by recorded against guessed.
- **US-04.** As that person, I tell a real feature from a technical group at a glance.
- **US-05.** As that person, selecting a feature highlights it, dims the rest a little, and shows what it changes
  together with.
- **US-06.** As that person, the header is one row, and the side pane has a **View** tab for what I see and a **Rules**
  tab for how features are made.

## 3. Acceptance criteria

**Header and chrome**

- [ ] AC-01. The title **Graph** and three pills (commits, files, packages, as counts of what the picture covers for the
  chosen period) share one row with the search box and **Show as list** / **Show as picture**. The explanatory text moves
  into the pane's help and the `title` of the pills. "Packages" is the number of distinct packages that features have.
- [ ] AC-02. The legend is one line at the bottom left: **Feature (recorded)**, **Feature (guessed)**, **Folded group**,
  **Changed together**, and a **?** button that opens a popover with the keyboard keys (arrows, Shift and arrows, `[` and
  `]`, `+` and `-`, `0`). The popover closes with Escape and returns focus to the button.
- [ ] AC-03. The zoom controls are one floating bar at the bottom right: the zoom value in percent, zoom in, zoom out, turn
  left, turn right and **Show the whole graph**, each a button with a name and a tooltip.

**Labels and ring**

- [ ] AC-04. A label is never upside down: for a node on the half of the circle where the text would turn over, the
  label is rotated by an extra 180° and anchored at its other end, so it reads left to right. The labels do not
  overlap the node. The rule is a pure function of the node's angle with tests at 0°, 90°, 180°, 270° and the turn.
- [ ] AC-05. With no feature selected and the zoom under `FILE_ZOOM` (a design value, 1.6), the outer ring is one arc
  per feature, whose angular length is proportional to the feature's number of files (a minimum length that stays
  visible, a gap between arcs). Single file nodes are not drawn. At or over `FILE_ZOOM`, or when a feature is selected,
  that feature's files are drawn as before. The list view is unchanged and always has every file.
- [ ] AC-06. The "+N" count labels of the old ring are replaced by the arc's `title` and by the list; no count of a
  folded group is lost (parent AC-06): it is in the group node's label and in the list.

**Colour**

- [ ] AC-07. **Color by** has three modes: **Package** (as today), **Activity / Hotspots** and **Recorded vs Guessed**.
  The choice is a view setting stored in the browser. Nodes and arcs use it. The legend changes with the mode, and no
  meaning is carried by colour alone: a guessed feature keeps its dashed outline (parent AC-03).
- [ ] AC-08. **Activity** colours a feature from a sequential scale by its commits in the chosen period relative to the
  most active feature, in five steps; a feature with none in the period gets the lowest step. The legend shows the
  scale with its two ends named ("fewer commits", "more commits").
- [ ] AC-09. **Recorded vs Guessed** uses two distinct colours and the dash.

**Technical groups and selection**

- [ ] AC-10. **Unsorted**, **Shared files** and **Other features** are drawn with a muted fill and a dashed border and have
  their count in the label; they are not coloured by any mode, and they are not drawn as features in the legend.
- [ ] AC-11. Selecting a node highlights its wedge and the line to the project, dims the other nodes to 45% opacity (still
  readable, still selectable) and draws the **Changed together** links as curved dashed lines to its coupled features. With
  nothing selected, those lines show only for the node under the pointer, unless **Show all dashed lines** is on. With
  reduced motion nothing animates.

**Pane**

- [ ] AC-12. The pane has the tabs **View** and **Rules** (ARIA tabs, arrow keys). **View** holds **Time period** (7d, 30d, 90d, 1y,
  All, and a date range button that opens the existing from and to dates), **Color by**, **Group features by** and the
  **Show all dashed lines** checkbox. **Rules** holds what the pane's rules section holds today. Neither tab needs the
  pane to scroll at 1,080 px height; if it must, the tab scrolls inside itself and its header stays.
- [ ] AC-13. The pane header has **Hide panel** and the existing **Move to left / right**.
- [ ] AC-14. **Group features by** offers **Auto (recommended)**, which is today's grouping. **Specs** and **Releases**
  are offered only if C-02 is accepted; if not they are not shown.
- [ ] AC-15. Selecting a node opens the details below the pane's tabs as an **Inspect** section (or replaces the tab content
  under an **Inspect** tab, C-03) with the name, the kind (recorded, guessed, folded), commits, files, **Focus on this**,
  the list of changed files (scrollable, showing 50 and **Show more**) and **Often changed with**. **Close details** returns to the tab.

**Accessibility**

- [ ] AC-16. The picture keeps its list twin and keyboard path (parent AC-05, AC-07). Every control has a name and a focus
  ring. The themes work. New texts are in `messages.ts`.

## 4. Non-goals

- A different layout algorithm. Positions stay a pure function of the model (parent AC-02).
- Dragging nodes, editing the graph, a force-directed layout, replay and costs (parent non-goals).
- **Specs** and **Releases** grouping unless C-02 is accepted; commit-level views.
- Changes to how rules assign commits.

## 5. Behaviour on failure

| Situation | Expected behaviour |
| :--- | :--- |
| the folder is not a git repository, or the history is cut | as in the parent spec |
| a period with no changes | the existing empty state |
| a feature name that is very long | cut with an ellipsis at the label, whole in `title` and in the list |
| every feature has equal activity | all take the same step, the legend still shows the scale |
| the stored colour mode is not one of the three | ignored; **Package** |

## 6. Security and data handling

Names of features, files and packages come from the repository and are untrusted: they are drawn as text and in `title`,
never as HTML or a link (parent AC-08). The colour mode and the pane choices are stored as fixed words. Nothing leaves the
browser; the endpoint is unchanged unless C-02 adds fields.

## 7. Where it lives

`@indaba/core` `work-graph/layout.ts` (the label side and the arc lengths as pure functions); `packages/web`: `work-model.ts`,
`ui/WorkCanvas.ts`, `ui/WorkScreen.ts`, `ui/WorkPane.ts`, `ui/WorkRules.ts`, `ui/WorkDetails.ts`, `messages.ts`, `styles.css`.

## 8. Clarifications

- **C-01.** Packages in the header is the count of distinct packages of the features in view (derived, see C-02).
- **C-02. Settled by T-01 (the model was read).** **Activity** needs each feature's commits in the period, which the summary may
  already carry. **Specs** and **Releases** grouping need release tags and the `specs/` folder in the index, which may not
  be there. The first task reads the model; anything missing is cut from this spec rather than invented.
  Result: the summary already carries `commits` per feature for the chosen period, so **Activity** needs no new field.
  The grouping choices of the summary (`grouping.choices`) already include `specs` and `releases` whenever the project
  has them, so **Group features by** offers them from there and nothing is cut. Features have no `package` field, so the
  package of a feature is derived in the page from the paths of its files (`packages/<name>/...` is the package
  `<name>`, any other path is the package of its first folder, a file in the root is `(root)`), and the feature takes the
  package that holds most of its files. No public field is added and `api-surface.md` stays as it is.
- **C-03.** The inspector is a section below the tabs; an **Inspect** tab is the alternative if the section does not fit.
- **C-04.** `FILE_ZOOM` and the 45% dimming are design values, not measurements.

## Artifacts not written

- `events.md`: no event and no span.
- `data-model.md`: no value object changes unless C-02 adds fields, which `api-surface.md` then lists.
- `research.md`: the choices are clarifications.

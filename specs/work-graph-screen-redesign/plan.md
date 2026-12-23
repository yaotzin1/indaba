# Plan: Work graph screen redesign

| File | Change |
| :--- | :--- |
| `packages/core/src/work-graph/layout.ts` | `labelPlacement`, `fileArcs`, pure and tested in the core test folder |
| `packages/web/src/work-model.ts` | counts for the header pills, `activitySteps`, the dim and highlight sets |
| `packages/web/src/ui/WorkCanvas.ts` | arcs, labels, colour modes, selection highlight, the technical-group style, floating bar |
| `packages/web/src/ui/WorkScreen.ts`, `WorkPane.ts`, `WorkRules.ts`, `WorkDetails.ts` | one-row header, tabs, inspector |
| `packages/web/src/messages.ts`, `styles.css`, `docs/`, `CHANGELOG.md` | texts, styles, the page that describes the screen |

**Seams.** Where a label goes and how long an arc is are pure functions of angles and counts, so they are tested without a
browser. The canvas draws from them and holds no rule of its own.

**Trade-offs.** One arc per feature loses the single file dots before a selection, which is the point of the brief; the
list view keeps them. Rotating labels by 180° keeps the radial reading but is harder to hit-test, so the hit area stays the
node and not the label.

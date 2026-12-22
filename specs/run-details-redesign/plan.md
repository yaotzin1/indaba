# Plan: Run details redesign

| File | Change |
| :--- | :--- |
| `packages/web/src/ui/RunScreen.ts` | header with the actions, two columns, sticky right column |
| `packages/web/src/ui/RunGraph.ts` | collapse, height by rows, sub-labels, retry labels |
| `packages/web/src/ui/StepPanel.ts` | the step header, command table, attempt tabs, failure policy line |
| `packages/web/src/ui/OutputViewer.ts` (new) | the bounded box with search, wrap, copy and expand |
| `packages/web/src/ui/CostTable.ts` | the card, the **(i)** explanation and the share bars |
| `packages/web/src/run-model.ts` (or the file that holds the run helpers) | the pure helpers of the contract |
| `packages/web/src/messages.ts`, `styles.css`, `docs/`, `CHANGELOG.md` | texts, styles, the page that describes the screen |

**Seams.** Everything that decides something (which attempt is shown, what a command row says, the cost shares, the policy
sentence, which lines are cut) is a pure function with a test. The viewer is the only component with state of its own (the
query, the wrap, the expanded dialog).

**Trade-offs.** Search runs in the page over at most 5,000 lines, so it needs no index; a larger output is cut and says so.
Attempts in tabs trade seeing everything at once for a page that fits the screen, which is the point of the brief.

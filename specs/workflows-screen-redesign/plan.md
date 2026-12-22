# Plan: Workflows screen redesign

| File | Change |
| :--- | :--- |
| `packages/web/src/registry-model.ts` | `path` on the row; `filterRows`, `bulkPlan`, the distinct projects and tags, all pure |
| `packages/web/src/ui/WorkflowsScreen.ts` | filter bar, per-row actions and **More** menu, bulk bar, scan callout; remove the per-selection toolbar |
| `packages/web/src/ui/WorkflowDialogs.ts` | the metadata dialog reused for one row and for many |
| `packages/web/src/messages.ts`, `styles.css` | sentences and styles |
| `packages/engine/src/registry/files.ts` | `.stryker` in the skipped set, if C-02 is accepted |
| `docs/` page of the Workflows screen, `CHANGELOG.md` | what a person sees |

**Seams.** The filters and the bulk plan are pure functions, so each acceptance criterion has a test without a browser. The
row **Run** calls the function the screen already uses for a selected row. A bulk edit is one annotation request per row,
sent one after another, so a failure is reported per row and the registry file is written by its own queue as today.

**Trade-offs.** Per-row actions replace the selection toolbar, which removes a step but touches every test of that
toolbar. A bulk edit as many small requests is slower than one new endpoint but adds no HTTP surface.

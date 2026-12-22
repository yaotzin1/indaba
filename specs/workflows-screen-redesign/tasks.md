# Tasks: Workflows screen redesign

- [x] T-01. `path` on `WorkflowRow`; `filterRows` with tests for each pill, project, tags (all must match) and the text (AC-01, AC-05 to AC-07).
- [x] T-02. `bulkPlan` and the per-row result message, with tests including 51 rows and a partial failure (AC-12 to AC-14).
- [x] T-03. Decide C-02 and C-04 with the maintainer; if accepted, `.stryker` in `files.ts` with a test. (C-02 accepted and done; C-04: no count without a new contract field, so the message stays in the tooltip.)
- [x] T-04. The filter bar and the distinct project and tag lists (AC-05 to AC-07).
- [x] T-05. Row: path line, tag pills, state badge, **Run**, **Edit**, **More** menu (AC-01 to AC-04, AC-08 to AC-11).
- [x] T-06. Bulk bar (AC-12 to AC-14) and the scan callout (AC-15, AC-16).
- [x] T-07. Keyboard path, themes, a check in a real browser with 204 rows (AC-17). (Done 2026-12-22 in headless Chrome over a scratch project of 214 files; what was and was not checked is in `review.md`.)
- [x] T-08. Docs page, CHANGELOG, `node scripts/build-site.mjs --check`, `pnpm qa`, the node gates.

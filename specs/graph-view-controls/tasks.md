# Tasks: Graph view controls

Domain first, screen second, documents last.

- [x] T-01. `view-settings.ts` with tests: a missing, invalid or refused storage reads as the default (AC-02, AC-03).
- [x] T-02. `wrapRows` with tests: fits in one row; wraps at the width; a rank is never split; deterministic; vertical never
  wraps; a cross-row edge leaves and enters at the row ends (AC-05 to AC-07).
- [x] T-03. The failure label sentence, with `max_retries`, in `messages.ts` and the model, with tests (AC-07), both wordings.
- [x] T-04. `proposedStepIds` with tests, including an id that already exists (AC-14).
- [x] T-05. The **Layout** control beside the tabs and the choice reaching `buildWorkflowGraph` (AC-01, AC-02, AC-04).
- [x] T-06. The canvas toolbar: zoom, fit, grid, auto-layout, keys, scroll frame; check in a real browser that handles and
  drag and drop work at 50% and 200% (AC-08 to AC-11). *Real-browser check done at 50% and 200% for connecting and brick drops; see `review.md`, section 7.*
- [x] T-07. The step cards: type badge, subtitle, command pill, selected outline, **New** mark (AC-12 to AC-14).
- [x] T-08. Light, dark and system themes and the contrast of the new colours; keyboard path of every control (AC-15). *Contrast calculated; dark and light captured in a browser; the New mark was not seen in a browser.*
- [x] T-08b. The back link of the editor header and its default (AC-17).
- [x] T-09. Docs page, CHANGELOG, `node scripts/build-site.mjs --check`, `pnpm qa`, the node gates.

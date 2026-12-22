# Review: Workflows screen redesign

> Stage 8, on `feat/workflows-screen-redesign`, 2026-12-22. Spec `spec.md`, contract `api-surface.md`.

## Stages run

6 Implement (T-01 to T-08), 7 Verify (below), 8 Review and ship (this file). Stages 1 to 5 were done when the specification
was written (`spec.md`, `api-surface.md`, `plan.md`, `tasks.md`). The maintainer accepted C-02 and C-04 on 2026-12-22. The
implementation was written by a delegated agent, and the review below is that agent's own self-review.

## 1. Boundary and layering

`@indaba/core` is untouched: C-04 needed no count, so no contract field was added. The engine change is one name in a set
(`.stryker` in `SKIPPED`). Everything else is in the private `@indaba/web`: the pure rules (`filterRows`, `bulkPlan`,
`keepVisible`, `projectsOf`, `tagsOf`, `withAddedTags`, `bulkSentence`) are in `registry-model.ts`, and the screen only
draws. The layers tests are unchanged and pass.

## 2. Determinism and failure isolation

Filters and bulk plans are pure and ordered by the list's order, and the projects and tags are sorted alphabetically. A
bulk edit sends one annotation per row, one after another, so the registry's own write queue is used as before. A failed
row is reported and kept checked; the others stay changed. An `ApiFailure` that retrying cannot fix is passed to the page
and stops the loop. Nothing reads a clock or the environment.

## 3. Public surface and semver

Minor below 1.0, as in `api-surface.md`. **Differences from the contract, all inside the private package**
(`api-surface.md` was edited once, only to list `.stryker-tmp` beside `.stryker` in the skipped-folders rows, at the maintainer's request):

- Besides `StateFilter`, `filterRows`, `MAX_BULK`, `bulkPlan` and `WorkflowRow.path`, `registry-model.ts` also exports `RowQuery`,
  `projectsOf`, `tagsOf`, `keepVisible`, `withAddedTags` and `bulkSentence`, and the page's `Route` for a workflow gained an
  optional `view` (`?view=graph` or `?view=source`) with the optional prop `initialView` of `SourceScreen`. **Edit** needed a
  way to open the Graph tab, and the contract named none. Nothing of this is published.
- The **More** menu has a fifth item, **Remove from the list**, which AC-10 does not list. Without it the existing
  capability of `web-app-registry` (taking off a missing workflow) would be unreachable once the per-selection toolbar went.
  The maintainer may drop it.
- `rowsOf(list, true)` now always includes hidden rows, because the state pills decide what is shown. The **Show hidden**
  button was replaced by the **Hidden** pill, which still keeps the choice in the address (`?hidden=1`).
- C-02 is in the CHANGELOG as a minor change of what the registry finds.

## 4. Security

`entry.path` and tag and project values are drawn as text (no markup, no link). No path of the machine is added. A bulk edit
goes through the existing origin-checked `annotate` write, one row at a time, and the dialog checks the same limits
(`MAX_NAME_LENGTH`, `MAX_TAG_LENGTH`, `MAX_TAGS`) before sending. The menu is drawn in a portal on the page body and holds
only text and buttons. The security audit passes.

## 5. Observability and honest numbers

No span or event changed, and no number is invented. "Found N workflows so far" in the scan callout is the count of the
entries the server sent. C-04: the contract carries one message for an invalid file and no count, so the badge says
**invalid** and the message is in its tooltip; no "N problems" is shown.

## 6. Dependencies and packaging

No dependency was added. `react-dom` (already a dependency of `@indaba/web`) is used for `createPortal`.

## 7. Verification

`pnpm qa` and the node gates were run on Windows only (Node 22, pnpm 9); the delegating agent's report carries the output
tails.

New tests: `registry-model.test.ts` (every pill, project, tags, search, the lists, `bulkPlan` at 50 and 51, `keepVisible`,
`withAddedTags`, the sentences), `workflows.test.ts` (path line, tag pills, state badge, the filters, **Run** for each
disabled reason and through the run panel, **Edit** and **View source**, the menu with the keyboard, bulk project, tags and
hide, a partial failure, 50 and 51 checked rows across pages, the filter keeping and dropping checked rows, the scan
callout), `logic.test.ts` (`?view=`), `form.test.ts` (the tab opened first), and the engine's registry scan test (`.stryker`
skipped).

### Acceptance criteria

AC-01 to AC-16 are implemented and tested under happy-dom. AC-17 (text only in `messages.ts`, a name, a focus ring and a
keyboard path for every control) is implemented and tested for names and the keyboard; the focus ring is the page's global
`:focus-visible` style, and the themes use the page's tokens.

### A real browser

Done 2026-12-22 on Windows in headless Chrome driven over its remote-debugging port (no mouse pointer is drawn), against the
built `indaba ui` over a scratch project of 214 invented workflow files (eight names repeated in eight folders, 150 more
files, some invalid), with the per-user configuration folder redirected to a scratch one.

**Checked, and what it found:**

- **The two-line row, 1280 px, both themes.** The path line reads well. Real defects, now fixed: the table was wider than its
  panel, so **More** was cut off and wrapped (fixed with column widths, `white-space: nowrap` and a 280 px limit on the name
  cell, so a long path ends in an ellipsis and is complete in its title), and the search box and the project list were
  unstyled and nearly invisible in the dark theme (now styled with the page's tokens). Both are style-only, so they have no
  unit test; the screenshots are the evidence.
- **The scan limit warning.** With more than 200 files it shows the amber callout with the count and both buttons (real,
  not simulated).
- **The More menu**, dark and light: it opens under its button, inside the viewport, with the page's panel colours.
- **Bulk bar.** Checking rows shows "3 workflows checked" and the three actions; **Add tags** (6 rows), **Assign project** and
  **Hide selected** each answered "Changed N workflows." and persisted; the Hidden pill showed the two hidden rows; **Has
  errors** listed the invalid ones; the Tags list showed `platform` and `weekly`, and choosing one narrowed the list.
- **Keyboard**, with real key events: Tab order is search, the four pills, project, Tags, the sort headers, then each row's
  checkbox and buttons; **Enter** and **Space** open the More menu, the arrow keys move, **Enter** chooses (the metadata dialog
  opened with focus on its heading), **Escape** in the dialog returned focus to the row's More button, and **Escape** in the menu
  closed it and kept focus.
- **A phone width (390 px).** The grid stacks each row as a card (name and path, last result, state, actions), with no
  horizontal scroll of the page. The path is shortened to the same 280 px limit.
- **Screenshots** `docs/assets/web-view-workflows-light.png` and `-dark.png` (1280 x 900) are real captures of this scratch
  project, with invented names only.

**Not checked:** a missing file in the browser (the deleted file lay beyond the scan limit, so no row became missing; it is
tested under happy-dom), the Run button through to a real run, the Tags list at a phone width, 320 px, macOS, Linux, and a
screen-reader pass by a person.

### Screenshots and their references

The two new images are embedded in `docs/web-view.md` and `README.md` with alt text and a caption. The existing images
(`web-view-run-*.png`, `work-graph-*.png`) show other screens and were not touched. `node scripts/build-site.mjs --check`
passes and `node scripts/build-site.mjs` wrote 36 pages with both images in `_site/assets/`.

## Open

- The items listed under "Not checked" above.
- Whether the fifth menu item stays.
- The tag list is a native `details` element holding checkboxes, not a menu; the spec says only "dropdown".

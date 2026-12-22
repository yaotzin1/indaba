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
(`api-surface.md` was not edited):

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

**Not done, and not claimed.** The delegated agent had no way to drive a real browser with 204 rows. So these are unchecked:
the look of the two-line row (the row height is set to 60 px for this grid), the placement of the **More** menu (a fixed
position computed from the button) and of the **Tags** list in the light and dark themes, the narrow layout (the grid hides
columns below its widths, and the actions column stays), and a keyboard-and-screen-reader pass by a person. The maintainer
should look at the screen against the 204-row case before merging.

### Screenshots and their references

`grep` over `README.md`, `docs/`, `scripts/build-site.mjs` and `site/` finds only four screenshots: `docs/assets/web-view-run-*.png`
(the Run screen, embedded in `README.md` and `docs/web-view.md`) and `docs/assets/work-graph-*.png` (the work graph). **No
image shows the Workflows screen**, so none became stale and none was touched. **No new screenshot of the redesigned
screen was captured**, because a real-browser session was not possible here (see "A real browser"); nothing was drawn or
mocked up instead. The maintainer may add `docs/assets/web-view-workflows-{dark,light}.png` after looking at the screen, and
then embed them in `docs/web-view.md`. `node scripts/build-site.mjs --check` passes (34 pages, no broken reference).

## Open

- The real-browser check above.
- Whether the fifth menu item stays.
- The tag list is a native `details` element holding checkboxes, not a menu; the spec says only "dropdown".

# Specification: Workflows screen redesign (paths, filters, row actions, bulk edits)

> **Status**: Implemented (see review.md)
> **Stage entry**: 1
> **Semver impact**: minor (below 1.0): visible changes to the web view and one additive field of the web contract
> **Parent**: [`specs/web-app-registry`](../web-app-registry/spec.md). Where this file is silent, that spec rules.
> **Source**: a brief and a screenshot from the maintainer of 2026-12-22. An earlier reading of the brief mixed workflows
> with runs (templates, average cost, success rate, run history); this spec keeps only the workflow registry. The runs
> list has its own spec, [`runs-screen-redesign`](../runs-screen-redesign/spec.md).

---

## 1. The problem

On a project with many files the Workflows screen cannot be used. In the screenshot it lists 204 workflows, and
`api-only` appears 14 times in a row, then `board-handoff` as often, with the same project and the same state: nothing on
the row says which file is which. (The copies are the sandboxes that a mutation-test run leaves in `.stryker/tmp/`, which
the scan reads as workflows; see C-02.) A limit stopped the scan, and the screen says so in one plain line. An action
needs a selected row first ("Select a workflow to act on it"), so **Run** and **Edit** are two steps away from the list.
The only filter is free-text search over the visible columns, and tags and projects can be changed one workflow at a time.

## 2. User stories

- **US-01.** As a person with many workflow files, I see the relative path of each file under its name, so two workflows
  with one name are told apart at once.
- **US-02.** As that person, I filter by state (all, valid, has errors, hidden), by project and by tag, and the search
  also finds a path.
- **US-03.** As that person, I **Run** or **Edit** a workflow from its row, and reach **View source**, **Duplicate**,
  **Edit metadata** and **Hide** from a menu on the row.
- **US-04.** As that person, I select several rows and assign a project, add tags or hide them in one action.
- **US-05.** As that person, when the scan stopped at its limit I see it as a warning with what to do next, and I can
  scan again or import a smaller folder from the warning.

## 3. Acceptance criteria

**Rows**

- [ ] AC-01. Under the name, each row shows `entry.path` in a monospace, muted line (relative to its root, forward
  slashes, as the contract already gives it). When two rows have the same name, nothing else is needed to tell them apart.
- [ ] AC-02. Tags are shown as pills, at most three, then "+N" with the rest in the pill's `title`. The project is a
  text cell. The columns **Last result**, **Last cost** and **Last run** keep their meaning and their sentences, including
  "never run" and the dash for no value.
- [ ] AC-03. The **State** badge says **valid** or **invalid**, and for a file that is invalid it also says how many
  problems it has when the contract knows (C-04); a file that is gone keeps its **missing** badge.
- [ ] AC-04. A name is still a link that opens the workflow when the file is there, and plain text when it is not.

**Filters and search**

- [ ] AC-05. A group of pills **All**, **Valid**, **Has errors** and **Hidden** filters by state; **Has errors** is
  invalid and missing. Hidden workflows are not in **All**, as today. One pill is on at a time, with `aria-pressed`.
- [ ] AC-06. A **Project** dropdown and a **Tags** dropdown list only values that occur, in alphabetical order. A
  selection narrows the list; with several tags chosen, a workflow must have all of them.
- [ ] AC-07. The search matches the name, the path, the project and the tags, case-insensitively, and combines with
  AC-05 and AC-06 (all must hold). The count under the table ("1–25 of N") is the count after the filters.

**Row actions**

- [ ] AC-08. Each row has **Run** and **Edit** as buttons with a text name and a visible focus ring. **Run** starts the
  workflow through the existing run action of `specs/web-app-actions`, with its first-run confirmation, full-access
  confirmation and readiness items unchanged. It is disabled, with the reason in its `title` and in text a screen reader
  reads, for an invalid, missing or hidden workflow, and while the server cannot start runs.
- [ ] AC-09. **Edit** opens the workflow on the Graph tab (the screen of `web-app-editing-graph`). It is disabled for a
  missing file.
- [ ] AC-10. A **More** menu on the row (a button with a name, opening a list operated by Enter, Space, the arrow keys and
  Escape) has **View source**, **Duplicate**, **Edit metadata** and **Hide from list** (**Show in list** for a hidden one).
  Each does what the toolbar button of the same name does today, for that row, with no selection needed.
- [ ] AC-11. The sentence "Select a workflow to act on it." and the toolbar of per-selection buttons are removed once the
  row actions exist; the bulk bar of AC-12 stays for the checked rows.

**Bulk edits**

- [ ] AC-12. When one or more rows are checked, a bar above the table shows the number checked and **Assign project**,
  **Add tags** and **Hide selected**; with none checked the bar is not there. Each opens the existing metadata form (project
  and tags) or hides at once, and then applies to every checked row. At most `MAX_BULK` (50) rows at a time; with more
  checked the bar says so and offers nothing until some are unchecked.
- [ ] AC-13. A bulk edit changes only the registry's own file (the same annotation as a single edit), never a workflow
  file. If some rows fail, the others are kept, and a message names how many failed and why in plain words.
- [ ] AC-14. Checking a row never changes the filters, and a filter change keeps the checked rows that are still visible
  and drops the others from the selection.

**Scan banner**

- [ ] AC-15. When the scan hit a limit, a callout with a warning icon and an amber border says: "The scan stopped at its
  limit, so some files may be missing", with the number of workflows found, and holds **Scan again** and **Import a
  folder**. Without a limit the callout is not there. The callout is a `role="status"`.
- [ ] AC-16. Under the title the screen keeps "Looking in: <root names>".

**Pages**

- [ ] AC-17. Pagination (25 rows by default, the selector and the arrows) is as today. The new texts are in `messages.ts`;
  light, dark and system themes work; every control has a name, a focus ring and a keyboard path.

## 4. Non-goals

- Starter templates, a card view, average cost per workflow, a success rate and run history. They are run data or new
  features, not the registry (the earlier reading, withdrawn).
- Export, deletion of a file and a **Draft** state. A file on disk is valid or invalid; **Draft** is a state of an
  unsaved editor and does not exist in the registry.
- A configurable ignore list (**Configure ignore list**). The default list changes in C-02; a setting is a later feature.
- Sorting by average cost or by modification time.
- A change to the registry's index file, its scan or its limits, except C-02.

## 5. Behaviour on failure

| Situation | Expected behaviour |
| :--- | :--- |
| a bulk edit fails for some rows | the rest stay changed; the message names the count and the reason; the failed rows stay checked |
| **Run** is refused (confirmation, full access, readiness, server busy) | the same dialogs and messages as the run action today |
| the registry cannot be read | the existing error state of the screen |
| no workflow matches the filters | "No workflow matches." with a **Clear filters** button; the total is not hidden |
| a path is very long | the line is cut with an ellipsis and complete in `title` |

## 6. Security and data handling

`entry.path` is relative to its root and shown as text. No absolute path of the machine is added (the contract names the
root by id). Metadata edits go through the registry's existing, origin-checked write; the page sends nothing new. A tag
or project value is drawn as text and is bounded by the existing limits (`MAX_TAGS`, `MAX_TAG_LENGTH`, `MAX_NAME_LENGTH`).

## 7. Where it lives

`packages/web`: `registry-model.ts` (filters, the pills, bulk selection, pure and tested), `ui/WorkflowsScreen.ts`,
`ui/WorkflowDialogs.ts`, `messages.ts`, `styles.css`. `@indaba/engine` `registry/files.ts` for C-02 (one name in the skipped
set). `@indaba/core` only if C-04 needs a count in `RegistryStateView`.

## 8. Clarifications

- **C-01.** The brief's **Draft** state is dropped (see Non-goals): a draft is unsaved work and has no row.
- **C-02. Accepted by the maintainer, 2026-12-22.** The default scan skips `.stryker` and `.stryker-tmp` (the maintainer asked for the second name on 2026-12-22), next to `node_modules` and `.git`. This fixes
  the duplicates of the screenshot at the source and removes them from the count. Without it AC-01 only makes them
  distinguishable. A skipped folder is a change of what the registry finds, so it is a minor.
- **C-03.** The row actions replace the per-selection toolbar (AC-11); the checkbox stays for the bulk bar only.
- **C-04. Accepted by the maintainer, 2026-12-22.** An invalid state keeps its single message; "N problems" is shown only if the check can count them
  without a new field. If it cannot, the badge says **invalid** and the message stays in the tooltip, and no contract
  field is added.
- **C-05.** The bulk limit of 50 is a design choice, not a measurement.

## Artifacts not written

- `events.md`: no event and no span.
- `data-model.md`: no schema or value object changes (C-04 may add one count; if it does, it is in api-surface.md).
- `research.md`: the choices are recorded as clarifications.

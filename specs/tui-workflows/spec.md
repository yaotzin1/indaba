# Feature TUI-5: registry management in the terminal (`tui-workflows`)

> **Level**: feature of [`tui-epic`](../tui-epic/spec.md) (TUI-5). **Status**: Implemented on `feat/tui-workflows` (2026-12-10); one real-terminal check is left to the maintainer (see `review.md`) (clarified 2026-12-10: it was never blocked, see section 8).
> **Stage entry**: 1 · **Semver impact**: minor (provisional)
> **Depends on**: `tui-run-control` (it owns the read-only list and the picker); implemented `workflow-registry`, `web-app-registry`. All three are implemented: nothing blocks this feature.

---

## 1. The problem

Changing the registry (a workflow's details, hiding it, copying it, the places Indaba looks) is done by `indaba workflows` (a command
with subcommands) and by the web view. The terminal application has no screen for it. The read-only list and the picker are in
`tui-run-control` (stories 2.3), because starting a run needs them; this feature adds only the management.

## 2. Stories

- **TUI-5.1** As a person, I edit a workflow's name, project and tags (kept beside the file) and hide or show it; hidden ones are off the list by default.
- **TUI-5.2** As a person, I copy a workflow to another folder of the list, under a name I choose.
- **TUI-5.3** As a person, I add a folder to the places Indaba looks (the path is shown after resolving) and rescan, seeing what changed.
- **TUI-5.4** As a person, I remove a missing workflow from the list.

## 3. Acceptance criteria

- [ ] AC-01 Every action calls the same registry controls as the web view (injected, epic R-02; shape re-exported by `@indaba/engine`); a refusal shows its code's message.
- [ ] AC-02 Paths typed by the person are shown resolved, confined as the registry confines them, sanitised and length-limited.
- [ ] AC-03 Hidden workflows are off by default and the choice is a key, not a hidden state.
- [ ] AC-04 Nothing is written to a workflow file by this feature; only the registry's own metadata and, for a copy, the new file through the registry.
- [ ] AC-05 Each action logs one `info` record with ids and no free text.

## 4. Non-goals

- Editing the content of a workflow (`TUI-6`). Creating a workflow from a template or a wizard (a later epic). The list and picker (`TUI-2`).

## 5. Behaviour on failure

| Situation | Expected behaviour |
| :--- | :--- |
| a folder disappears | its workflows are marked missing, never dropped silently |
| the metadata cannot be written | the refusal is shown; the list is unchanged |

## 6. Parity

| Capability | Web view | TUI | `--plain` / CLI |
| :--- | :--- | :--- | :--- |
| Details, hide, copy, add folder, rescan, remove | yes (`web-app-registry`) | this feature | `indaba workflows` |

## 7. Where it lives

`@indaba/tui` (screens), `@indaba/engine` (re-exports), `indaba` (injects the registry control).

## Artifacts not written

- `research.md`: nothing external is relied on.
- `data-model.md`: the registry's data belongs to `workflow-registry`.
- `events.md`: the feature emits no event.

## 8. Clarifications (2026-12-10)

- **C-01 Where it opens.** From Home, key `w` ("workflows") when the caller supplied a registry control; absent without one, as `n` is absent without a run control. One screen, `Esc` returns to the runs.
- **C-02 Keys on the screen.** `j k` move, `h` shows or hides the hidden entries (off at the start, AC-03), `/` filters, `x` hides or shows the selected entry, `e` edits its name, project and tags, `c` copies it, `a` adds a folder, `s` looks at every folder again, `d` removes a missing or path-added entry, `r` reloads. Each action is one key then, where a value or a confirmation is needed, a short dialog.
- **C-03 Clearing a value.** In the edit dialog an emptied name or project is sent as `null` (the default shows again, `workflow-registry` AC-02); emptied tags are sent as an empty list. Only the members that changed are sent.
- **C-04 Limits.** The same starting values as the web view: a name or project of 1 to 120 characters, at most 20 tags of 1 to 40, a folder path of at most 1024, a copy name matching `^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$`. The screen checks them before it calls, and the control stays the authority.
- **C-05 Adding a folder takes two steps**, as in the web view: the typed path is resolved and shown back (folder, how many workflows it holds, "already covered"), and only a `y` adds it. The person never types a path that is then used unshown.
- **C-06 A refusal** is shown by its code in plain words (`not_found`, `outside_roots`, `exists`, `would_return`, `not_a_workflow`, `store_failed`, `not_a_folder`); an unknown code shows the control's message, sanitised and bounded. The list is reloaded after a refusal of `not_found`.
- **C-07 Redaction.** The command line wraps the control as it wraps the run control: every string it returns is cleared of the values of credentials in the environment, and a refusal is made again with its message cleared.
- **C-08 No page is shown for hidden state.** Hidden and missing entries are listed with a word (`hidden`, `missing`), never colour alone; a missing entry cannot be copied or edited, only removed.

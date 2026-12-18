# Specification: saying how features are identified (`work-graph-feature-rules`, `WG-5`)

> **Status**: Slice 1 built; slices 2 and 3 confirmed and being built (2026-12-18); slice 4 is a draft.
> **Stage entry**: 1
> **Semver impact**: major, because the default grouping changes (see `api-surface.md`).
> **Epic**: [`work-graph-epic`](../work-graph-epic/spec.md).

---

## 1. The problem

Projects organise code differently: by feature folders, by modules or packages, or as one monolith. The fixed rules of
`WG-1` read `specs/`, merges, tickets and commit scopes, so a project that does not use them gets a misleading graph.
A run on a library with scopes such as `release`, `docs` and `demo` listed them as features, and `release` came first.

## 2. User stories

- **US-01.** As a person who opens the graph for the first time, I see sensible features without setting anything up.
- **US-02.** As a person whose project is organised differently, I choose how to group it in a panel of the web view.
- **US-03.** As a person with a monolith, I name a feature in that panel and pick the folders that belong to it.
- **US-04.** As a person who returns later, I find my choice still applied.
- **US-05.** As a person who sees `unsorted`, I put its files or folders into a feature, and Indaba remembers it.

## 3. Acceptance criteria

### Slice 1: a smarter default

- [ ] AC-01 The default grouping is `Auto`. The first rule that applies wins: trailer, `specs/<name>/`, folder layout,
  merge, ticket, scope, then `unsorted`. A commit belongs to one feature; the layout rule applies when one module holds
  strictly more than half of the commit's paths that lie in modules. The tiers and thresholds are in `plan.md`.
- [ ] AC-11 The user documentation says how to work with git so that the graph is right: the `Indaba-Feature:`
  trailer, spec folders, branch names, commit scopes and one feature per commit.
- [ ] AC-02 The graph says which grouping `Auto` chose, and why.
- [ ] AC-03 A scope or merged branch that names a kind of change or a release (`release`, `docs`, `ci`, `deps`,
  `main`, `release/1.4.5`) is never a feature name.

### Slice 2: choosing the grouping

- [ ] AC-04 A panel offers `Auto`, specs, folders, packages and releases (by git tag), and the graph follows the choice.
- [ ] AC-05 Each choice has one plain sentence that says what it does, with an example from the project.
- [ ] AC-06 `indaba graph` takes the same choices as an option, so the terminal and the web view agree.

### Slice 3: rules of your own

- [ ] AC-07 In the panel a person names a feature and picks its folders, without writing a file or a pattern.
- [ ] AC-10 A person selects unsorted files, folders or commits and gives them a feature. A folder or file choice also
  applies to later commits; a commit choice applies to that commit only. Each choice can be undone.
- [ ] AC-08 Indaba saves the choice and the rules for the project and applies them the next time.
- [ ] AC-09 A removed or damaged saved setting falls back to `Auto`, and the screen says so.

### Slice 4: classification by an agent

- [ ] AC-12 A person asks an agent they choose to propose features for what is left unsorted. Nothing is sent without
  that request, and the screen says what will be sent.
- [ ] AC-13 The proposals are shown as made by an agent, and nothing changes until the person accepts them. Accepted
  ones are remembered like a choice made by hand.

### Slice 3b: a panel that explains itself (maintainer, 2026-12-18)

- [ ] AC-14 Grouping, own rules and the period are in one side pane beside the graph, open by default, that can be
  put on the left or the right and hidden. The choice of side is remembered.
- [ ] AC-15 The pane says in plain words how to use it: what to select, and what the button will do with it.
- [ ] AC-16 What is selected is always visible in one place with its count. Each item can be unselected there, and one
  button clears all. Nothing stays selected while hidden by a search or a closed section.
- [ ] AC-17 After a choice is applied, the graph shows its effect: a feature made by hand is always drawn, is
  highlighted, and a sentence says how many commits and files moved.
- [ ] AC-18 A person shows only the changes of a period: the last 7, 30 or 90 days, the last year, between two dates,
  or all. The graph, the list and the counts follow it, and the screen says which period is shown.

### Slice 3b: what a person found on the screen (2026-12-18)

- [ ] AC-19 The name box, a sentence saying what to do next and **Save rule** have a reserved place at the bottom of
  the pane from the start. It never overlaps a row, and ticking the first row moves nothing. Only the part of the pane
  above it scrolls.
- [ ] AC-20 A folder or file rule moves only the files that match it. A whole commit follows only when more than half
  of its files match, and never while each feature counts its own files. Every file is still counted once, and the
  sentence after saving reports the files that moved.
- [ ] AC-21 The prefixes `refs/heads/`, `refs/remotes/` and a remote name such as `origin/` are removed from a merged
  branch before it is compared with the excluded names, and the cleaned name is shown. `feature/x` stays whole.
- [ ] AC-22 Dashed lines are drawn for the node that is hovered, focused or selected. A visible control shows them all.
- [ ] AC-23 Every grouping choice, **Releases** included, is shown without an inner scroll.

## 4. Non-goals

- No reading of file contents and no import analysis.
- No database and no configuration file that a person has to write.

## 5. Behaviour on failure

The graph is always drawn. A setting that cannot be read is ignored with a notice, and one that cannot be written
leaves the choice applied until the view is closed.

## 6. Security and data handling

A feature name and a folder from the page are untrusted input. The server validates them against a strict, bounded
schema, confines folders to the project, and writes only its own settings file, behind the token of the local server.

## 7. Where it lives

`@indaba/core`: the grouping, as pure functions. `@indaba/engine`: saving and reading the settings. `@indaba/server` and
`@indaba/web`: the panel. `indaba`: the option.

## 8. Clarifications

| # | Question | Answer |
| :--- | :--- | :--- |
| C-01 | Does a person write a configuration file? | No (maintainer, 2026-12-18). |
| C-02 | How does a person state features? | In a panel of the web view; `Auto` is the default (maintainer, 2026-12-18). |
| C-03 | Where are the settings saved? | `.indaba/graph/settings.json`, local to one computer (maintainer, 2026-12-18). |
| C-04 | What does grouping by git tag mean? | One group per release, holding the commits since the tag before it (maintainer, 2026-12-18). |
| C-05 | A commit that touches several features | By default it belongs to one, by the majority of its files (maintainer, 2026-12-18). The panel can switch to counting it in each, with each feature's own files (slice 2), so the model records membership per file. |
| C-06 | A rule that matches a minority of a commit | Only the matching files move, so such a commit is counted in both features, each with its own files (AC-20). |

## Artifacts not written

- `data-model.md`: the shapes are in `api-surface.md`.
- `events.md`: the command runs no workflow and adds no span.
- `research.md`: no dependency is expected.

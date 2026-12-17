# Specification: the work graph (`work-graph-epic`)

> **Status**: Stage 1 done (2026-12-17). Stage 2: section 7 holds proposed answers that the maintainer has not confirmed.
> No code.
> **Stage entry**: 1
> **Semver impact**: minor (provisional; each feature confirms its own): a new CLI command, new exports and a new view.
> **Builds on**: [`git-workspace`](../git-workspace/spec.md), [`web-app`](../web-app/spec.md),
> [`observability`](../observability/spec.md), [`debate-arbiter`](../debate-arbiter/spec.md) (the decision ledger). All
> implemented.
> **Features**: `WG-1` [`work-graph-index`](../work-graph-index/spec.md), `WG-2` [`work-graph-web`](../work-graph-web/spec.md),
> `WG-3` [`work-graph-replay`](../work-graph-replay/spec.md), `WG-4` [`work-graph-runs`](../work-graph-runs/spec.md).

---

## 1. The problem

A person cannot see how the files of a project relate to the pieces of work that changed them. Git answers "which commits
touched this file" one file at a time, and Indaba's traces answer "what did this run do" one run at a time. Neither
answers these questions:

- Why does this file look like this, and which decision or debate led to it?
- What else usually changes when this file changes?
- Which features touch the same files and can therefore collide?
- How much did this feature cost, where the cost is known?

The maintainer asked for this as a strong feature: an animated radial picture with the project in the middle and
features as branches, which includes the work done before Indaba was used, and which is also a queryable record of
work.

## 2. User stories

- **US-01.** As a person with an existing git repository, I run one command and see its features and files as a graph,
  without writing a workflow file and without setting anything up.
- **US-02.** As a person about to change a file, I see the features that changed it and the files that often change
  with it.
- **US-03.** As a person looking at a feature, I see its commits, its files, when it happened and, where known, what it
  cost.
- **US-04.** As a person who uses Indaba, I see which work went through a run, with its agents, costs and decisions,
  and which work was done without Indaba.
- **US-05.** As a person exploring, I zoom, drag, search, filter, focus on one node and replay the project's growth.
- **US-06.** As a person who cannot use an animated picture, I get the same data as a list and as JSON.

## 3. Acceptance criteria (epic level)

- [ ] AC-01 One model. The graph is computed by pure functions in `@indaba/core`; the CLI and the web view draw the
  same model and do not compute links of their own.
- [ ] AC-02 Honest links. Every link says whether it is **recorded** (git history, a trace, the ledger) or **guessed**
  (a grouping rule), and a guessed one is drawn differently and listed with the rule that made it.
- [ ] AC-03 Honest numbers. An unknown cost or token count is shown as unknown, never as zero.
- [ ] AC-04 Read-only. Building the graph changes nothing in the repository except Indaba's own cache under `.indaba/`.
- [ ] AC-05 Local. The graph is built and served on the person's machine; nothing is sent anywhere and no model is
  called.
- [ ] AC-06 Rebuildable. The cache can be deleted at any time and is rebuilt from git, traces and the ledger to the
  same graph. Records of landed steps are Indaba's own files and are not rebuilt.

## 4. Non-goals

- No database server and no new runtime dependency.
- No analysis of source code (imports, symbols, call graphs). Links come from history and from Indaba's records.
- No ranking or measuring of people. Authors are not nodes, and e-mail addresses are never read into the model.
- No naming of features by a model in this epic.
- No graph across several repositories in this epic.
- No graph drawing in the terminal; the terminal gets text answers.

## 5. Order and the cut line

```mermaid
graph LR
    E(["WG-EPIC: work-graph-epic"])
    I["WG-1: work-graph-index"]
    W["WG-2: work-graph-web"]
    R["WG-3: work-graph-replay"]
    N["WG-4: work-graph-runs"]
    E --> I & W & R & N
    I --> W --> R
    I --> N
```

`WG-1` ships first and is already useful: it answers the file and feature questions as text and JSON. `WG-2` is the
picture and completes the first release a person would call the work graph. `WG-3` and `WG-4` follow in either order.

## 6. Parity

| What | CLI (`indaba graph`) | Web view |
| :--- | :--- | :--- |
| Features, files and their links | text and `--json` | graph and list |
| Related files and features of one file | `--file <path>` | click or search |
| One feature | `--feature <name>` | click or search |
| Replay over time | `--since`, `--until` | slider |
| Run layer (cost, agents, decisions) | in the same answers | in the same views |
| The dashboard (`run --tui`) | unchanged | not applicable |

## 7. Clarifications (proposed, not yet confirmed)

| # | Question | Proposed answer |
| :--- | :--- | :--- |
| C-01 | What is a feature? | A named group of commits. A name stated by a person or a run wins; otherwise the rules of `WG-1` guess it. |
| C-02 | What is in the middle? | The project (the repository). A view across projects is a non-goal here. |
| C-03 | Layout | Radial and deterministic: the same history gives the same picture. A force-directed mode may follow later. |
| C-04 | Command name | `indaba graph`. |
| C-05 | How much history | All of it, up to a bound that `WG-1` fixes from measurement; `--since` lowers it. |
| C-06 | Graph library | None: Indaba's own SVG and layout code, as for the telemetry charts. |

## Artifacts not written

- `data-model.md`: the shapes are in `work-graph-index/api-surface.md`.
- `events.md`: the epic adds no span or event; `work-graph-runs` states what it records.
- `research.md`: no dependency is added.
- `plan.md`: each feature has its own when it reaches stage 3.
- `tasks.md`: each feature has its own when it reaches stage 3.

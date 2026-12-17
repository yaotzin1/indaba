# Specification: the work graph in the web view (`work-graph-web`, `WG-2`)

> **Status**: Stage 1 done and reviewed by a two-agent debate (2026-12-17); clarifications proposed. No code.
> **Stage entry**: 1
> **Semver impact**: minor (a new screen, a new read-only endpoint).
> **Epic**: [`work-graph-epic`](../work-graph-epic/spec.md). Needs [`work-graph-index`](../work-graph-index/spec.md).

---

## 1. The problem

A text answer shows one file or feature at a time. A person wants to see the whole project and explore it.

## 2. User stories

- **US-01.** As a person, I run `indaba graph --open`, or click `Graph` in the web view, and see my project as a picture.
- **US-02.** As a person exploring, I hover to highlight neighbours, click to read a node's details, focus on one node,
  search and filter.
- **US-03.** As a keyboard or screen reader user, I get the same data as a list and can do everything without a mouse.

## 3. Acceptance criteria

- [ ] AC-01 The project is in the middle, features are on an inner ring and their files on an outer ring. The size of a
  feature shows its number of changed files, and the legend says so.
- [ ] AC-02 The layout is a pure function of the model: the same model gives the same positions.
- [ ] AC-03 A guessed feature is drawn differently from a recorded one, not by colour alone, and its details name the
  rule.
- [ ] AC-04 Nodes move smoothly when the view changes. With the system setting for reduced motion, nothing moves.
- [ ] AC-05 Zoom and drag work with a mouse, touch and keys. A focus view shows one node and its neighbours.
- [ ] AC-06 At most 400 nodes are drawn at once; the rest are folded into counted groups that open. No node is dropped
  without being counted.
- [ ] AC-07 A list view holds the same nodes and links, and a `Show as list` control switches to it.
- [ ] AC-08 Names from the repository are only React text; nothing from it becomes HTML or a link.
- [ ] AC-09 The endpoint is read-only and needs the server's token like every other. `@indaba/server` starts no process
  and writes no file, so the CLI passes it a graph provider through `ServerOptions`, and concurrent requests share one
  build. With several `--root` folders the request names one of the server's roots by its index, and no other folder
  can be read.
- [ ] AC-10 The types of the response are declared in the web contract of `@indaba/core`, and `CONTRACT_VERSION` rises.

## 4. Non-goals

- No force-directed layout, no editing of the graph, no graph library, no replay (`WG-3`), no costs (`WG-4`).

## 5. Behaviour on failure

| Situation | Expected behaviour |
| :--- | :--- |
| the folder is not a git repository | the screen says so and the rest of the web view works |
| building the model takes long | the screen says that it is reading history and can be left |
| `@indaba/server` is not installed | `indaba graph --open` exits 1 and says how to install it |

## 6. Security and data handling

Paths and subjects are untrusted. The server cleans text fields as it does for runs. No new listener or port is opened.

## 7. Where it lives

`@indaba/core`: the radial layout as a pure function and the contract types. `@indaba/server`: the endpoint over an
injected provider. `@indaba/web`: the screen.
`indaba`: the provider and the `--open` option.

## 8. Clarifications (proposed, not yet confirmed)

| # | Question | Proposed answer |
| :--- | :--- | :--- |
| C-01 | The bound of drawn nodes | 400, to be confirmed by measurement. |
| C-02 | Does the graph follow new commits while open? | It reloads when the head commit changes, checked when the window gets focus. |

## Artifacts not written

- `data-model.md`: the model is that of `work-graph-index`.
- `events.md`: no span is added.
- `research.md`: no dependency is added.
- `plan.md`: written at stage 3.
- `tasks.md`: written at stage 3.

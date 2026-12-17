# Specification: replay of the work graph (`work-graph-replay`, `WG-3`)

> **Status**: Stage 1 done (2026-12-17). No code.
> **Stage entry**: 1
> **Semver impact**: minor.
> **Epic**: [`work-graph-epic`](../work-graph-epic/spec.md). Needs [`work-graph-web`](../work-graph-web/spec.md).

---

## 1. The problem

The picture shows the project as it is now and not how it grew.

## 2. User stories

- **US-01.** As a person, I move a time slider, or press play, and watch features and files appear in the order of
  history.

## 3. Acceptance criteria

- [ ] AC-01 A replay step shows the commits up to a position in git's topological order, not by commit time, which need
  not rise. The slider shows the date of that commit.
- [ ] AC-02 The layout is computed once from the whole graph and the replay only reveals nodes of it, so that nothing
  jumps. A renamed file is one node throughout.
- [ ] AC-03 Play, pause and the slider work with keys. With reduced motion, play steps without movement.

## 4. Non-goals

- No export of a video and no replay in the terminal.

## 5. Behaviour on failure

| Situation | Expected behaviour |
| :--- | :--- |
| history is shallow or was cut at the bound | the slider starts there and says so |

## 6. Security and data handling

It reads the model that the view already holds, so it adds no input and no endpoint.

## 7. Where it lives

`@indaba/core`: which nodes are visible at a position. `@indaba/web`: the slider.

## Artifacts not written

- `data-model.md`: it adds no value object.
- `events.md`: it adds no span.
- `research.md`: it adds no dependency.
- `plan.md`: written at stage 3.
- `tasks.md`: written at stage 3.

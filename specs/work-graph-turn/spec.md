# Specification: turning the work graph (`work-graph-turn`)

> **Status**: Implemented on `feat/graph-rotate` (2026-12-19).
> **Semver impact**: minor (new keys and two buttons on the Graph screen).
> **Builds on**: [`work-graph-web`](../work-graph-web/spec.md).

## The problem

On a small screen only a part of the wheel is visible. A person has to zoom out, which makes names unreadable, or move
the picture, which loses the centre.

## Acceptance criteria

- [x] AC-01. `[` and `]`, the scroll wheel with Shift, and two buttons turn the picture around the project by 15 degrees. The scroll wheel without Shift still zooms.
- [x] AC-02. Names stay upright enough to read at every turn.
- [x] AC-03. A search turns the first found feature, or else the first found file, towards the middle of what is on screen, or to the right of the centre when the picture has not been moved. A click does not turn the wheel.
- [x] AC-04. `0`, **Show the whole graph**, focusing a node and a saved rule undo the turn.

## Non-goals

- Turning by dragging, and remembering the turn between visits.

## Artifacts not written

- `plan.md`: the change is one screen and was built in one step.
- `tasks.md`: the change is one screen and was built in one step.
- `research.md`: no dependency or external fact is involved.
- `data-model.md`: nothing is stored.
- `events.md`: no event or span attribute changes.

# API surface contract: Run details redesign

> **Immutable during stage 6.** An implementation that finds this wrong stops and returns to stage 3.

## Semver classification

**minor** (below 1.0).

Reasoning: the page of a run changes for the person who uses it. No published export, HTTP resource, CLI option, workflow
field, event or span attribute changes, unless task T-01 finds that the trace does not keep output per command (C-03). In
that case a field of the run view in `@indaba/core` is added as optional, which is still a minor, and this file is updated
at stage 3 before any code.

## Public symbols added

None in a published package. Inside `@indaba/web` (private), pure and tested: `attemptsOf`, `commandRows`, `costShares`,
`failurePolicySentence`, `visibleOutput`, and a `OutputViewer` component.

## Public symbols changed

None.

## Removed or deprecated

None.

## Workflow schema, CLI, events and attributes

| Surface | Name | Change |
| :--- | :--- | :--- |
| workflow file, CLI, HTTP, events, spans | all | none (C-03 may add one optional field) |
| browser storage | graph collapsed | one new key with a boolean |

## Defaults introduced or changed

| Option | Old default | New default |
| :--- | :--- | :--- |
| attempts shown | all, stacked | the latest or the failing one, in tabs |
| graph | expanded at a fixed height | expanded at the height of its rows |

# API surface contract: Run details redesign

> **Immutable during stage 6.** An implementation that finds this wrong stops and returns to stage 3.

## Semver classification

**minor** (below 1.0).

Reasoning: the page of a run changes for the person who uses it. No published export, HTTP resource, CLI option, workflow
field, event or span attribute changes. Task T-01 found that the trace keeps output per command but not the command text
(C-03), so one optional field of the run view in `@indaba/core` is added, which is still a minor; the maintainer approved
it at stage 3.

## Public symbols added

One optional field in the web contract of `@indaba/core`: `RunnerView.label?: string | undefined`, the call's recorded
label (`indaba.label`: a shell command's command line), redacted by the engine, cleaned and cut at 200 characters, and
untrusted, so a view draws it as text only. Absent in a trace that did not record it. `CONTRACT_VERSION` stays as it is,
the way `requestedModel` was added in #201. Inside `@indaba/web` (private), pure and tested: `attemptsOf`, `commandRows`, `costShares`,
`failurePolicySentence`, `visibleOutput`, and a `OutputViewer` component.

## Public symbols changed

None.

## Removed or deprecated

None.

## Workflow schema, CLI, events and attributes

| Surface | Name | Change |
| :--- | :--- | :--- |
| workflow file, CLI, HTTP, events, spans | all | none (C-03 adds one optional field to the run view; no span attribute changes, `indaba.label` already exists) |
| browser storage | graph collapsed | one new key with a boolean |

## Defaults introduced or changed

| Option | Old default | New default |
| :--- | :--- | :--- |
| attempts shown | all, stacked | the latest or the failing one, in tabs |
| graph | expanded at a fixed height | expanded at the height of its rows |

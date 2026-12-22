# API surface contract: Graph view controls

> **Immutable during stage 6.** An implementation that finds this wrong stops and returns to stage 3.

## Semver classification

**minor** (below 1.0).

Reasoning: a person who edits a workflow sees new controls and new step cards, which is a change to how the product
behaves. No published package gains, loses or changes an export: `packages/web` is private and its libraries ship inside
`@indaba/server`. The workflow file, the CLI, the HTTP resources, the events and the span attributes do not change.

## Public symbols added

None in a published package. Inside `@indaba/web` (private):

| Export (module) | Kind | Signature |
| :--- | :--- | :--- |
| `MAX_ROW_WIDTH` (`graph-model.ts`) | const | `1600` |
| `wrapRows` (`graph-model.ts`) | function | `(graph: RunGraph, maxWidth: number) => RunGraph`, pure; cuts a horizontal graph into rows of whole ranks |
| `GraphDirection` (`view-settings.ts`) | type | `'horizontal' \| 'vertical'` |
| `readViewSettings`, `writeViewSettings` (`view-settings.ts`) | functions | read and write `{ direction?: GraphDirection; grid: boolean }`; an invalid stored value reads as absent |
| `proposedStepIds` (`assistant-api.ts`) | function | `(edits: readonly WorkflowEdit[]) => ReadonlySet<string>`, the ids that `addStep` edits add |

## Public symbols changed

| Name | Before | After | Impact |
| :--- | :--- | :--- | :--- |
| `buildWorkflowGraph` (`graph-model.ts`) | direction chosen by the caller from the screen width | the caller passes the person's choice when there is one; the signature is unchanged | none |

## Removed or deprecated

None.

## Workflow schema, CLI, events and attributes

| Surface | Name | Change |
| :--- | :--- | :--- |
| workflow file | all fields | none |
| CLI | all commands and options | none |
| HTTP | all resources | none |
| events, span attributes | all | none |
| browser storage | one key for the view settings | new; holds two non-secret values |

## Defaults introduced or changed

| Option | Old default | New default |
| :--- | :--- | :--- |
| graph direction | by screen width | by screen width until the person chooses (unchanged) |
| grid | shown | shown (unchanged) |

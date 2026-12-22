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
| `withProposedSteps`, `markNew` (`graph-model.ts`) | functions | `(value, edits) => { value, added }` appends the steps of a pending proposal to a copy of the draft; `(graph, added) => RunGraph` marks them new |
| `StepKind`, `StepDraftMeta.kind / subtitle / commandCount / isNew`, `GraphEdge.bends` (`graph-model.ts`) | types | the card's badge, subtitle, command pill and New mark; the points of a route that crosses rows |
| `effectiveDirection`, `DEFAULT_VIEW_SETTINGS` (`view-settings.ts`) | function, const | the direction in force from a choice and the screen width; the default settings |
| `stepZoom`, `ZOOM_MIN`, `ZOOM_MAX`, `routePath`, `routeLabelAt`, `RunGraphView` (`ui/RunGraph.ts`) | functions, consts, type | zoom on the 25% grid; the path and label place of a wrapped route; the toolbar's grid state |
| `onPending` (`AssistantPanel`), `from` and `store` (`SourceScreen`) | optional props | the pending proposal's edits; where the person came from; the browser store |
| `proposedStepIds` (`assistant-api.ts`) | function | `(edits: readonly WorkflowEdit[]) => ReadonlySet<string>`, the ids that `addStep` edits add |

## Public symbols changed

| Name | Before | After | Impact |
| :--- | :--- | :--- | :--- |
| `buildWorkflowGraph` (`graph-model.ts`) | `(value, problems, direction = 'LR')` | gains an optional fourth parameter `apiRunners: ReadonlySet<string> = new Set()`, the names of the runners that make a step an **API** step; the caller passes the person's choice of direction | none: existing calls are unchanged |

> The maintainer asked on 2026-12-22 for this contract to match the code. The rows above and below were added after the
> implementation, not before it.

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

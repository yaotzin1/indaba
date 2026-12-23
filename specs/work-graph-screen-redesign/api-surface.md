# API surface contract: Work graph screen redesign

> **Immutable during stage 6.** An implementation that finds this wrong stops and returns to stage 3.

## Semver classification

**minor** (below 1.0).

Reasoning: the screen changes for the person who uses it. `@indaba/core` gains pure layout helpers. The HTTP resource of
the graph, the CLI, the workflow file, the events and the span attributes do not change, unless task T-01 shows that
activity, specs or releases are not in the model (C-02); then optional fields are added to the graph summary and this file
is updated at stage 3, before any code.

## Public symbols added

| Export (package, module) | Kind | Signature |
| :--- | :--- | :--- |
| `@indaba/core` `work-graph/layout.ts` `labelPlacement` | function | `(angleRadians: number) => { rotateDegrees: number; anchor: 'start' \| 'end' }` |
| `@indaba/core` `work-graph/layout.ts` `fileArcs` | function | `(features: readonly { id: string; files: number }[], gapRadians: number, minRadians: number) => readonly { id: string; start: number; end: number }[]` |
| `@indaba/web` `work-model.ts` `activitySteps` | function | `(counts: ReadonlyMap<string, number>) => ReadonlyMap<string, 0 \| 1 \| 2 \| 3 \| 4>` |
| `@indaba/web` `work-view-settings.ts` colour mode | type and functions | `'package' \| 'activity' \| 'recorded'`, read and written like the editor's view settings |

## Public symbols changed

None.

## Removed or deprecated

None. The "+N" ring labels disappear from the picture; the list keeps every file.

## Workflow schema, CLI, events and attributes

| Surface | Name | Change |
| :--- | :--- | :--- |
| workflow file, CLI, events, spans | all | none |
| HTTP | the graph resource | none, unless C-02 |
| browser storage | colour mode, show all dashed lines | one key each, fixed words and a boolean |

## Defaults introduced or changed

| Option | Old default | New default |
| :--- | :--- | :--- |
| outer ring | one dot per file | one arc per feature; files at zoom 1.6 or on selection |
| colour | package | package (unchanged) |

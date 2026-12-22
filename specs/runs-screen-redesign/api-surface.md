# API surface contract: Runs screen redesign

> **Immutable during stage 6.** An implementation that finds this wrong stops and returns to stage 3.

## Semver classification

**minor** (below 1.0).

Reasoning: `RunSummary` of the web contract in `@indaba/core` gains three optional fields, which is an additive change to
a published type. The HTTP resource that lists runs returns them; no resource is added and none is removed. The workflow
file, the CLI, the events and the span attributes do not change.

## Public symbols added

| Export (package, module) | Kind | Signature |
| :--- | :--- | :--- |
| `@indaba/core` web-contract `RunSummary.endedAt` | field | `readonly endedAt?: string \| undefined`, the end time of a finished run; absent for a running run and for a trace with no end |
| `@indaba/core` web-contract `RunSummary.stoppedAt` | field | `readonly stoppedAt?: string \| undefined`, the id of the step that was running, failed or escalated; absent when the trace does not say |
| `@indaba/core` web-contract `RunSummary.goal` | field | `readonly goal?: string \| undefined`, at most 80 characters of the goal recorded by the run |
| `@indaba/web` `runs-model.ts` `summaryOf` | function | `(runs: readonly RunSummary[], now: Date) => { active: number; needsAttention: number; successRate: number \| undefined; costUsd: number \| undefined; costIsLowerBound: boolean }` |
| `@indaba/web` `runs-model.ts` `filterRuns`, `durationMs` | functions | pure, tested; `durationMs(run, now) => number \| undefined` |

## Public symbols changed

None. The three fields are optional, so a consumer that builds a `RunSummary` still compiles.

## Removed or deprecated

None.

## Workflow schema, CLI, events and attributes

| Surface | Name | Change |
| :--- | :--- | :--- |
| HTTP | the runs list resource | its items carry the three new optional fields |
| workflow file, CLI, events, spans | all | none |

## Defaults introduced or changed

| Option | Old default | New default |
| :--- | :--- | :--- |
| the runs list sort | started, newest first | started, newest first (unchanged) |
| the state pill | none | **All** |

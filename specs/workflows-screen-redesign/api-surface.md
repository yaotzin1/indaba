# API surface contract: Workflows screen redesign

> **Immutable during stage 6.** An implementation that finds this wrong stops and returns to stage 3.

## Semver classification

**minor** (below 1.0).

Reasoning: a person sees new filters, row actions and bulk edits, and (if C-02 is accepted) the registry finds fewer files
because `.stryker` and `.stryker-tmp` are skipped. The HTTP resources, the CLI, the workflow file, the events and the span attributes do not
change. `packages/web` is private. Nothing is added to a published export unless C-04 needs a count.

## Public symbols added

| Export (package, module) | Kind | Signature |
| :--- | :--- | :--- |
| `@indaba/web` `registry-model.ts` `StateFilter` | type | `'all' \| 'valid' \| 'errors' \| 'hidden'` |
| `@indaba/web` `registry-model.ts` `filterRows` | function | `(rows: readonly WorkflowRow[], query: { state: StateFilter; project?: string; tags: readonly string[]; text: string }) => readonly WorkflowRow[]` |
| `@indaba/web` `registry-model.ts` `MAX_BULK` | const | `50` |
| `@indaba/web` `registry-model.ts` `bulkPlan` | function | `(rows: readonly WorkflowRow[], checked: ReadonlySet<string>) => { ids: readonly string[]; tooMany: boolean }` |

## Public symbols changed

| Name | Before | After | Impact |
| :--- | :--- | :--- | :--- |
| `WorkflowRow` (`@indaba/web`) | no path | `readonly path: string` | none outside the private package |
| `@indaba/engine` registry scan `SKIPPED` | `node_modules`, `.git` | adds `.stryker` and `.stryker-tmp` (C-02, accepted) | a project that keeps workflows under `.stryker` no longer lists them |

## Removed or deprecated

None.

## Workflow schema, CLI, events and attributes

| Surface | Name | Change |
| :--- | :--- | :--- |
| workflow file, CLI, HTTP, events, spans | all | none |

## Defaults introduced or changed

| Option | Old default | New default |
| :--- | :--- | :--- |
| folders the registry scan skips | `node_modules`, `.git` (and `.indaba` content) | also `.stryker` and `.stryker-tmp` (C-02, accepted) |
| the state filter | none | **All** (hidden excluded, as before) |

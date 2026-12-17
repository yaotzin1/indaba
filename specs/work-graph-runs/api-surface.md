# API surface contract: work-graph-runs

> Draft until stage 3.

## Semver classification

**minor**: new, optional additions.

## Public symbols added

`@indaba/core`:

```ts
export interface LandedRecord {
  readonly runId: string;
  readonly stepId: string;          // one step, counted once in any sum
  readonly feature?: string;
  readonly certain: boolean;
  readonly files: readonly { readonly path: string; readonly blob: string | null }[];
}
```

## Workflow schema, CLI, events and attributes

| Surface | Name | Change |
| :--- | :--- | :--- |
| CLI | `indaba run --feature <name>`, `indaba quick --feature <name>` | new option |
| File | `.indaba/graph/landed.jsonl` | new |
| Ledger entry | optional `runId` | new |
| Span attribute | the memo key on a reused ruling, named at stage 3 | new |

## Defaults introduced or changed

None.

# Boundary Contract (`api-surface.md`): cost-source

> **Immutable during implementation.**

## Semver Classification

**major** by the repository's rule, released as a minor below 1.0: `indaba.cost.usd` now holds the reported cost where
it used to hold the table price, and the text `costText` returns changes.

## Exported Types, Endpoints, or Events

| Surface | Name | Contract |
| :--- | :--- | :--- |
| `@indaba/core` | `Tracer.ATTR_COST_SOURCE` | `'indaba.cost.source'`, a new static member |
| span attribute | `indaba.cost.source` | `'reported'` or `'pricing_table'`; absent when the cost is unknown |
| span attribute | `indaba.cost.usd` | the reported cost when the runner gives a finite one of at least 0, otherwise the table price |
| `@indaba/runners` | `OpenAiCompatibleRunnerOptions.reportsCost` | optional `boolean`, default `false`; `OpenRouterRunner` sets `true` |

## Checks

- [x] Every public input and output shape is explicitly typed with defaults stated.
- [x] Domain types carry zero infrastructure imports.

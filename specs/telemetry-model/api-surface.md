# API surface contract: telemetry-model

> **Immutable during stage 6.** Nothing locks this file; it holds because agents hold it. An
> implementation that finds this wrong stops and returns to stage 3; it does not edit this file.

## Semver classification

**minor** (provisional): additions only, below 1.0.

Reasoning: new exports; new optional members of `RunnerView`; no default, field meaning, option, event or existing
attribute changes. The names below are provisional and are fixed at stage 3.

## Public symbols added

| Export (package, module) | Kind | Signature |
| :--- | :--- | :--- |
| `@indaba/core` `telemetryOf` | function | `(run: RunView, options?: TelemetryOptions) => TelemetryModel` |
| `@indaba/core` `TelemetryModel` | interface | totals, breakdowns, timeline, series, rates, attempt waste (all readonly) |
| `@indaba/core` `TelemetryTotals`, `TelemetryRow`, `TelemetryCall`, `TelemetryPoint` | interfaces | the parts of the model |
| `@indaba/core` `TelemetryOptions` | interface | `{ readonly maxPoints?: number }` |
| `@indaba/core` `Money`/`Count` helper shape | interface | `{ total: number \| undefined; known: number; unknown: number }` |

## Public symbols changed

| Name | Before | After | Impact |
| :--- | :--- | :--- | :--- |
| `RunnerView` | no cache members | optional `cacheReadTokens?`, `cacheCreationTokens?` (only if C-02 is yes) | additive, optional |
| `Tracer` | no cache attributes | `ATTR_CACHE_READ_TOKENS`, `ATTR_CACHE_CREATION_TOKENS` (only if C-02 is yes) | additive |

## Removed or deprecated

None.

## Workflow schema, CLI, events and attributes

| Surface | Name | Change |
| :--- | :--- | :--- |
| Span attributes | `indaba.usage.cache_read_tokens`, `indaba.usage.cache_creation_tokens` | new and optional, only if C-02 is yes |

## Defaults introduced or changed

None.

## Checks

- [ ] Every type in a new public signature is public.
- [ ] The model is a plain value: no class, function or `Date` member.
- [ ] Collections are `readonly T[]`; the page may import the function and the types from `@indaba/core`.

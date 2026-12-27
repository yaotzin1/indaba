---
id: "cost-source"
track: "feature"
services: ["core", "engine", "runners", "tui"]
touches:
  - "packages/core/src/observability/index.ts"
  - "packages/engine/src/engine/step-executor.ts"
  - "packages/runners/src/openrouter-runner.ts"
  - "packages/tui/src/home-screen.ts"
supersedes: []
status: "ready"
---

# Feature Specification: where a cost came from (`cost-source`)

> **Status**: Implemented in this change.
> **Semver impact**: major by this repository's rule (the meaning of `indaba.cost.usd` changes); below 1.0.

## 1. Problem

A trace cannot say whether a cost was reported or computed from the built-in table, and the table wins when both
exist. The cost OpenRouter reports is not read. A run with only unpriced calls shows as `$0.00` on Home.

## 2. Acceptance Criteria (EARS)

- **AC-01** [`packages/runners/src/**`] (`packages/runners/test/specs/cost-source-ac01.test.ts`): WHEN OpenRouter returns a
  finite `usage.cost` of at least 0 for a successful call, THE OpenRouter runner SHALL return it as `reportedCostUsd`,
  and every other OpenAI-compatible runner SHALL ignore that field.
- **AC-02** [`packages/runners/src/**`] (`packages/runners/test/specs/cost-source-ac02.test.ts`): WHEN the usage marks the
  call as BYOK (`is_byok` true, or an upstream inference cost above 0), THE OpenRouter runner SHALL report no cost.
- **AC-03** [`packages/engine/src/**`] (`packages/engine/test/specs/cost-source-ac03.test.ts`): WHEN a call has both a
  reported cost and a table price, THE engine SHALL record the reported cost.
- **AC-04** [`packages/engine/src/**`] (`packages/engine/test/specs/cost-source-ac04.test.ts`): WHEN a call span records a
  cost, THE engine SHALL record `indaba.cost.source` as `reported` or `pricing_table`, and SHALL omit both attributes
  when the cost is unknown.
- **AC-05** [`packages/tui/src/**`] (`packages/tui/test/specs/cost-source-ac05.test.ts`): WHEN Home shows a run with
  unpriced calls, THE dashboard SHALL write `unknown` if no call has a price, and otherwise
  `at least $X.XX (N unpriced)`.

## 3. Failure Behaviour

| Situation | Expected Behaviour |
| :--- | :--- |
| `cost` is missing, negative, not finite or not a number | no reported cost; the table price applies if there is one |
| BYOK call of a model in the table | the table price, marked `pricing_table` |
| the call fails | no usage and no cost, as before |

## 4. Security & Boundaries

The provider's response is untrusted: only a finite number of at least 0 is kept. No new dependency, request field or
log text.

## 5. Non-goals

- The run view (`RunnerView`) and the web view do not show the source; `telemetry-model` adds that.
- Traces written before this change are not rewritten and have no source.
- No new pricing table entry, and no cost for a failed call.

## Artifacts not written

- `research.md`: no dependency or competing protocol was evaluated.
- `plan.md`: the four touched files are listed above and the order is in `tasks.md`.
- `data-model.md`: no stored type changes.
- `events.md`: the one new span attribute is in `api-surface.md`.

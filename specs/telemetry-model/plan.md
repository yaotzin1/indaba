# Plan: telemetry-model

> Stage 3. Contract: [`api-surface.md`](api-surface.md). Order across features: [`../telemetry-epic/plan.md`](../telemetry-epic/plan.md).

## Modules touched

| Package | Path | Change |
| :--- | :--- | :--- |
| core | `src/web-contract/telemetry.ts` (new) | the types: `TelemetryModel`, `TelemetryTotals`, `TelemetryRow`, `TelemetryCall`, `TelemetryPoint`, `TelemetryAmount`, `TelemetryOptions`. Types only, as the folder's test requires |
| core | `src/web-contract/run.ts` | optional `RunnerView.cacheReadTokens`, `cacheCreationTokens` |
| core | `src/telemetry/` (new) | `telemetryOf` and its parts: `calls.ts` (one `TelemetryCall` per finished or running model call), `rows.ts` (grouping by step, agent, round, participant, attempt), `series.ts` (cumulative series and the reduction), `amount.ts` (known/unknown sums), `index.ts` |
| core | `src/observability/index.ts` | `ATTR_CACHE_READ_TOKENS`, `ATTR_CACHE_CREATION_TOKENS`, and `recordUsage` writes them when the usage has them |
| core | `src/runner/index.ts` | `TokenUsage` gains optional `cacheReadTokens`, `cacheCreationTokens` (parts of `inputTokens`) |
| runners | `src/claude-stream.ts` | keeps the two cache figures when the final message has them, beside the prompt total it already computes |
| engine | `src/trace/view.ts` | reads the two attributes into `RunnerView`; the reducer's sums call the shared helper (T-08) |
| web, tui | `cost.ts`, `panes.ts` | their step sums call the shared helper (T-08) |

## The model

```ts
interface TelemetryAmount { total: number | undefined; known: number; unknown: number }
interface TelemetryTotals {
  cost: TelemetryAmount; input: TelemetryAmount; output: TelemetryAmount; reasoning: TelemetryAmount;
  cacheRead: TelemetryAmount; cacheCreation: TelemetryAmount;
  calls: number; running: number; wallMs: number | undefined; agentMs: number; maxParallel: number;
}
interface TelemetryRow extends TelemetryTotalsLike { key: string; label: string; share: number | undefined }
interface TelemetryCall { spanId, stepId, attempt: number | undefined, agent, model, round?, participant?,
  startMs: number, endMs: number | undefined, status, cost?, input?, output?, reasoning?, source: 'runner' | 'pricing' | 'unknown' }
interface TelemetryPoint { t: number; cost: number | undefined; tokens: number | undefined }   // cumulative
interface TelemetryModel { schema: 1; totals; steps; agents; rounds; participants; attempts; calls; callsDropped;
  series: readonly TelemetryPoint[]; seriesMerged: boolean; waste: { cost: TelemetryAmount; share: number | undefined };
  rates: { tokensPerAgentSecond: number | undefined; costPerWallMinute: number | undefined } }
```

(The names are the contract in `api-surface.md`; this block shows the shape only.)

- **An amount is `{ total, known, unknown }`.** `total` is `undefined` when `known` is 0 and `unknown` is above 0; with
  no calls at all it is 0 with both counts 0. The front end writes `unknown`, `at least` or the number from the counts.
- **A call's price source.** The runner's price and the pricing table's both end up in `costUsd` today; the source is
  not on the span. `source` is therefore `unknown` unless the trace says; the epic's AC-08 asks only that the view says
  where a price came from "when open to the person", so this feature adds nothing to the span for it and the view shows
  no source until a span carries one. Recorded as a known gap, not a promise.
- **Attempt of a call.** Walk each step's `history` and its `runners`; a call goes to the attempt whose window holds its
  start (`attempt.startedAt <= start < endedAt ?? lastAt`). One that fits none goes to the `unattributed` row.
- **Waste.** The cost of calls whose attempt `outcome` is `FAILED` or `ESCALATED`, over the cost of all calls.
- **Parallelism.** A sweep over call starts and ends; the largest number open at once.
- **Series.** One point per finished call end, in time order; cumulative cost is `undefined` until a priced call has
  ended and counts only priced calls (the amount beside it says how many were not). Over `maxPoints` it merges
  neighbours pairwise (keeping the later `t` and the cumulative value at it) until it fits; `seriesMerged` says so.
- **Calls.** Over `maxCalls` the oldest finished calls drop and `callsDropped` counts them; totals and rows are
  computed from every call before the cut.
- **Bounds are numbers from a measurement**, not a guess: T-09 builds a fixture run of a large number of calls, measures
  the time and the size of `telemetryOf`, and records both bounds and the measurement here before T-10.

## Cache tokens

- `claude-stream.ts` reads `cache_read_input_tokens` and `cache_creation_input_tokens` it already sums; it keeps each as
  a number when well-formed. A malformed one makes only that figure absent; the prompt total behaves exactly as now.
- `recordUsage` sets the two attributes only when present; `inputTokens` is unchanged, and the cache figures are parts of it.
- `view.ts` reads them like it reads `gen_ai.usage.reasoning`; a trace without them gives `undefined`.

## Trade-offs

- **`Date.parse` in core.** Parsing a given string is deterministic and `node:`-free; the alternative (the engine adds
  millisecond fields to the run view) changes a wider contract for no gain.
- **Merge versus decimate for series.** Merging keeps the last value of each pair, so the curve's end and its steps stay
  true; decimation would drop the last point of a run.
- **One model, not one per view.** A view that wants a figure the model lacks stops (epic R-01).
- **No price source on the span.** Adding one is a larger change to `observability`; deferred.

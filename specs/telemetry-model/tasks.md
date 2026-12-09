# Tasks: telemetry-model

> Stage 4. Core first, then runners and engine, the shared sums, and documentation last. Each task is checked by the tests
> named with it. `[ ]` open, `[x]` done. One pull request.

- [ ] T-01 core: the types in `web-contract/telemetry.ts`; `RunnerView.cacheReadTokens` and `cacheCreationTokens`
  (optional). Type-only; the web-contract source test lists them.
- [ ] T-02 core: `TokenUsage` optional cache members (parts of `inputTokens`), `Tracer.ATTR_CACHE_READ_TOKENS` and
  `ATTR_CACHE_CREATION_TOKENS`, `recordUsage` sets them only when present (AC-09). Tests: present gives both
  attributes and an unchanged `inputTokens`; absent gives neither.
- [ ] T-03 runners: `claude-stream.ts` keeps the two cache figures (AC-09). Tests: a final message with both; with one;
  with a malformed one (that figure is absent, the prompt total is the same as before); none.
- [ ] T-04 engine: `trace/view.ts` reads the attributes into `RunnerView` (AC-09). Tests: a trace with them; a trace
  written before (undefined); the reducer's `cost` and per-step sums are unchanged for every existing fixture.
- [ ] T-05 core: `telemetry/amount.ts` and `calls.ts` (AC-02, AC-04, AC-05). Tests: all known; all unknown gives
  `undefined`, never 0; a mix gives a total with both counts; a shell call is left out; a running call is in the timeline
  and in no sum.
- [ ] T-06 core: `rows.ts` (steps, agents, rounds, participants, attempts, `unattributed`) and the waste figure (AC-02,
  AC-11). Tests: rows add up to the totals; a retried step's cost is split by attempt; a call older than the oldest kept
  attempt lands in `unattributed`; a debate gives rounds and participants; an older trace gives none.
- [ ] T-07 core: `series.ts`, parallelism, rates and the two bounds as options (AC-06, AC-07, AC-08). Tests: parallel
  steps give the largest overlap; a series over `maxPoints` merges and keeps the last point and its total; calls over
  `maxCalls` drop the oldest and count them while totals stay whole; the same input gives the same output; no input
  shape throws (a property-style test over generated runs).
- [ ] T-08 shared sums (AC-03, AC-10): `telemetryOf`'s totals equal `RunState.cost` for every fixture run of the
  repository; the reducer, `web/src/cost.ts` and `tui/src/panes.ts` call one helper for a call's cost and a step's sum.
  Tests: their outputs are identical before and after, over the same fixtures.
- [ ] T-09 measure and fix the bounds: a generated run of many calls; record the time and the size of `telemetryOf` in
  `plan.md`; set the defaults of `maxPoints` and `maxCalls` from it, with the result written next to them in a comment
  that says why.
- [ ] T-10 docs: `events.md` is not written (the attributes are in `api-surface.md`); the page that lists span
  attributes, `docs/whats-new.md`, `CHANGELOG.md`, `specs/DEPENDENCY_MAP.md`; run `pnpm site`; say in the report which
  pages changed or why none did.

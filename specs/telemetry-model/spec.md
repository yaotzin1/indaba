# Specification: the telemetry model (`telemetry-model`)

> **Status**: Stages 1 and 2 done (2026-12-09; epic C-01 to C-06 confirmed). Stages 3 to 5 done (plan, tasks, analysis). No code.
> **Stage entry**: 1
> **Semver impact**: minor (provisional; `api-surface.md`): new exports in `@indaba/core`, new optional fields on the
> run view, optionally two new span attributes.
> **Epic**: [`telemetry-epic`](../telemetry-epic/spec.md), feature `TEL-1`. **Builds on**: `observability`, `agent-reasoning`.

---

## 1. The problem

The totals a person sees are added up in several places: the engine's reducer, `packages/web/src/cost.ts`, the
dashboard's `stepCost`, and the plain output. Each handles a missing price a little differently. A telemetry view needs
many more figures (by agent, round, attempt, time) and must not add a fifth way of adding.

## 2. User stories

- **US-01.** As a front end, I get every figure of the telemetry view from one pure function of the run view.
- **US-02.** As a person, the totals in the telemetry view equal the totals of the run list and the run header.
- **US-03.** As a person, an unknown is shown as unknown everywhere.

## 3. Acceptance criteria

- [ ] AC-01 (US-01) `@indaba/core` exports `telemetryOf(run: RunSnapshot, options?)` (a `RunState` is accepted too: the snapshot is the state without its internal bookkeeping) returning a `TelemetryModel`, a plain
  readonly value with no function, no `Date` and no class instance, so it can cross the server to the page unchanged. It
  reads only fields the run view already has, plus the optional ones this feature adds.
- [ ] AC-02 (US-01) The model holds: **totals** (cost, input, output and reasoning tokens, calls, wall time, agent time,
  unknown counts); **breakdowns** by step, by agent (runner and model), by round, by participant and by attempt, each
  row with the same figures and its share of the total; **a timeline** of calls (start, end, step, agent, cost,
  tokens, status); **cumulative series** of cost and tokens over the run's time; **rates** (tokens per second of
  agent time, cost per minute of wall time); **attempt waste** (the cost of attempts that did not complete a step, and
  its share).
- [ ] AC-03 (US-02) The totals equal `RunCost` of the run view for the same run, by a test over every fixture run of the
  repository, including runs with unknown prices and runs with retries.
- [ ] AC-04 (US-03) Every figure that sums prices or tokens carries `known`, `unknown` and `total` counts of calls, so a
  front end can say `at least`. The function never returns `0` for a sum over only unknown calls; it returns `undefined`.
- [ ] AC-05 Time. Durations come from the run view's timestamps, the clock is not read, and a call still running is
  counted in the timeline with its end open, in no total of tokens or cost.
- [ ] AC-06 Parallel steps. Agent time is the sum of the calls' durations; wall time is the run's; the model also gives
  the largest number of calls running at once, so a view can say how parallel a run was.
- [ ] AC-07 Bounded. A series has at most a stated number of points, and the call list at most a stated number of calls
  (both set in the plan from measurement); a longer run is reduced by merging neighbours, or keeps the newest calls and
  says how many it dropped (`callsDropped`), and the totals are never taken from the reduced data.
- [ ] AC-11 Attempts. A call belongs to the attempt of its step whose time window holds its start. The run view keeps a
  bounded number of attempts, so a call older than the oldest kept attempt is counted in an `unattributed` row, never
  in an attempt it may not belong to.
- [ ] AC-08 Total and deterministic: never throws on a run of any shape, the same run gives the same model, and
  the cost of one call in a trace written before this feature is read as the run view reads it today.
- [ ] AC-09 (C-02) When a runner reports cache tokens, they are recorded as the optional span attributes and carried
  into `RunnerView` and the model; absent means `not recorded`, never zero (C-02, confirmed). They are **parts of**
  the input tokens, never added to them (Claude Code's input figure already includes them, as the output figure
  includes the reasoning tokens), so no total counts them twice.
- [ ] AC-10 The engine's reducer, the web `cost.ts` and the dashboard's `stepCost` call the model's functions for the sums
  they show, so there is one way of adding. Their output does not change (a test compares before and after).

## 4. Non-goals

No drawing; no history across runs (`telemetry-history`); no new price source; no estimate.

## Artifacts not written

- `research.md`: no dependency and no option weighed beyond the epic's questions.
- `data-model.md`: the shapes are the contract in `api-surface.md`.
- `events.md`: the two cache-token attributes (C-02) are named in `api-surface.md`; the feature adds no other attribute and no event.

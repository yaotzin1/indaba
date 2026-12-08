# API surface contract: model-mismatch-notice

> **Immutable during stage 6.** Nothing locks this file; it holds because agents hold it. An
> implementation that finds this wrong stops and returns to stage 3; it does not edit this file.

## Semver classification

**major, below 1.0: released as a minor and labelled breaking** (as `message-rendering` C-09 was).

Reasoning: `gen_ai.request.model` on an agent call span changes meaning (spec C-01): it held the model the tool reported
and now holds the model the workflow asked for, so a cost report or dashboard grouping by it changes. `Tracer.recordUsage`
stops setting that attribute. Everything else is additive: a new attribute, a new optional field on `RunnerView`, new
exports, a new line in the terminal and the front ends.

## Public symbols added

| Export (package, module) | Kind | Signature |
| :--- | :--- | :--- |
| `@indaba/core`, `Tracer` | static constant | `static readonly ATTR_RESPONSE_MODEL = 'gen_ai.response.model'` |
| `@indaba/core`, `Tracer` | method | `recordModels(span: Span, requested: string \| undefined, reported: string \| undefined): void`: sets `ATTR_MODEL` to `requested` and `ATTR_RESPONSE_MODEL` to `reported`, each only when defined |
| `@indaba/core`, `observability/models.ts` | function | `modelsDiffer(requested: string \| undefined, reported: string \| undefined): boolean`: `false` when either is undefined; otherwise `true` unless the parts of `requested` occur, in order and next to each other, among the parts of `reported` (C-03). Parts: the lower-cased text split at every character that is not `a`-`z` or `0`-`9`, empty parts dropped. A `requested` with no part differs from everything. Pure |
| `@indaba/core`, `text/model-notice.ts` | interface | `ModelNotice { readonly participant: string \| undefined; readonly runner: string; readonly requested: string; readonly ran: string; readonly spanId: string }` |
| `@indaba/core`, `text/model-notice.ts` | function | `modelNotices(step: StepView): readonly ModelNotice[]`: one per runner of the step with `operation === 'invoke_agent'`, a defined `requestedModel` and `model`, and `modelsDiffer(requestedModel, model)`; in the order of `step.runners`. Pure |
| `@indaba/core`, `text/model-notice.ts` | function | `formatModelNotice(notice: ModelNotice): string`: `asked for <requested>; <runner> ran <ran>`, prefixed `<participant>: ` when there is one. Fixed English; the text of the front ends' own translations is theirs |
| `@indaba/core`, `web-contract/run.ts` | field | `RunnerView.requestedModel?: string \| undefined`: the model the call asked for, from `gen_ai.request.model`, set only when the span also carries `gen_ai.response.model` (in an older trace, and when the tool reported nothing, `gen_ai.request.model` is what `model` shows, and there is nothing to compare) |

`@indaba/engine` re-exports `modelNotices`, `formatModelNotice` and the type `ModelNotice`, for the terminal dashboard,
which may only import the engine. All three new modules are re-exported from `@indaba/core`'s index. `ModelNotice` is a plain readonly value.

## Public symbols changed

| Name | Before | After | Impact |
| :--- | :--- | :--- | :--- |
| `Tracer.recordUsage(span, provider, model, usage)` | set `ATTR_PROVIDER`, `ATTR_MODEL = model`, tokens, cost from `model` | sets `ATTR_PROVIDER`, tokens, cost from `model`; no longer sets `ATTR_MODEL`. `model` is the model to price, nothing else | breaking for an embedder that relied on it setting the model attribute: call `recordModels` |
| `RunnerView.model` | `gen_ai.request.model` (the reported model, or the requested one when none was reported) | `gen_ai.response.model`, and `gen_ai.request.model` when there is none (so a trace written before this feature reads as before) | none for a reader: it is still "the model that ran, as far as known" |

## Removed or deprecated

None.

## Workflow schema, CLI, events and attributes

| Surface | Name | Change |
| :--- | :--- | :--- |
| span attribute | `gen_ai.request.model` on `invoke_agent <runner>` | **meaning changed**: the model the request named; absent when it named none |
| span attribute | `gen_ai.response.model` on `invoke_agent <runner>` | **added**: the model the tool reported; absent when it reported none |
| terminal | `indaba run`, `indaba quick` | **added**: for each call whose models differ, the line `    <stepId>: <formatModelNotice>` when the call's span ends, at every verbosity |
| dashboard | output pane | **added**: a marked line per notice: under that call's block header when headers show, otherwise above the output |
| web view | step panel | **added**: the same, in the step panel's output |
| log | `engine.model`, `info`, "a tool ran another model than the one asked for" | **added**; fields `runner`, `requested`, `reported`, `spanId`, context `traceId` |

The log level is `info`, not the `warn` the spec's AC-04 first said: `log-events.ts` keeps `warn` for trouble of Indaba's
own because `warn` is also printed on standard error, and the notice is already on the screen. See `plan.md`.

## Defaults introduced or changed

None.

## Checks

- [ ] Every type appearing in a new public signature is itself public
- [ ] Implementations are not exported for subclassing; the extension point is an interface
- [ ] Collections are typed precisely and read-only where they are not mutated
- [ ] `pnpm qa` (Biome, `tsc` strict, Vitest) passes with no suppression comment

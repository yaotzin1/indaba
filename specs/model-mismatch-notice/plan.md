# Plan: model-mismatch-notice

One pull request. The contract is `api-surface.md`; the attributes and the log record are in `events.md`.

## 1. Core (`@indaba/core`, pure)

- `observability/models.ts`: `modelsDiffer`. The parts rule of C-03, so `haiku` and `claude-haiku-5-5` match,
  `claude-sonnet-4.5` and `claude-sonnet-4-5` match, `anthropic/claude-sonnet-5` matches a reported `claude-sonnet-5`
  only if every requested part is present in order (it is not: `anthropic` is missing, so they differ; a tool reporting
  its own id without the provider prefix gives a notice, and that is accepted as the cost of keeping no alias table).
- `Tracer`: `ATTR_RESPONSE_MODEL`, `recordModels`; `recordUsage` keeps the pricing and stops writing `ATTR_MODEL`.
- `web-contract/run.ts`: `RunnerView.requestedModel?`.
- `text/model-notice.ts`: `modelNotices`, `formatModelNotice`, next to `output-blocks.ts` (the same reason: the web
  contract is types only, test-enforced).

## 2. Engine

- `step-executor.ts`, where a call ends (today `const model = result.model ?? request.model`): call
  `tracer.recordModels(span, request.model, result.model)` for every finished call, then `recordUsage` with
  `result.model ?? request.model` as before. The failed-call path that throws records nothing new.
- `trace/view.ts`: `model` from `gen_ai.response.model ?? gen_ai.request.model`; `requestedModel` from
  `gen_ai.request.model` only when `gen_ai.response.model` is present.
- `observability/log-events.ts`: in the existing `SpanEnded` listener, the `engine.model` record. Level `info`: the
  file's own rule keeps `warn` for Indaba's own trouble because `warn` also goes to standard error, and the terminal
  already prints the notice. This replaces "`warn`" in spec AC-04 (recorded in the spec as a stage-3 correction).

## 3. Front ends

- CLI (`main.ts`, beside the `StepStatusChanged` listener of `run`, which `quick` uses): a `SpanEnded` listener at every
  verbosity, for `invoke_agent` spans whose two attributes differ by `modelsDiffer`; it builds the notice from the span's
  `indaba.label`, the runner and the two models, each through the existing printable treatment, and writes
  `    <stepId>: <text>`. The step id comes from the span's step attribute, as the `-v` cost line finds its span.
- Server (`runs.ts`): `requestedModel` cleaned like `model`.
- TUI (`screen.ts`): in the output pane, one marked line per `modelNotices(step)` entry: under the matching block header
  when headers show (matched by `spanId`), otherwise all of them above the output. Marked as Indaba's own text the way
  headers are (their mark character, `NO_COLOR` and ASCII respected).
- Web (`StepPanel.ts`): the same placement; the text is a message of `messages.ts` (`step.modelNotice`), filled with the
  notice's fields, so the page's wording stays in its own dictionary.

## 4. Documentation

- `docs/workflow-format.md`: the `claude-code` note beside the `antigravity` notes (AC-07): at `read` it runs in its
  plan mode, where, tried on 2026-12-08 with Claude Code 2.1.339, `--model haiku` did the work on Sonnet; Claude Code's
  own documentation mentions "A Haiku session that would normally upgrade to Sonnet in plan mode" without saying when;
  Indaba passes the model, shows what ran, and changes none of the tool's settings (rule "Agent tools are used as they
  are").
- `docs/terminal.md`, `docs/web-view.md`: the notice.
- `docs/upgrading.md` and `CHANGELOG.md`: the changed meaning of `gen_ai.request.model`, labelled breaking.
- `specs/DEPENDENCY_MAP.md`: the new feature, building on `claude-code-usage` and `observability`.

## 5. Analysis (stage 5)

- Published signatures: `recordUsage` changes behaviour, `gen_ai.request.model` changes meaning: classified breaking in
  `api-surface.md`. Nothing removed.
- `@indaba/core` stays pure: string work only, no `node:` import.
- No runtime dependency.
- Untrusted data: both model names are text from a file and from a tool; they reach the screen only through the
  printable treatment, the log only as fields through the redaction, and no path, shell or URL.
- Determinism: the comparison is pure; no clock, randomness or environment.
- Bounds: one notice per call, and the number of calls in a view is already bounded (`message-rendering`).
- The rule "Agent tools are used as they are": the change adds no flag, mode or setting; it only reports.

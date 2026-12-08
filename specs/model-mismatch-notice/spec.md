# Specification: say when an agent tool ran another model than the one asked for (`model-mismatch-notice`)

> **Status**: Implemented (2026-12-08) on `feat/model-mismatch-notice`; section 8 confirmed by the maintainer.
> **Stage entry**: 1
> **Semver impact**: breaking, labelled, below 1.0 (C-01: `gen_ai.request.model` changes meaning); the rest is additive.
> Provisional; confirmed in `api-surface.md`.
> **Builds on**: [`claude-code-usage`](../claude-code-usage/spec.md) (the model a Claude Code call reports),
> [`observability`](../observability/spec.md) (the call span), [`quick-run`](../quick-run/spec.md) (`--agent
> <runner>:<model>`). All implemented.

---

## 1. The problem

A workflow (or `indaba quick --agent claude-code:haiku`) names a model for a role. Indaba passes it to the agent tool,
and the tool may still do the work on another model. Seen on 2026-12-08 with Claude Code 2.1.339: at the level `read`
Indaba runs it in its plan mode, and with `--model haiku` there its stream starts on `claude-haiku-5-5` while the work and
the cost are on `claude-sonnet-5-5` (about ten times the price of the same call in `acceptEdits`). Run `9eda72fe` of
2026-12-05 shows it in a debate: agent2 asked for `haiku`, and all four calls were billed as Sonnet.

Today nothing says so. The trace records the model the tool reported under `gen_ai.request.model`, so the model that was
asked for is lost, and a person reading the run sees Sonnet with no hint that they chose Haiku. They cannot tell a
mistake in their workflow from a choice the tool made.

**What Indaba does about it, and what it does not.** Indaba works with each agent tool as it is. It passes the model it
was given and reports what the tool says it ran. It does not change the tool's mode, flags or settings to get another
result, and it does not retry on another model. The fix is to tell the person, plainly, and to document the behaviour.

## 2. User stories

- **US-01.** As a person running a workflow, when the tool ran another model than the one I named, I am told which one I
  asked for and which one ran, in the terminal, the dashboard and the web view, so the cost I see makes sense.
- **US-02.** As a person reading a trace or building a cost report on it, I can see both the model asked for and the
  model that ran, under the names the OpenTelemetry GenAI conventions give them.
- **US-03.** As a workflow author, the documentation tells me that `claude-code` at `read` may do the work on another
  model than the one I name, and that Indaba does not change that.

## 3. Acceptance criteria

- [x] AC-01 A call whose request names a model and whose result reports a different one (C-03) produces one notice
  naming the role, the runner, the model asked for and the model that ran.
- [x] AC-02 No notice when the request names no model, when the tool reports none, or when the two match (C-03).
- [x] AC-03 The call span carries both models (names per C-01); the cost stays computed from the model that ran.
- [x] AC-04 The notice reaches the terminal (`indaba run`, `indaba quick`), the dashboard and the web view (C-02), and the
  log file at level `info` (stage 3: not `warn`, which the logging rules keep for Indaba's own trouble and also print on
  standard error; see `plan.md` section 2).
- [x] AC-05 The notice holds only the role, the runner name and the two model names, each made printable; no prompt, no
  output, no secret.
- [x] AC-06 A step's outcome, retries and exit code are unchanged by a notice: it informs, it never fails or blocks.
- [x] AC-07 `docs/workflow-format.md` notes, beside the `antigravity` notes, that `claude-code` at `read` runs in its
  plan mode, where it may do the work on another model; when and with which version that was tried; and that Indaba
  changes none of the tool's settings.

## 4. Non-goals

- Changing how a tool is called to get the model asked for: another permission mode, other flags, an edited settings
  file, a retry on another model. Indaba works with the tool as it is.
- Blocking or failing a step because of a different model.
- A table of each tool's model aliases kept by Indaba (C-03).
- Checking a model before the call: only what the tool reports after it is compared.

## 5. Behaviour on failure

| Situation | Expected behaviour |
| :--- | :--- |
| the runner exits non-zero | compared the same way when it reported a model; the failure is reported as today |
| the timeout elapses or the run is cancelled | no model reported, no notice |
| the tool reports several models for one call (Claude Code's `modelUsage` with two keys) | no model is reported today (`claude-code-usage`), so no notice |
| the reported model name holds control characters | made printable before it is shown or logged |

## 6. Security and data handling

The two model names are the only new data. The requested one comes from the workflow file, the reported one from the
tool's output: both are untrusted text, shown only after the existing printable-text treatment, never used in a path,
a shell or a URL.

## 7. Where it lives

The comparison is pure and belongs in `@indaba/core`; the engine's step executor applies it after each call, where it
already records the usage, and sets the span attributes. The front ends show what the run view gives them.

## 8. Clarifications

- **C-01 The attribute names. Confirmed by the maintainer, 2026-12-08.** Both models are kept on every call span, each
  under its OpenTelemetry GenAI name: the model asked for in `gen_ai.request.model`, the model the tool reported in
  `gen_ai.response.model`. Neither replaces the other. A call that asked for no model has no `gen_ai.request.model`; a
  tool that reported none gives no `gen_ai.response.model`. The cost is computed from the reported model, and from the
  requested one only when nothing was reported (as today). Today `gen_ai.request.model` holds the reported model, so its
  meaning changes: breaking, labelled, below 1.0 (as C-09 of `message-rendering` was). The run view, the dashboard and
  the web view read the model that ran from `gen_ai.response.model`, and from `gen_ai.request.model` for a trace written
  before this change.
- **C-02 Where the notice shows. Confirmed by the maintainer, 2026-12-08, as recommended:** a line under the step in the terminal, a marked line in the
  dashboard's output pane and the web view's step panel (beside the block header of that call, for a debate), a line
  in the log (at `info`, not `warn`: see AC-04). The text is Indaba's own and marked as such, never mixed into the agent's output.
- **C-03 When two names match. Confirmed by the maintainer, 2026-12-08, as recommended.** A tool takes an alias (`haiku`)
  and reports a full id (`claude-haiku-5-5`): they match when either name, in lower case, contains the other as whole parts, split at every character
  that is not a letter or a digit (`haiku` in `claude-haiku-5-5`, `claude-sonnet-4-5` in `claude-sonnet-4-5-20250929`).
  Both directions: stage-6 review, so a dated or provider-prefixed id asked for is not flagged against the shorter name
  a tool reports. Indaba keeps no alias table.
  This can miss a difference (`gpt-5` and `gpt-5-mini` match), and the notice is only ever a notice, so a missed one costs
  less than a false one.
- **C-04 The principle as a rule. Confirmed by the maintainer, 2026-12-08, after a debate** (`indaba quick`, claude-code and
  antigravity, consensus in round 2): the rule "Agent tools are used as they are" is in the architectural rules of
  `workflow.ai.yml`, worded so that turning what the workflow declares (a permission level, a model, MCP servers) into a
  tool's own flags is allowed, and acting on Indaba's own initiative to get around the tool is not. Enforced by review:
  dimension 2 of `.agents/rules/review.md` gains the matching question.

## Artifacts not written

- `data-model.md`: nothing stored changes beyond two span attributes, listed in `events.md`.
- `research.md`: the one observation, and what Claude Code's documentation says about it, are in section 1 and
  `plan.md` section 4.

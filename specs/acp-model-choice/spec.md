# Specification: A role's model on an ACP agent

> **Status**: Accepted. The gap was recorded on 2026-12-03; the maintainer chose the failure behaviour on 2026-12-04
> (section 8, C-01).
> **Stage entry**: 1
> **Semver impact**: minor (breaking, below 1.0): a step that ran on the agent's own model now stops when it cannot
> have the model it names. Confirmed in `api-surface.md`.
> **Builds on**: [`specs/transport-priority`](../transport-priority/spec.md) (the `acp` runner) and
> [`specs/openclaw`](../openclaw/spec.md) (the `openclaw` runner, an `acp` runner with its own command).

---

## 1. The problem

`docs/workflow-format.md` says a role's `model` is "passed to the runner as its model". The `acp` and `openclaw`
runners pass it nowhere: the agent runs on whatever model it defaults to, and nothing says so. A workflow author who
writes `model: X` on an `acp` role to keep a review on a stronger model, or a cheap one, gets neither and cannot tell.

The Agent Client Protocol (version 1) has one way for a client to choose a session's model: the agent lists
configuration options in its answer to `session/new`, one of them with the category `model` and a list of values, and
the client sends `session/set_config_option` with the option's id and one of those values (agentclientprotocol.com,
"Session Config Options", read 2026-12-04). An agent is not required to list such an option.

Checked live on 2026-12-04 on Windows, with `initialize` and `session/new` and no prompt: `opencode acp` (1.18.35) lists
a `model` select option of 48 values; the `claude` preset (as `npx` fetched it) one of 14; `agy acp` (1.5.24) one of 8
and accepts `session/set_config_option`. `gemini --acp` (0.52.0) lists no configuration options, only an older unstable
`models` list; it answers `session/set_config_option` with "method not found" and its `session/set_model` accepts even
an id it does not list. `openclaw` and `codex` were not available to check.

## 2. User stories

- **US-01.** As a workflow author, I write `model: X` on a role (or step) run by `acp` or `openclaw`, and the agent's
  session runs on `X`.
- **US-02.** As a workflow author, when the agent cannot run on `X`, the step does not quietly run on another model:
  the runner says it cannot, before the prompt is sent, and the next runner of the chain is tried.
- **US-03.** As a workflow author who writes no `model`, nothing changes.

## 3. Acceptance criteria

- [x] AC-01. With a model in the request, after `session/new` and before `session/prompt`, the runner looks in the
  `configOptions` of the `session/new` answer for an option whose `category` is `model` and whose `type` is `select`
  (with a non-empty id; every such option is read, C-06), and whose values (flat, or in groups) include the model
  exactly. It sends `session/set_config_option` with
  `sessionId`, `configId` (that option's `id`) and `value` (the model), and then the prompt.
- [x] AC-02. When that option's `currentValue` is already the model, no `session/set_config_option` is sent.
- [x] AC-03. When the answer lists no such option, or the option does not list the model, or the agent answers
  `session/set_config_option` with an error (an agent that dies there is a start failure instead, C-06), the runner sends no prompt and is unavailable with a fixed reason that
  names the model and which of the three it was. The engine then tries the next runner of the step's chain, as for any
  unavailable runner; with none left the step fails.
- [x] AC-04. The reason never copies text the agent sent (option names, descriptions, values other than the one asked
  for, error messages): only the model from the workflow and a fixed sentence.
- [x] AC-05. With no model in the request the runner sends no `session/set_config_option` and reads no option,
  exactly as before.
- [x] AC-06. Both `acp` and `openclaw` behave so (the second is the first with its own command).
- [x] AC-07. `docs/workflow-format.md` (the `model` row and when a runner cannot run), `docs/getting-started.md` (ACP
  agents, with the live check and the `gemini` limit), and the CHANGELOG say what a model means for these two runners and what happens when
  the agent cannot take it.

## 4. Non-goals

- Matching a model by its display name, a prefix or a case-insensitive comparison: the value is the agent's id, and a
  near match would run a model the author did not write.
- Listing an agent's models in `validate`, `plan` or `catalog`: they are known only once a session is open.
- Choosing other configuration options (reasoning level, speed, mode).
- The older `session/set_mode` method, and the unstable `models` list with `session/set_model` (the only way `gemini
  --acp` 0.52.0 offers; decided 2026-12-04 on the live check: Google's models are reachable on the stable path through
  `agy acp`). A `gemini` preset role with a `model` is unavailable; the docs say to write none there.
- Any check before the run: whether an agent offers a model is known only from its own answer.

## 5. Behaviour on failure

| Situation | Expected behaviour |
| :--- | :--- |
| the agent lists no model option | unavailable before the prompt, fixed reason; the next runner of the chain is tried |
| the option does not list the model | the same, with its own fixed reason |
| `session/set_config_option` is answered with an error | the same, with its own fixed reason; the agent's message is not copied |
| the timeout elapses or the run is cancelled while the option is being set | as today before the prompt: nothing was sent, the session is ended with the process |

## 6. Security and data handling

The answer of `session/new` is untrusted. It is read only to compare values with the model string from the workflow;
none of its text reaches an error, a log, a span or an event. The model string comes from the workflow file, which
the person running it wrote or chose; it is no secret.

## 7. Where it lives

`@indaba/runners`, in the `acp` runner (infrastructure). Nothing in `@indaba/core` or `@indaba/engine` changes: an
unavailable runner is already the chain's signal to move on.

## 8. Clarifications

- **C-01 (maintainer, 2026-12-04).** When the agent cannot run on the model, the runner fails before the prompt
  (unavailable, so a fallback is tried), rather than running on the agent's default with a notice. Breaking: a step
  that ran before now stops.
- **C-02.** Matching is exact on the option's `value`: see the non-goals.
- **C-03.** A group's options count as the option's values; the group itself is not a value.
- **C-06 (review debate, 2026-12-04).** Every `select` option of the category `model` with a non-empty id is read; the
  first whose current value is the model, or else that lists it, is used. Only the agent's error answer to
  `session/set_config_option` reads as a refusal; a closed connection or a broken message is a start failure with the
  redacted error tail, as before the prompt.
- **C-04.** An option of another `type`, or one with no `category`, is never taken for the model, as the protocol asks
  clients to ignore what they do not know.
- **C-05.** `specs/quick-run` C-10 refuses `openclaw` with a model in a quick run because it ignored the model. That
  premise no longer holds; the decision is that spec's to revisit before its slice 2, and a note there says so.

## Artifacts not written

- `research.md`: the protocol facts are in section 1, with the page and the date.
- `data-model.md`: nothing is stored.
- `events.md`: no event and no span attribute is added. (The model reaches a span only with the usage an agent
  reports, as before; recording the requested model on every call is not part of this change.)

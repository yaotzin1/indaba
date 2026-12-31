# Specification: Reply check (a step's reply must be machine readable)

> **Status**: Approved by the maintainer on 2026-12-31, including C-01 to C-07; C-08 states a cost and needs no choice.
> **Stage entry**: 6
> **Semver impact**: major, which below 1.0 takes the next minor (see `api-surface.md`)

---

## 1. The problem

A workflow author can ask an agent for "one JSON object and nothing else", but nothing checks the answer. On
2026-12-31 the `verify` step of `examples/review/pull-request-team.workflow.ai.yml` replied with one `}` too many
after its first finding. The reply could not be parsed, the step ended `COMPLETED`, and the call had cost 0.66 USD
(both facts as the maintainer observed them). Whatever reads the reply next, such as a script that posts the findings,
fails later and away from the cause.

The reply is also easy to lose. It is kept only as `output` records of the run's events file, and a long record is
shortened: a recorded verifier reply in this repository's traces holds 4,098 characters and says `"cut": true`.

## 2. User stories

- **US-01.** As a workflow author, I require that a step's reply is one JSON object, with the keys I name, so that a
  broken reply fails the step that produced it.
- **US-02.** As a workflow author, I let `on_failure` run the step again, and the next prompt says what was wrong.
- **US-03.** As a person who paid for a call, I find the whole reply in a file, whether the check passed or not.
- **US-04.** As a plugin author, my guard can read the step's reply, the same way the built-in one does.

## 3. Acceptance criteria

- [x] AC-01. An object followed by one extra `}` inside an array fails the check. This is the first test.
- [x] AC-02. A step with `guards: [{ type: "reply_is_json" }]` passes when its reply is one JSON object, alone or
  wrapped as a whole in one Markdown code fence (```` ``` ```` or ```` ```json ````).
- [x] AC-03. Any other text before or after the object fails, as do an empty reply, a top-level array or scalar, two
  objects, and a reply over 1,048,576 characters.
- [x] AC-04. With `keys`, each named top-level key must be present. Values and types are not checked.
- [x] AC-05. The failure message names the problem and, for a syntax error, the line, column and offending character.
  It never quotes the reply.
- [x] AC-06. A failed check follows the step's `on_failure`; the next prompt carries only that message.
- [x] AC-07. Every checked reply of such a step is written, redacted, under `.indaba/replies/<trace id>/` in the
  project directory, before the verdict is acted on. A retry does not overwrite the previous attempt.
- [x] AC-08. The workflow is refused at load when the guard sits on a shell, debate or `write_file` step, on a step
  whose `board.post` is not empty, or has `paths`.
- [x] AC-09. `plan --explain` shows the guard and its keys.
- [x] AC-10. A workflow without the guard behaves and records exactly as before.
- [x] AC-11. The check makes no model call and adds no dependency.

## 4. Non-goals

- A JSON Schema, value types, nested keys or array lengths.
- Repairing a broken reply, or asking the model to repair only its syntax.
- Formats other than a JSON object (YAML, JSON lines).
- Checking that every board note appears in `findings` or `rejected` (C-07).
- Posting anything to GitHub.
- Adding the requirement to the agent's prompt. The author's goal says what to reply.

## 5. Behaviour on failure

| Situation | Expected behaviour |
| :--- | :--- |
| the runner exits non-zero, stalls or is cancelled | as today; no reply is checked or written |
| the reply was cut off at the model's length limit | the check fails as for any incomplete JSON |
| the check fails, `on_failure: retry_step` with attempts left | the target and its descendants run again; the target gets the message |
| the check fails with no attempt left, or with no `on_failure` | `escalated` or `failed`, as for any guard |
| the reply file cannot be written | a warning is logged and the check's verdict stands |
| the engine checks guards without a step's reply (conflict resolution, an ownership owner call) | reply guards are not run there: those calls have their own reply format, and the step's own reply was checked when the step ran |

## 6. Security and data handling

- The reply is **untrusted**. It is only parsed with `JSON.parse` and scanned once; nothing in it chooses a path, a
  command or a step.
- Node's own parse error quotes part of the input, so it is never used in a message, a log or a span.
- Missing keys are named from the workflow file, never from the reply.
- The stored reply passes the same redaction as every other sink. The file name is made of the trace id, the step id
  (checked against the step id pattern) and the attempt number.

## 7. Where it lives

- `@indaba/core`: the pure check of a reply text, the optional `reply` member of `GuardCheckContext`, `keys`.
- `@indaba/engine`: the built-in guard, the parser rules, handing the reply to `validate`, writing the reply file.
- `indaba`: the `plan --explain` line. `@indaba/runners` is unchanged.

## 8. Clarifications

The maintainer confirmed these on 2026-12-31.

- **C-01. A guard type, or a step field?** A guard: `reply_is_json`. A guard sees no reply today, because `check`
  receives only the definition and the directory, so the smallest change is an optional third argument. A new step
  field has a worse failure: the parser ignores unknown step keys (checked with `validate`), so an older Indaba would
  run the file and check nothing, whereas it refuses an unknown guard type.
- **C-02. Keys in the first version?** Yes, presence of top-level keys. Without it `{}` passes, and the review needs
  `findings` and `rejected`.
- **C-03. A code fence?** Accepted only when it wraps the whole reply. Models add fences often, and a retry for a
  fence alone would pay for the whole call again. The saved file of a passing reply has no fence.
- **C-04. Text around the object?** Refused. Finding an object inside prose needs a guess about which one is meant.
- **C-05. Only an object at the top?** Yes. Arrays can be allowed later without breaking a passing workflow.
- **C-06. Where is the reply stored?** In the project directory rather than the step's worktree, which is removed.
  Passing replies are stored too, because the next program needs a file to read.
- **C-07. Every note exactly once?** A later change. Notes carry no id in the digest or in the reply. It would need an
  id printed with each note (which changes the prompt of every step that reads the board), a `note` id in each entry
  (merged duplicates would name several), a guard that sees the board, and a rule for notes left out by
  `digest_chars`.
- **C-08. What does a retry cost?** A full call of the step again, with a fresh context: the agent does not see its
  previous reply, so it reads and judges again rather than only fixing the syntax. For the review example that is
  about one more `verify` call (0.66 USD observed once; not a promise). `max_retries` bounds it. `plan --explain`
  shows the guard and the existing `on_failure` line, and gives no cost figure.

## Artifacts not written

- `research.md`: the two options considered are in `plan.md`.
- `data-model.md`: the one new field and the file layout are in `api-surface.md`.
- `events.md`: no event is added; the one span attribute is in `api-surface.md`.

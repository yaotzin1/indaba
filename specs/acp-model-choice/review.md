# Self-review: A role's model on an ACP agent

> **Status**: reviewed 2026-12-04 (self-review, and an independent read-only review of the diff whose findings were
> verified and acted on below).

## 1. Boundary and layering

Only `@indaba/runners` changes (`acp-runner.ts`). No import is added; `@indaba/core` and `@indaba/engine` are
untouched. The chain's handling of `RunnerUnavailableError` is the existing, generic one, so a plugin runner that throws
it is treated the same. No built-in gains access a plugin lacks.

## 2. Determinism and failure isolation

No clock, randomness or environment is read. `modelChoice` is pure and reads the `configOptions` array once. The model
is set before `promptSent`, so a timeout or abort while it is being set ends as before the prompt: exit 124 or 130, no
`session/cancel`, the process ended by its owner (tested for the timeout). No retry is added.

## 3. Public surface and semver

No export is added or changed (`ModelChoice` and `modelChoice` are module-private; `index.ts` is unchanged). Behaviour
changes: a `model` the ACP agent cannot take now makes the runner unavailable. Classified **minor, breaking below 1.0**
in `api-surface.md` and in the CHANGELOG with before and after. The live check shows one built-in preset it reaches:
`gemini` (0.52.0) offers no stable model option, so a `gemini` role with a `model` is now unavailable; documented.

## 4. Security

The `session/new` answer is untrusted and only compared with the workflow's model string; none of its text reaches a
reason, a log, a span or an event (tested with a marker in the agent's error message). The three reasons contain only
the model string from the workflow. Nothing reaches a shell or a path.

## 5. Observability and honest numbers

No span or attribute is added. Each reason says what the person can do something about (the model is not offered, or
no choice exists, or the switch was refused). The live check is reported with versions and date, and what was not
checked (`openclaw`, `codex`) is named.

## 6. Dependencies and packaging

No dependency is added; nothing a package publishes changes besides the code.

## 7. Verification

```
pnpm qa
 Test Files  220 passed (220)
      Tests  4284 passed | 5 skipped (4289)
All files          |   96.92 |    92.65 |   96.84 |   97.14 |

node scripts/check-workflow.mjs  (run again after this file was written; output in the pull request)
```

Live, without a prompt (initialize and session/new only), 2026-12-04, Windows: `opencode acp` 1.18.35 lists a `model`
select option of 48 values; the `claude` preset one of 14; `agy acp` 1.5.24 one of 8 and accepts
`session/set_config_option`; `gemini --acp` 0.52.0 lists none (only the unstable `models`), answers
`session/set_config_option` with -32601, and its `session/set_model` accepts an unlisted id.

## Known gaps

- No run with a prompt was made through a real agent after the switch; the switch itself was accepted by `agy acp`.
- `openclaw` and `codex` were not available on this machine; their behaviour is not checked.
- A failure of `session/set_config_option` (including the agent dying at that point) reads "refused to switch", without
  the redacted error tail other start failures carry. Keeping the reason free of agent text was chosen (AC-04); adding
  the redacted tail is possible if a real case needs it.
- No engine test runs a chain `[acp, X]` with an unlisted model; the step from unavailable to the next runner is the
  generic one, already tested for every other start failure.
- An agent's list of models is not shown by Indaba (non-goal); the person reads it in the agent's own settings.
- `specs/quick-run` C-10 and T-08 rest on a premise this change ends; the note there asks for them to be revisited.

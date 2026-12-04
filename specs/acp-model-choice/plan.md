# Plan: A role's model on an ACP agent

1. `packages/runners/src/acp-runner.ts`: a pure function `modelChoice(created, model)` reads the `session/new` answer
   and returns one of: the option id to set, "already current", "no model option", "not offered". It reads
   `configOptions` as `unknown`, narrows each entry (`category === 'model'`, `type === 'select'`, string `id`), and
   flattens `options` (an entry with a string `value` is a value; an entry with a `group` and an `options` array
   contributes its values). Bounded: it reads the array once.
2. In `conversation()`, after the session id is read and before `promptSent`, when `request.model` is set: call it,
   throw `RunnerUnavailableError` with the fixed reason for the two missing cases, and otherwise send
   `session/set_config_option`; a rejected request throws `RunnerUnavailableError` with the third reason (the cause is
   not attached to the message). The existing failed branch already rethrows an unavailable error before the prompt.
3. Tests in `packages/runners/test/acp-runner.test.ts` with the existing fake agent: each AC as one case, and one for
   `openclaw`.
4. Docs: `docs/workflow-format.md` (`model` row; the ACP runner notes), `docs/getting-started.md` if it lists what a
   model does per runner, `CHANGELOG.md` (Changed, breaking), `specs/DEPENDENCY_MAP.md`, the review notes of
   `specs/quick-run` that recorded the gap.

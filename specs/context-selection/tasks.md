# Tasks: Per-step context selection

> **Status**: Stage 4. Every task lists the tests that cover it.

## Slice 1: `@indaba/core`

- [ ] **T1.** `ContextSpec`, `DEFAULT_CONTEXT_MAX_BYTES`, `MIN_CONTEXT_MAX_BYTES`, `MAX_CONTEXT_MAX_BYTES`, the optional `context` on `RoleDefinition` and `StepDefinition`. Test: the constants.
- [ ] **T2.** `resolveStepContext` and `contextOrigins` (AC-02, AC-08). Tests: neither set gives `undefined`; the role alone; the step alone; key-by-key override; a debate step takes the primary role; the default `max_bytes`; each origin.
- [ ] **T3.** `slugifyHeading` and `extractMarkdownSection` (AC-04). Tests: slug rules, a nested section stops at a heading of the same or a higher level, the last section runs to the end of the file, a heading inside a fenced block is ignored, duplicate headings (the first wins), an unknown slug lists the slugs, CRLF.
- [ ] **T4.** `formatContextSection` (AC-06). Tests: the heading and preamble, `| ` on every line including blank ones, a forged heading and a column-zero `BOARD ` stay inert, an empty list gives an empty string.
- [ ] **T5.** `PromptByteBreakdown`, `utf8Bytes`, `promptByteAttributes` (AC-10). Tests: multi-byte text, the seven names, absent parts are `0`.
- [ ] **T6.** Static-first `RunnerParticipant` and its breakdown (AC-07, AC-10). Tests: the prefix up to the discussion is identical for rounds 1 to 3, the round is in the discussion header, round 1 with an empty transcript has no discussion section and `transcript_bytes` of 0, the breakdown sums to the prompt, the reply keywords are unchanged, the `invoke` hook gets the breakdown.
- [ ] **T7.** `context.files`, `context.inline_artifacts` and `context.max_bytes` settings and the `context_injects_only` fact in `explainPlan` (AC-08). Tests: origins, a CLI step gets the fact, an API step does not, a step without `context` is unchanged.
- [ ] **T8.** `context.files` in a template (`itemReferences`, `instantiate`) (AC-03). Tests: an item field fills a context path; `templateErrors` allows a non-id field there.

## Slice 2: `@indaba/engine`

- [ ] **T9.** Parse and validate `context` on roles and steps (AC-01). Tests: each key and type error, the `max_bytes` bounds, an unknown key, a shell step, a shell role, inheritance reaches the model, a workflow without `context` parses as before, an interpolated artifact path.
- [ ] **T10.** The editor schema and the schema fixture (AC-09). Tests: the schema entries, a comment survives an edit of `context`.
- [ ] **T11.** The reader (`readContext`) (AC-03 to AC-06). Tests: a file, a slice, a path that escapes, a missing file, a directory, a symlink out, a binary file, invalid UTF-8, the budget exceeded with per-file sizes, a secret redacted, the section format.
- [ ] **T12.** `PromptBuilder.buildWithBreakdown` (AC-10). Tests: the old `build` output is unchanged byte for byte, the breakdown of each section, feedback and board parts.
- [ ] **T13.** `StepExecutor` integration for an agent step (AC-03 to AC-06, AC-10). Tests: the runner never runs when the read fails, the prompt holds the section, the call span carries the seven attributes, a step without `context` has a prompt identical to before, a retry records `feedback_bytes`.
- [ ] **T14.** `StepExecutor` integration for a debate step (AC-07, AC-10). Tests: the topic holds the context, each participant call span carries its round's attributes, the failure path.
- [ ] **T15.** A real engine run with a fake text runner checking that the inlined artifact reaches it (AC-05 end to end).

## Slice 3: `indaba`, documents and closure

- [ ] **T16.** `plan --explain` and `--json` print the settings and the notice (AC-08). Tests in `packages/cli/test`.
- [ ] **T17.** `docs/workflow-format.md`, `docs/cli.md` if needed, `CHANGELOG.md`, `specs/DEPENDENCY_MAP.md`, `api-surface.md` finalised, the spec's boxes ticked.
- [ ] **T18.** `pnpm qa`, `pnpm e2e`, `pnpm smoke`, the node gates, a real run of the built CLI, and `review.md`.

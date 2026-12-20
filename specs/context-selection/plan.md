# Plan: Per-step context selection, bounded inlining and prompt-byte telemetry

> **Status**: Stage 3. The decisions C-01 to C-04 of the spec are taken as recommended. C-03 is settled as one pull request that
> carries both phases, because the heading slice (AC-04) shares its reader with whole-file context and costs little extra.

## Approach

Three slices, each ending with `pnpm qa` and its own tests, in this order: the pure core, the engine, then the plan output and
documents.

### Slice 1: `@indaba/core`, pure and without I/O

| Part | Where | Notes |
| :--- | :--- | :--- |
| `ContextSpec`, the three limits, `RoleDefinition.context`, `StepDefinition.context` | `workflow/model.ts` | all optional, so a workflow without `context` is unchanged |
| `resolveStepContext(step, workflow)` | `workflow/resolve.ts` | the step's keys override the role's key by key; `undefined` when neither declares `context` (AC-02) |
| `contextOrigins(step, workflow)` | `workflow/resolve.ts` | `file`, `role` or `fallback` per key, for `plan --explain` (AC-08) |
| `slugifyHeading`, `extractMarkdownSection` | `text/markdown-section.ts` | a line scanner that skips fenced code; it does not parse blocks, because the slice needs source lines |
| `formatContextSection` | `text/context-block.ts` | the heading, the one-line preamble and `\| ` on every line (AC-06) |
| `PromptByteBreakdown`, `utf8Bytes`, `promptByteAttributes` | `observability/prompt-bytes.ts` | the seven attribute names in one place |
| static-first `RunnerParticipant` and its byte breakdown | `mesh/runner-participant.ts` | `ParticipantCall` gains an optional `bytes` (AC-07, AC-10) |
| `context.*` settings and the `context_injects_only` fact | `workflow/explain.ts` | `SettingKey` gains three members (AC-08) |
| `${{ item.<field> }}` in `context.files` | `workflow/fanout.ts` | any field is allowed there, because a read is confined and capped (AC-03) |

### Slice 2: `@indaba/engine`

| Part | Where | Notes |
| :--- | :--- | :--- |
| parse and validate `roles.*.context` and `steps[*].context` | `parser/parser.ts` | unknown key, range of `max_bytes`, types, shell step and shell role refused (AC-01) |
| editor schema | `editor/schema.ts` | `context` on a role and a step (AC-09) |
| the reader | `context/reader.ts` | confined path (`resolvePath`), regular file, text only, `#slug`, byte budget, redaction; throws `ContextError` before any runner call (AC-03 to AC-06) |
| `PromptBuilder.buildWithBreakdown` | `engine/prompt-builder.ts` | a `contextSection` parameter; the old `build` keeps its output byte for byte |
| `StepExecutor` | `engine/step-executor.ts` | reads the context once per attempt before the chain runs; fills the byte attributes on the call span; the debate topic gets the section |

### Slice 3: `indaba`, docs and spec closure

`plan --explain` and `--json` come from `explainPlan`, so the CLI mostly renders the new settings; the schema fixture is
regenerated; `docs/workflow-format.md`, `docs/cli.md` (if it lists settings), `CHANGELOG.md`, `specs/DEPENDENCY_MAP.md`,
`api-surface.md`, `review.md`.

## Decisions taken at this stage

- **Byte accounting.** `max_bytes` counts the raw UTF-8 bytes of the selected text before redaction and before the `\| ` prefix,
  as the spec says. `indaba.prompt.context_bytes` is the UTF-8 length of the section as it enters the prompt, because that is what
  the provider receives.
- **The input artifact bullets stay.** With `inline_artifacts: true` the `## Input artifacts` list is kept, so a CLI agent still
  knows the paths. The inlined text is in the context section only.
- **Where an agent prompt gets the section.** After the goal and the inputs, before the artifact list.
- **A debate.** The primary role's context (the step's `role`) and the step's own `context` apply. The section is part of the topic, so
  it is part of the static prefix.
- **Telemetry for synthesised calls.** A call without a breakdown (an owner call, a contest decision) records only
  `indaba.prompt.total_bytes`, because the engine knows no parts there; the other attributes are absent rather than invented as zero.

## Risks

| Risk | Handling |
| :--- | :--- |
| a `#` in an `input_artifacts` path that is not meant as a fragment | the fragment is read only when `inline_artifacts: true`; otherwise the string stays a path as it is today |
| a template's `context.files` with an item field | `instantiate` fills it; `templateErrors` allows any field there |
| `RunnerParticipant` round label moves | classified in the spec (C-04) and named in the changelog; a test pins the new order |

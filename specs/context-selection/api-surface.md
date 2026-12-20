# API surface contract: Per-step context selection, bounded inlining and prompt-byte telemetry (`context-selection`)

> **Final (stage 6).** Reflects what shipped. It was written with [`spec.md`](spec.md) and completed with the symbols the implementation added.

## Semver classification

**minor** (below 1.0).

Reasoning: `RoleDefinition.context`, `StepDefinition.context`, the `context` YAML blocks, the pure helpers in `@indaba/core`, `plan --explain` settings and the `indaba.prompt.*_bytes` span attributes are all optional and additive. Workflows without `context` parse and run unchanged.

## Public symbols added

| Export (package, module) | Kind | Signature |
| :--- | :--- | :--- |
| `@indaba/core` (`workflow/model.ts`) | const | `DEFAULT_CONTEXT_MAX_BYTES = 32768`, `MIN_CONTEXT_MAX_BYTES = 256`, `MAX_CONTEXT_MAX_BYTES = 1048576` |
| `@indaba/core` (`workflow/model.ts`) | interface | `ContextSpec { readonly files?: readonly string[]; readonly inlineArtifacts?: boolean; readonly maxBytes?: number }` |
| `@indaba/core` (`workflow/resolve.ts`) | interface | `ResolvedContextSpec { readonly files: readonly string[]; readonly inlineArtifacts: boolean; readonly maxBytes: number }` |
| `@indaba/core` (`workflow/resolve.ts`) | function | `resolveStepContext(step: StepDefinition, workflow: WorkflowDefinition): ResolvedContextSpec \| undefined` |
| `@indaba/core` (`text/markdown-section.ts`) | function | `slugifyHeading(text: string): string` |
| `@indaba/core` (`text/markdown-section.ts`) | function | `extractMarkdownSection(markdown: string, slug: string): { readonly content: string } \| { readonly availableSlugs: readonly string[] }` |
| `@indaba/core` (`text/context-block.ts`) | interface | `ContextEntry { readonly label: string; readonly content: string; readonly bytes: number }` |
| `@indaba/core` (`text/context-block.ts`) | function | `formatContextSection(entries: readonly ContextEntry[]): string` |
| `@indaba/core` (`observability/prompt-bytes.ts`) | interface | `PromptByteBreakdown { readonly totalBytes: number; readonly goalBytes: number; readonly inputsBytes: number; readonly contextBytes: number; readonly boardBytes: number; readonly transcriptBytes: number; readonly feedbackBytes: number }` |
| `@indaba/core` (`observability/prompt-bytes.ts`) | function | `utf8Bytes(text: string): number`, `promptByteAttributes(bytes: PromptByteBreakdown): Record<string, number>` |
| `@indaba/core` (`text/context-block.ts`) | const | `CONTEXT_SECTION_HEADING` |
| `@indaba/core` (`workflow/resolve.ts`) | type, function | `ContextOrigin`, `ContextOrigins`, `contextOrigins(step, workflow)` |
| `@indaba/core` (`mesh/runner-participant.ts`) | interface | `TopicBytes`; `RunnerParticipantOptions.topicBytes?`; `ParticipantCall.bytes: PromptByteBreakdown` |
| `@indaba/core` (`workflow/explain.ts`) | member | `GapCode` gains `'context_injects_only'`; `ExplainFacts.agentReadsFiles?: (runner: string) => boolean`; `SettingValue` gains `boolean` |
| `@indaba/engine` (`context/reader.ts`) | function, class | `readContext(input: ContextReadInput): Promise<ContextRead \| undefined>`, `ContextError extends IndabaError`, types `ContextRead`, `ContextReadInput` |
| `@indaba/engine` (`engine/prompt-builder.ts`) | interface | `PromptParts` |

## Public symbols changed

| Name | Before | After | Impact |
| :--- | :--- | :--- | :--- |
| `RoleDefinition` (`@indaba/core`) | existing readonly fields | gains optional `readonly context?: ContextSpec` | additive optional property |
| `StepDefinition` (`@indaba/core`) | existing readonly fields | gains optional `readonly context?: ContextSpec` | additive optional property |
| `PromptBuilder.build` (`@indaba/engine`) | `(step, feedback?, digest?, contract?, inputs?)` | gains optional sixth parameter `contextSection?: string` (and `buildWithBreakdown` returning `{ prompt: string; bytes: PromptByteBreakdown }`) | additive optional parameter; existing callers keep working |
| `SettingKey` (`@indaba/core`, `workflow/explain.ts`) | existing union members | gains `'context.files' \| 'context.inline_artifacts' \| 'context.max_bytes'` (note: `plan-explain` schema requires consumers to ignore unknown `SettingKey` strings, [`docs/ai-playbook.md`](../../docs/ai-playbook.md)) | minor (documented open reader rule on `indaba.plan-explain` v1) |

## Removed or deprecated

None.

## Workflow schema, CLI, events and attributes

| Surface | Name | Change |
| :--- | :--- | :--- |
| workflow `roles.<name>.context` | `{ files?, inline_artifacts?, max_bytes? }` | added (optional) |
| workflow `steps[*].context` | `{ files?, inline_artifacts?, max_bytes? }` | added (optional, agent and debate steps only; refused on `shell` steps) |
| path fragment syntax | `<path>#<heading-slug>` | added in `context.files` and (when `inline_artifacts: true`) `input_artifacts` |
| `indaba plan --explain` / `--json` | `context.*` settings and `context_injects_only` notice | added |
| `indaba schema` & workflow editor | `context` on role and step | added |
| call span (`invoke_agent`) | `indaba.prompt.total_bytes`, `indaba.prompt.goal_bytes`, `indaba.prompt.inputs_bytes`, `indaba.prompt.context_bytes`, `indaba.prompt.board_bytes`, `indaba.prompt.transcript_bytes`, `indaba.prompt.feedback_bytes` | added (exact UTF-8 byte counts, integer `>= 0`) |

## Defaults introduced or changed

| Option | Old default | New default |
| :--- | :--- | :--- |
| `context` on role / step | (none) | absent (no extra files read, `inline_artifacts: false`) |
| `context.max_bytes` when `context` is active | (none) | `32768` (`32 KiB`) |
| `RunnerParticipant` round label position | line 1 (`You are the "<role>" in a structured review (round N)...`) | placed in `## Discussion so far (entering round N)` after `## Reply protocol` and `## Topic` so static prefixes stay stable across rounds |

## Checks

- [x] Every type appearing in a new public signature (`ContextSpec`, `ResolvedContextSpec`, `ContextEntry`, `PromptByteBreakdown`) is exported from `@indaba/core`
- [x] `@indaba/core` performs zero file I/O (`extractMarkdownSection` and `formatContextSection` are pure string functions)
- [x] Inlined lines are always prefixed with `"| "` after secret redaction
- [x] `pnpm qa` (Biome, `tsc` strict, Vitest) passes with no suppression comment

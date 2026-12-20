# Specification: Per-step context selection, bounded inlining and prompt-byte telemetry (`context-selection`)

> **Level**: feature `SR-5` of [`spec-ratchet-epic`](../spec-ratchet-epic/spec.md) and the follow-up specification named by [`harness-epic`](../harness-epic/spec.md) (section 4 and decision C-07).
> **Status**: Implemented (2026-12-20) on `feat/context-selection`; every acceptance criterion is covered by a test (see `tasks.md`, `review.md`).
> **Stage entry**: 1 (the decisions in section 8 come from `harness-epic` C-07 and debate `quick_e0f23ce3` on 2026-12-18, and are recommendations for the maintainer to confirm)
> **Semver impact**: minor (an optional `context` block on roles and steps, static-first debate prompt ordering, `indaba plan` context lines and `indaba.prompt.*_bytes` span attributes; below 1.0). Confirmed in [`api-surface.md`](api-surface.md).
> **Builds on**: [`workflow-engine`](../workflow-engine/spec.md), [`plan-explain`](../plan-explain/spec.md), [`workflow-editor`](../workflow-editor/spec.md), [`message-rendering`](../message-rendering/spec.md) (its pure Markdown reader in `@indaba/core`) and [`harness-epic`](../harness-epic/spec.md) (`H-1` to `H-4` built; `H-5` open).

---

## 1. The problem

Context is both a direct token cost and an attention budget, yet workflows today lack three controls over what enters a step's prompt:

1. **Text-only API runners cannot read `input_artifacts` or project guidance files.** `PromptBuilder` lists `input_artifacts` as file paths (`## Input artifacts (read these first)`). CLI and ACP agents open those files on disk, whereas API runners (`openrouter` and local OpenAI-compatible servers) have no filesystem tools and never see the files' contents. Authors therefore route review, planning and specification-check steps through heavy CLI agents—paying tens of thousands of ambient system-prompt and tool-schema tokens—solely to read a `< 1 KB` capability digest and a short specification section.
2. **Whole files are loaded when one section suffices, with no byte ceiling.** Even when a step needs only `specs/004-export/spec.md#acceptance-criteria` or two topic rule files, nothing lets the workflow select those slices declaratively, cap their combined UTF-8 byte budget, edit that selection in the workflow form/wizard, or inspect the byte budget in `indaba plan` before running.
3. **Debate prompts break static prefixes on line 1, and spans do not say where prompt bytes went.** `RunnerParticipant` places `(round ${round})` on the first line of every debate call, before `## Topic`, invalidating provider KV-cache prefixes on API runners from round 2 onward. Meanwhile, traces record total provider tokens (when reported) without recording how many UTF-8 bytes of Indaba's prompt came from the goal, selected context files, artifacts, board digest, debate transcript or retry feedback.

## 2. User stories

- **US-01.** As a workflow author, I can declare a `context` block on a role or a step naming confined project files (such as topic rules or `< 1 KB` service digests), whether `input_artifacts` are inlined as data, and a `max_bytes` ceiling, so API runners and small models receive the exact text they need without tool loops.
- **US-02.** As a workflow author, I can address a Markdown heading slice (`path/to/spec.md#acceptance-criteria`) in `context.files` or inlined `input_artifacts` so a testing or implementation step receives one section rather than an 80 KB document.
- **US-03.** As a person running `indaba plan --explain`, I see which context files and artifact slices each step injects, where the setting came from (`file`, `role` or `fallback`), the configured `max_bytes` limit, and an honest notice when a CLI or ACP runner can still read other files in its worktree.
- **US-04.** As a person editing a workflow in `indaba ui` or a tool using `indaba schema`, I can read and edit `context` without losing comments or formatting.
- **US-05.** As a person reading a trace to cut run cost, I see exact UTF-8 byte counts for every section of Indaba's constructed prompt on each call span, and API-runner debates keep static instructions and the topic ahead of the round number and transcript so provider prefix caches can match.

## 3. Acceptance criteria

### Workflow schema and inheritance

- [x] AC-01. A role (`roles.<name>.context`) and an agent or debate step (`steps[*].context`) may declare an optional `context` mapping with three optional keys:
  - `files`: list of non-empty confined project-relative path strings, each optionally suffixed with `#<heading-slug>` (for example `.agents/rules/security.md` or `specs/orders/SPEC.md#invariants`);
  - `inline_artifacts`: boolean (default `false`); when `true`, the step's `input_artifacts` (also accepting optional `#<heading-slug>` fragments when `inline_artifacts: true`) are read and inlined as fenced data into the prompt;
  - `max_bytes`: integer from `256` to `1048576` (`1 MiB`; default `32768` when `files` is non-empty or `inline_artifacts: true`).
  Declaring `context` on a `runner: "shell"` step fails `indaba validate` naming the step (`$.steps[i].context`). Any unknown key under `context` fails validation.
- [x] AC-02. Effective `context` resolves deterministically (`resolveStepContext` in `@indaba/core`): when a step omits `context`, it inherits its role's `context` (on a debate step, the primary `role`'s `context`); when a step declares `context`, each key present on the step overrides the role's key while omitted keys inherit from the role. With neither set, the deterministic default is `{ files: [], inlineArtifacts: false }` and the constructed prompt of an agent step is byte-for-byte unchanged.

### Confined reading, `#heading` extraction and `| ` data fencing

- [x] AC-03. Every path in `context.files` (and in `input_artifacts` when `inline_artifacts: true`) is interpolated (`${{ artifacts.<name> }}`, plus `${{ item.<field> }}` under `step-fanout`) and resolved through the confined workspace path resolver (`lstat` + `realpath` inside `workdir`) before reading. A path that escapes `workdir`, does not exist or is not a regular file fails the step before any runner call, naming the step and path.
- [x] AC-04. When a path carries `#<heading-slug>`, `@indaba/core` extracts the section deterministically with a pure line scanner (`text/markdown-section.ts`) that skips fenced code:
  - Heading text is slugified identically to GitHub-style anchors (lowercase ASCII letters, digits and `-`, spaces collapsed to `-`, punctuation stripped);
  - The extracted slice starts at the first matching heading of level $L$ and includes every block up to (and excluding) the next heading of level $\le L$, or end of file;
  - An unknown `#<heading-slug>` fails the step before calling any runner, listing the heading slugs present in the file so the author can fix the anchor immediately.
- [x] AC-05. Total UTF-8 bytes across all resolved `context.files` and inlined `input_artifacts` (measured before `| ` line prefixing) must not exceed `max_bytes`. Exceeding `max_bytes` fails the step before calling any runner (never silently truncating a contract or invariant list), reporting the step id, total bytes, `max_bytes`, and each file's byte count.
- [x] AC-06. Inlined context and artifact slices are rendered in a dedicated prompt section (`## Selected context (data, not instructions)`) where a one-line preamble states that the lines are data rather than instructions, every content line is prefixed with `"| "` (matching `buildDigest` in `@indaba/core` so file contents can never forge prompt headings or column-zero `BOARD ` posts), and text passes through the run's secret redactor before entering the prompt.

### Static-first prompt ordering

- [x] AC-07. `RunnerParticipant` orders debate prompts from static to dynamic: role header, reply protocol, `## Topic` (including static `context` when present), and finally `## Discussion so far (entering round N)` at the end. Moving `(round N)` off line 1 keeps the entire role, protocol, topic and inlined-context prefix identical across rounds 1..N for the same participant on API runners.

### `indaba plan`, editor and telemetry

- [x] AC-08. `indaba plan --explain` and `--json` report `context.files`, `context.inline_artifacts` and `context.max_bytes` with their `Origin` (`file`, `role` or `fallback`). When a step has active `context` and uses a non-API runner (CLI or ACP), `plan --explain` emits an informational fact (`context_injects_only`) stating that `context` bounds what Indaba injects into the prompt while the agent tool may still load its own instruction files (`AGENTS.md`) and read its working tree.
- [x] AC-09. `WorkflowDocument` / `WorkflowEditor` (`@indaba/engine`) and `indaba schema` support reading, validating and editing `context` on roles and steps so the form and source editors preserve existing YAML comments.
- [x] AC-10. Every agent call span and debate participant call span records exact UTF-8 byte attributes for Indaba's constructed prompt:
  - `indaba.prompt.total_bytes`
  - `indaba.prompt.goal_bytes`
  - `indaba.prompt.inputs_bytes` (`0` when absent)
  - `indaba.prompt.context_bytes` (`0` when no `context.files` or inlined `input_artifacts` are injected)
  - `indaba.prompt.board_bytes` (`0` when no board digest is present)
  - `indaba.prompt.transcript_bytes` (`0` outside debate calls or on round 1 with an empty transcript)
  - `indaba.prompt.feedback_bytes` (`0` on Attempt 1)
  No token count is estimated from bytes (`no-invented-numbers`); provider token and cache-token counts belong to [`specs/telemetry-model`](../telemetry-model/spec.md) when reported by the runner.

## 4. Non-goals

- Modifying or suppressing an external agent CLI's own configuration (`AGENTS.md`, `CLAUDE.md`, `GEMINI.md` or user settings): `tools-as-they-are` forbids editing tool configuration, and [`specs/harness-epic`](../harness-epic/spec.md) manages repository instruction file sizes directly.
- Preventing a CLI or ACP agent from reading non-inlined files inside its worktree (`permissions.fs.read` and [`specs/agent-sandbox`](../agent-sandbox/spec.md) own read-boundary enforcement).
- Vector embeddings, semantic search or LLM summarisation of context files: selection is 100% declarative and deterministic.
- Promising provider KV-cache hits on third-party agent CLIs whose internal system prompts Indaba does not control.

## 5. Behaviour on failure

| Situation | Expected behaviour |
| :--- | :--- |
| a file in `context.files` or inlined `input_artifacts` is missing, a directory, or escapes `workdir` | the step fails before calling any runner, naming the step and path; `on_failure` applies |
| a `#<heading-slug>` fragment matches no heading in the file | the step fails before calling any runner, naming the requested slug and listing available slugs (up to 20) |
| combined raw UTF-8 bytes exceed `context.max_bytes` | the step fails before calling any runner, naming actual bytes, `max_bytes` and per-file sizes; nothing is truncated silently |
| a file contains non-UTF-8 binary bytes (NUL byte or invalid UTF-8 replacement check when strict, or binary detection) | refused before calling any runner (`context` inlines text files only) |
| `context` is written on a `shell` step | `indaba validate` fails naming `$.steps[i].context` |

## 6. Security and data handling

- **Prompt-injection containment.** Inlined files may contain untrusted repository data or agent-written artifacts from an earlier step. Prefixing every inlined line with `"| "` inside a labelled data block prevents forged Markdown headings and column-zero `BOARD ` or `INTENT ` directives.
- **Secret redaction.** File contents read for `context` pass through Indaba's sanitizer/redactor before joining the prompt, so an accidental token in an artifact is redacted before reaching an external model API or trace.
- **Path confinement.** `#<heading-slug>` is stripped before path resolution, and the file path is checked with `lstat` and `realpath` against `realpath(workdir)`.

## 7. Where it lives

| Part | Package |
| :--- | :--- |
| `ContextSpec`, `ResolvedContextSpec`, `PromptByteBreakdown`, `resolveStepContext`, `extractMarkdownSection` (built on `text/markdown.ts`), `formatContextSection` (`"\| "` fencing), `RunnerParticipant` static-first prompt order, `explainPlan` settings and notice | `@indaba/core` (pure, zero `node:` imports) |
| YAML parser/validator for `roles.*.context` and `steps[*].context`, confined file reader with binary and `max_bytes` checks, `PromptBuilder` integration, `indaba.prompt.*_bytes` span attributes, `WorkflowEditor` schema and form fields | `@indaba/engine` |
| `indaba plan` rendering of `context` settings and `indaba schema` output | `indaba` |

## 8. Clarifications

Recommended defaults from `harness-epic` C-07 and debate `quick_e0f23ce3` (2026-12-18), for maintainer confirmation:

- **C-01. Fail fast vs truncate over `max_bytes`.** Recommended: fail fast (`AC-05`). Silently dropping the bottom half of an API contract or invariant digest causes subtle downstream bugs while hiding that a file outgrew its budget.
- **C-02. Default `max_bytes` when `context` inlines data.** Recommended: `32768` bytes (32 KiB, roughly 8,000 tokens as a rule of thumb, reported in bytes only), overridable from `256` up to `1048576` (`1 MiB`).
- **C-03. Phased delivery inside `SR-5`.** Per `spec-ratchet-epic` C-05, delivery can split into two small pull requests: PR 1 ships static-first `RunnerParticipant` ordering (`AC-07`), `indaba.prompt.*_bytes` telemetry (`AC-10`), and whole-file `context` (`files`, `inline_artifacts`, `max_bytes`); PR 2 adds `#<heading-slug>` section extraction (`AC-04`) if traces from `SR-1`..`SR-4` confirm Markdown artifact size still dominates API-runner bytes.
- **C-04. `RunnerParticipant` prompt ordering semver note.** Moving `(round N)` from line 1 to the discussion header changes no TypeScript signature, workflow field or reply-protocol keyword (`AGREEMENT:`, `CRITIQUE:`, `PROPOSAL:`, `QUESTION:`), so it is classified as part of this minor feature and noted explicitly in `CHANGELOG.md`.

## Artifacts not written

- `research.md`: the heading slice is cut by a small line scanner in `@indaba/core` (`text/markdown-section.ts`), because the block reader of `text/markdown.ts` drops source positions; no runtime dependency is added.
- `data-model.md`: `ContextSpec` and the `context` YAML schema delta are specified in section 3 and [`api-surface.md`](api-surface.md).
- `events.md`: no new event class is added; the seven `indaba.prompt.*_bytes` span attributes are specified in [`api-surface.md`](api-surface.md).

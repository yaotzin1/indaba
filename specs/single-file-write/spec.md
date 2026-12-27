# Specification: a step that writes one file from a text-only model (`single-file-write`)

> **Status**: Stages 1 and 2 are confirmed (2026-12-27). Stages 3 and 4 are written. The analysis of stage 5 added AC-14, AC-15, C-05 and C-06.
> **Stage entry**: 1
> **Semver impact**: minor below 1.0 (provisional; see `api-surface.md`)
> **Builds on**: [`context-selection`](../context-selection/spec.md), [`frozen-guard`](../frozen-guard/spec.md),
> [`agent-permissions`](../agent-permissions/spec.md) and the task packet v1 contract of Indaba Spec Kit
> (`docs/task-packet.md` in `indaba-spec-kit`).

## 1. The problem

A model reached through an API runner returns text and cannot change a file. A person who wants such a model to write
code has to put an agent with its own prompt and tools between Indaba and the model. Small models often fail at tool
calls, and the person cannot tell whether the model or the agent caused a failure.

## 2. User stories

- **US-01.** As a workflow author, I let an API or local model write one file, and my guards check the result.
- **US-02.** As a person comparing models, I see parser failures separately from failed tests.

## 3. Acceptance criteria

- [ ] AC-01 An agent step may declare `write_file.packet`, the path of a task packet v1 file in the step's directory.
- [ ] AC-02 The prompt is the packet's `prompt`. A retry appends a separate failure section, which is not part of the
  packet or its hash. The role, the goal, the board and other context are not added.
- [ ] AC-03 The call is made with `withoutTools`. A runner that cannot run without tools fails validation.
- [ ] AC-04 The step requires `permissions.level: edit` and `fs.write`. A target outside `fs.write` is refused.
- [ ] AC-05 The reply is parsed by section 5 of the packet contract.
- [ ] AC-06 A reply cut off by the provider (`finish_reason: length`) is refused.
- [ ] AC-07 The file is written only when its hash still matches the packet, or when a new file still does not exist.
- [ ] AC-08 The target is refused when it leaves the step's directory, is a symlink, is under `.isk/`, is listed in
  `.isk/ratchet.lock.json`, or is an existing file that a `frozen` guard of the step covers.
- [ ] AC-14 A target with a `.git`, `.isk` or `.indaba` segment in any letter case, or with a segment that contains
  `:` or ends with a dot or a space, is refused, whatever `fs.write` says.
- [ ] AC-15 A `write_file` step makes no other model call: a parallel run asks it for no intent.
- [ ] AC-09 The write is atomic, and a refused step leaves the file unchanged.
- [ ] AC-10 When `on_failure` resets an earlier step, every `write_file` step that is reset with it also receives the
  failure.
- [ ] AC-11 The call span records the outcome, the path, the written bytes and the packet hash.
- [ ] AC-12 The failure section holds at most the last 4000 UTF-8 bytes of the failure, cut on a character boundary.
- [ ] AC-13 A retry after `format_error`, `truncated` or `too_large` never includes the rejected reply. It adds one fixed
  line about the reply form or size, and keeps the earlier test failure when there was one.

## 4. Non-goals

- The engine does not compile packets and does not parse Indaba Spec Kit specifications.
- The step does not write several files, apply patches or delete files.
- The model gets no tool loop.
- A failing step does not switch to a stronger model.
- The step does not turn a model's task list into workflow steps. That needs a graph expander with its own spec.
- The engine does not restore the file when a later guard or test fails.

## 5. Behaviour on failure

| Situation | Expected behaviour |
| :--- | :--- |
| the packet is missing, too large, invalid or its hash does not match | the step fails as `bad_packet` before any call |
| the redactor would change the packet's prompt | the step fails as `bad_packet`, so that a placeholder is never written into a file |
| the reply does not have the required form | the step fails as `format_error` |
| the provider cut the reply off | the step fails as `truncated` |
| the content exceeds `max_output_bytes` | the step fails as `too_large` |
| the file changed or appeared after compilation | the step fails as `stale_target` |
| the target is not allowed | the step fails as `path_denied` |
| the runner fails, times out or stalls, or the run is cancelled | existing agent step behaviour applies and nothing is written |
| the process dies during the write | the target holds either the old or the new content; a temporary file may remain |

## 6. Security and data handling

The packet and the reply are untrusted. The packet names the target, so `fs.write` of the workflow is what limits it.
The reply never names a path. Tests that run afterwards execute code the model wrote, with the rights of the person
running Indaba. A git worktree protects the checkout and is not a sandbox.

## 7. Where it lives

The reply parser and the packet shape are pure and belong to `@indaba/core`. Reading the packet, checking paths and
writing belong to `@indaba/engine`. Reporting a cut-off reply belongs to `@indaba/runners`.

## 8. Clarifications

- **C-01.** A retry after a failed test goes to the step that compiles the packet, because the file has changed and the
  old packet is stale. AC-10 carries the failure to the writing step.
- **C-02.** A retry after `format_error` targets the writing step itself, since nothing was written.
- **C-03.** `context`, `input_artifacts`, `board` and `consensus_with` are refused on a `write_file` step, so that the
  packet stays the only input.
- **C-04.** `goal` stays required. It is shown to people and is not sent to the model.

- **C-05.** `for_each`, `mcp`, `commands` and `decision_type` or `arbiter` are refused on a `write_file` step. The context
  of its role is not added either.
- **C-06.** A `frozen` guard that covers an existing target refuses the write even when the run waives the path.

## Artifacts not written

- `research.md`: the packet contract already records the choice between this step and a tool-calling runner.
- `data-model.md`: the only structure is the task packet, which the Spec Kit contract defines.
- `events.md`: the feature adds no event, and `api-surface.md` lists its span attributes.

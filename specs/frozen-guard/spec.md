# Specification: Frozen files guard and tamper-proof waivers (`frozen-guard`)

> **Level**: feature `SR-2` of [`spec-ratchet-epic`](../spec-ratchet-epic/spec.md) (MVP code slice).
> **Status**: Draft, specification only: nothing here is implemented and this change adds no code.
> **Stage entry**: 1 (the decisions in section 8 come from debate `quick_e0f23ce3` on 2026-12-18 and are recommendations for the maintainer to confirm)
> **Semver impact**: minor (a new built-in guard type `frozen`, one optional field on `GuardDefinition`, an optional `BaselineCapableGuard` capability interface in `@indaba/core`, and new span attributes; workflows and plugins that do not use them behave as today; below 1.0). Confirmed in [`api-surface.md`](api-surface.md).
> **Builds on**: [`workflow-engine`](../workflow-engine/spec.md), [`agent-permissions`](../agent-permissions/spec.md), [`workflow-inputs`](../workflow-inputs/spec.md) and [`plan-explain`](../plan-explain/spec.md) (all implemented).
> **Meets**: [`workspace-without-git`](../workspace-without-git/spec.md) (requires no git repository), [`step-budgets`](../step-budgets/spec.md) (persists baseline across a stop and resume), [`ruling-channel`](../ruling-channel/spec.md) (optional interactive waiver rulings later), [`step-fanout`](../step-fanout/spec.md) (`item.id`-templated globs).

---

## 1. The problem

When AI coding agents work iteratively across many features, an agent that hits a failing verification gate often makes the suite green by editing, deleting or skipping an earlier feature's test, or by changing a shared fixture, snapshot, test configuration or gate script. Indaba's two existing guards cannot prevent that:

- `git_diff_empty` forbids **every** change under its paths, including adding a new test file for the feature being built, and requires a git repository.
- `diff_within_scope` restricts changes to a set of globs, so allowing `tests/**` lets the agent both add `tests/specs/feat-048.test.ts` and silently weaken `tests/specs/feat-012.test.ts`.

What is needed is a language-agnostic, git-independent **ratchet guard** (`type: "frozen"`): any file matching its globs that already existed before the step's first attempt may not be modified, deleted, moved or replaced, whereas new files under the same directories are permitted—and when a legitimate refactoring truly requires changing a frozen file, only an operator-supplied input or an engine-recorded ruling from the human or chosen decider can waive it.

## 2. User stories

- **US-01.** As a workflow author, I can declare a `frozen` guard over test directories, test configurations, fixtures, snapshots and gate scripts so an agent may add new requirement tests without modifying, deleting or renaming any pre-existing file.
- **US-02.** As a workflow author running retries (`on_failure: retry_step` or `stall`), I know that an edit made during Attempt 1 cannot poison the baseline for Attempt 2, and that only the violated frozen paths are injected into the retry prompt.
- **US-03.** As a person running a workflow on a folder that is not a git repository, I get the exact same `frozen` protection because the guard hashes files rather than calling `git`.
- **US-04.** As a person who needs a step to refactor an existing test or fixture legitimately, I can pass an explicit waiver (`<path>: <reason>`) through a declared workflow input (or, once `ruling-channel` exists, through an engine-recorded ruling), and see every waived path and reason in the trace.
- **US-05.** As a plugin author, I can write my own pre- and post-step baseline guard through `BaselineCapableGuard` in `@indaba/core` with the exact same lifecycle and resume persistence that `FrozenGuard` uses, while existing `Guard` plugins need no change.

## 3. Acceptance criteria

### Schema and validation

- [ ] AC-01. `GuardType` gains `Frozen: 'frozen'`, and `GuardRegistry.withDefaults()` registers `FrozenGuard` through the same `registerGuard` contract a plugin uses. A guard entry with `type: "frozen"` requires a non-empty `paths` list of globs; an empty `paths` list fails `indaba validate` naming the step and guard index.
- [ ] AC-02. Every glob in `paths` is interpolated with `${{ artifacts.<name> }}` (and, on a `for_each` template, exclusively `${{ item.id }}`) and validated so it cannot escape the step's working directory (`..` segments leaving root or absolute paths fail closed).

### Pre-attempt baseline and persistence

- [ ] AC-03. `@indaba/core` defines an optional capability interface `BaselineCapableGuard extends Guard` with `prepare(guard: GuardDefinition, workdir: string): Promise<GuardBaseline>` and `checkWithBaseline(guard: GuardDefinition, workdir: string, baseline: GuardBaseline, context?: GuardCheckContext): Promise<GuardResult>`, plus `isBaselineCapableGuard(guard)`. Existing `Guard` implementations that implement only `check(guard, workdir)` continue to work unchanged.
- [ ] AC-04. For every `BaselineCapableGuard` on a step, the engine calls `prepare` **once before Attempt 1** of that step begins (in the step's working directory or worktree fork). Retries of the step—whether from `on_failure: retry_step`, a stall retry, or a landing conflict resolution—reuse that Attempt-1 `GuardBaseline` and never re-run `prepare`, so a file weakened during Attempt 1 still fails on Attempt 2 unless reverted or waived.
- [ ] AC-05. `GuardBaseline` is a pure, JSON-serializable value (`{ readonly version: 1; readonly entries: Readonly<Record<string, BaselineEntry>> }`), where keys are normalized `/`-separated workspace-relative paths and each `BaselineEntry` records `kind` (`'file'` or `'symlink'`) and `sha256` (lowercase hex SHA-256 of the file bytes, or of the UTF-8 link target string for a confined symlink). A symlink whose resolved target leaves `workdir` fails `prepare` immediately.
- [ ] AC-06. The engine writes the captured `GuardBaseline` into its own run state under `.indaba/` (never inside a path the agent is permitted to edit in the project tree) before Attempt 1 starts, so a run that stops and later resumes (`step-budgets`, `web-app`) loads the persisted Attempt-1 baseline rather than hashing an already-modified tree.
- [ ] AC-07. Calling `FrozenGuard.check(guard, workdir)` directly without a baseline fails closed with `Guard "frozen" requires a pre-step baseline.`

### Verdict and failure reporting

- [ ] AC-08. After an attempt succeeds, `checkWithBaseline` walks `workdir` for the same `paths` globs (without invoking `git`):
  - Any matched path that was **not** in `baseline.entries` is ignored and allowed (new files pass).
  - Any path in `baseline.entries` that no longer exists (`deleted`, including a file moved or renamed away), whose `kind` changed (`replaced`, such as a file turned into a directory or symlink), or whose `sha256` differs (`modified`) is a violation unless covered by an active waiver in `context.waivers`.
- [ ] AC-09. When one or more unwaived violations exist, `checkWithBaseline` returns `GuardResult.fail(message)` listing the violated paths in deterministic lexicographical order (`<path> (modified | deleted | replaced)`), showing up to 20 paths and `(+ N more)` beyond 20, followed by one actionable sentence instructing the agent to restore those files or ask the operator to supply a waiver. Because `PromptBuilder` injects only the latest failure on retry, frozen paths consume zero prompt tokens when untouched and enter retry context only on violation.

### Tamper-proof waivers

- [ ] AC-10. `GuardDefinition` gains an optional `waiveFromInput?: string` (`waive_from_input` in YAML). When set, `indaba validate` checks that `waive_from_input` names a declared workflow input (`specs/workflow-inputs`) of type `list` or `text`; naming an unknown input or an input of another type fails validation naming the step, guard and input.
- [ ] AC-11. Each waiver entry supplied through `waive_from_input` (each element of a `list` input, or each non-empty line of a `text` input) has the grammar `<relative-path>: <non-empty reason>`, parsed by a pure function `parseFrozenWaivers` in `@indaba/core`:
  - The path is normalized to `/`, must not be empty, must not contain glob wildcards (`*`, `?`, `[`) so waivers name exact files rather than `"**"`, and must stay confined inside `workdir`;
  - The reason after `: ` is trimmed, non-empty and at most 300 characters;
  - Malformed entries fail before the step runs with a message naming the input and line. An empty input (`[]` or `""`) grants zero waivers.
- [ ] AC-12. Nothing produced by an agent inside a run—neither `supersedes:` lines in code or specs, nor board posts, nor files written under `.indaba-decisions/` inside the step's worktree—is ever read as a waiver. Only `GuardCheckContext.waivers` constructed by the engine from `ResolvedInputs` (or, once `ruling-channel` ships, from a ruling the engine recorded directly from the human or chosen decider) can waive a baseline entry.

### Plan explanation and telemetry

- [ ] AC-13. `indaba plan --explain` and `--json` include `frozen` guards in the step's effective guards, report `waive_from_input` when configured, and emit an informational note reminding the author that `frozen` protects only the steps that declare it (so any later editing step in the workflow that must also leave those files untouched should declare the guard too, or share it via workflow conventions).
- [ ] AC-14. When a `frozen` guard runs on a step, the step's span records `indaba.guard.frozen.baseline_count` (number of files hashed before Attempt 1), `indaba.guard.frozen.waived` (list of baseline paths that actually changed and were permitted by a waiver, empty omitted or `[]`), and `indaba.guard.frozen.violations` (count of unwaived violations, `0` on pass). File contents and secrets never enter spans or logs, and waiver reasons are redacted before logging.

## 4. Non-goals

- Parsing test source files, counting assertions inside a test body, or mapping `@spec(ID)` tags across programming languages (pair `frozen` with one-file-per-requirement suites and a `fails-first` shell gate as shown in [`docs/sdd-patterns.md`](../../docs/sdd-patterns.md)).
- Blocking a running CLI agent mid-step while it writes to disk (`frozen` is a deterministic pre-baseline + post-attempt check, like `diff_within_scope` on CLI runners; container-level read-only bind mounts belong to [`specs/agent-sandbox`](../agent-sandbox/spec.md)).
- Allowing glob wildcards inside a runtime waiver (`AC-11` requires exact relative file paths so an operator never waives `"tests/**"` by accident).
- Interactive mid-run waiver prompts in this slice (waivers via `waive_from_input` work immediately with `specs/workflow-inputs`; interactive rulings plug into `GuardCheckContext.waivers` once [`specs/ruling-channel`](../ruling-channel/spec.md) is implemented).

## 5. Behaviour on failure

| Situation | Expected behaviour |
| :--- | :--- |
| an agent modifies, deletes or renames a pre-existing matched file | `checkWithBaseline` fails naming the path and kind of change; `on_failure` applies while keeping the Attempt-1 baseline |
| an agent weakens a test in Attempt 1 and breaks another check, then runs Attempt 2 | Attempt 2 is still checked against Attempt 1's persisted baseline and fails until the frozen file matches its original SHA-256 |
| an agent adds a brand-new test file under a frozen directory | allowed; `checkWithBaseline` passes |
| a matched file is larger than the streaming hash ceiling (`256 MiB`) | `prepare` hashes via Node's streaming `crypto.createHash('sha256')` up to `256 MiB` per file and fails closed with a clear size message above that ceiling so memory stays bounded |
| a symlink under `paths` points outside `workdir` | `prepare` or `checkWithBaseline` fails closed naming the symlink |
| `waive_from_input` contains a wildcard (`tests/*.ts`) or an empty reason | fails before the step starts, naming the input and the offending entry |
| the run stops after Attempt 1 and is later resumed | the engine reloads the persisted Attempt-1 `GuardBaseline` from `.indaba/` and refuses to re-hash the mutated tree; if the baseline file is missing or corrupt, the step fails closed |

## 6. Security and data handling

- **No shell execution and no git subprocess.** `FrozenGuard` walks confined directories with `node:fs/promises` (`lstat`, `realpath`, `readdir`) and hashes file contents via streaming `node:crypto` (`sha256`), so filenames with spaces, metacharacters or leading dashes never reach a command line.
- **Symlink confinement.** Every candidate path and directory is checked with `lstat` and `realpath` against `realpath(workdir)` before reading bytes, preventing symlink escape outside the workspace.
- **Untrusted waiver isolation.** Waiver entries come solely from `ResolvedInputs` (operator-supplied before the run) and never allow `..` traversal or glob expansion. Waiver reasons and violated paths pass through the run's redactor before entering failure feedback, logs or traces.

## 7. Where it lives

| Part | Package |
| :--- | :--- |
| `GuardType.Frozen`, `GuardDefinition.waiveFromInput`, `BaselineEntry`, `GuardBaseline`, `FrozenWaiver`, `GuardCheckContext`, `BaselineCapableGuard`, `isBaselineCapableGuard`, `parseFrozenWaivers`, pure baseline diffing (`diffFrozenBaseline`), `explainPlan` updates | `@indaba/core` (pure, zero `node:` imports) |
| `FrozenGuard` (filesystem walk + SHA-256 streaming), `GuardRegistry` baseline support, `StepExecutor` Attempt-1 capture and `.indaba/` baseline persistence, span attributes | `@indaba/engine` |
| `GuardRegistry.withDefaults()` registration at composition root, `indaba plan` and `indaba schema` / `catalog` descriptions | `indaba` |

## 8. Clarifications

Recommended defaults from debate `quick_e0f23ce3` (2026-12-18), for maintainer confirmation:

- **C-01. Optional capability interface (`BaselineCapableGuard`) vs widening `Guard`.** Recommended: `BaselineCapableGuard extends Guard` (`prepare` + `checkWithBaseline`), following the `McpCapable` / `PermissionCapable` / `StallCapable` pattern in `@indaba/core`. Widening `Guard` with a required method would be a breaking major for third-party guard plugins; an optional capability interface is a minor and gives plugins the exact same pre-attempt baseline lifecycle as `FrozenGuard`.
- **C-02. Exact file paths in waivers (no globs).** Recommended: `parseFrozenWaivers` refuses `*`, `?` and `[` in waiver paths (`AC-11`). A legitimate refactoring touches a known list of files, whereas allowing globs in a text input invites accidental `"tests/**"` waivers that disable the ratchet.
- **C-03. Which globs belong in a ratchet workflow's `frozen` list?** Documented convention in `docs/workflow-format.md` and the `SR-1` cookbook: in addition to `tests/specs/**` (or contract tests), include test runner configs (`vitest.config.*`, `jest.config.*`, `pytest.ini`), shared fixtures, snapshots (`**/__snapshots__/**`) and gate scripts (`scripts/**`) so an agent cannot bypass old tests indirectly.
- **C-04. Parallel steps (`max_parallel > 1`).** Each parallel step runs in its own fork of the run worktree (`specs/parallel-steps`), so `prepare` hashes that step's fork before its Attempt 1, and when `parallel-steps` AC-22a / `landing-recheck` re-runs guards on the combined tip, `checkWithBaseline` compares against the step's Attempt-1 baseline while ignoring new files added by sibling steps.

## Artifacts not written

- `plan.md`: written at stage 3 once C-01 to C-04 are confirmed.
- `tasks.md`: written at stage 4 after `plan.md`.
- `research.md`: Node's built-in `node:crypto` SHA-256 and `node:fs/promises` cover all I/O; no new runtime dependency is considered.
- `data-model.md`: `GuardBaseline`, `FrozenWaiver` and the `waive_from_input` workflow field are specified in full in section 3 and [`api-surface.md`](api-surface.md).
- `events.md`: no new `Event` class is added; the three `indaba.guard.frozen.*` span attributes are specified in [`api-surface.md`](api-surface.md).

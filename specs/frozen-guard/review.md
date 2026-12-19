# Self-review: Frozen files guard and tamper-proof waivers (`frozen-guard`)

> **Status**: completed (2026-12-19)

Answer all seven. See [`.agents/rules/review.md`](../../.agents/rules/review.md).

## 1. Boundary and layering

`packages/core/src/extension/guard-baseline.ts` imports only relative core types and contains zero `node:` imports, zero third-party packages, and zero imports from sibling Indaba packages. Pure domain contracts and decision logic (`GuardType.Frozen`, `GuardDefinition.waiveFromInput`, `ExplainedGuard.waiveFromInput`, `BaselineCapableGuard`, `isBaselineCapableGuard`, `parseFrozenWaivers`, `diffFrozenBaseline`, `formatFrozenFailure`) live in `@indaba/core`.

Filesystem hashing (`FrozenGuard`), atomic baseline persistence (`baseline-store.ts`), parser and validator rules, JSON schema fields, and span attribution live in `@indaba/engine`, with imports pointing strictly toward `@indaba/core`. `packages/core/test/architecture.test.ts` and `packages/*/test/layers.test.ts` pass.

Nothing outside `packages/cli` names a concrete runner. `FrozenGuard` is registered in `GuardRegistry.withDefaults()` through the same `Guard` and `BaselineCapableGuard` contracts available to third-party plugins via `PluginHost.registerGuard`; third-party `BaselineCapableGuard` plugins receive the same pre-Attempt-1 `prepare`, `.indaba/baselines/` persistence, retry and resume reuse, conflict-resolution baseline forwarding, and `checkWithBaseline` lifecycle. (`frozenReportOf` is an internal `@indaba/engine` WeakMap helper used only to populate the built-in `indaba.guard.frozen.*` span attributes.)

## 2. Determinism and failure isolation

Decision logic reads no wall clock, randomness, or environment variables. `diffFrozenBaseline` sorts baseline keys lexicographically, `FrozenGuard` sorts directory entries deterministically during traversal, and `saveStepGuardBaselines` sorts guard indices numerically before writing JSON.

Retries remain bounded by `max_retries`, and `PromptBuilder` still injects only the latest failure on retry. For every step with a baseline-capable guard, the engine captures or reloads `GuardBaseline` once before Attempt 1, persists it under `.indaba/baselines/<taskId>/<stepId>.json`, and reuses that Attempt-1 baseline across retries, conflict resolutions, and resumed runs so Attempt-1 mutations cannot poison Attempt 2.

`FrozenGuard` spawns no child processes and creates no worktrees (it hashes files directly via Node streams without invoking `git`). Runner timeouts, `AbortSignal` handling, and CLI tool flags are unchanged.

## 3. Public surface and semver

Classification is **minor** (below 1.0), recorded in [`api-surface.md`](api-surface.md) and [`CHANGELOG.md`](../../CHANGELOG.md) under `[Unreleased] -> Added`.

- `@indaba/core` adds `GuardType.Frozen`, optional `GuardDefinition.waiveFromInput`, optional `ExplainedGuard.waiveFromInput`, `BaselineEntryKind`, `BaselineEntry`, `GuardBaseline`, `FrozenWaiver`, `GuardCheckContext`, `BaselineCapableGuard`, `isBaselineCapableGuard`, `FrozenChangeKind`, `FrozenViolation`, `parseFrozenWaivers`, `diffFrozenBaseline`, `formatFrozenFailure`, `MAX_WAIVER_REASON_LENGTH`, and `MAX_FROZEN_LISTED_VIOLATIONS`. `Guard` and `GapCode` are unchanged so existing plugins and exhaustive switches remain compatible.
- `@indaba/engine` exports `FrozenGuard` and `GuardCheckOptions`, registers `FrozenGuard` in `GuardRegistry.withDefaults()`, adds `GuardRegistry.prepare`, and adds an optional third `options` argument to `GuardRegistry.check`.
- Workflow YAML gains guard type `"frozen"` and optional `waive_from_input` (naming a declared `text` input). `indaba plan --explain` renders `[waive_from_input=<name>]` and `[this step only]` on `frozen` guards. Step spans gain `indaba.guard.frozen.baseline_count`, `indaba.guard.frozen.violations`, and optional `indaba.guard.frozen.waived`.

Every type referenced in a public signature is exported from `@indaba/core` or `@indaba/engine`. Nothing was removed or deprecated.

## 4. Security

Nothing derived from a workflow file, model output, branch, or filename reaches a shell or `git` invocation, because `FrozenGuard` performs zero process execution.

Path confinement is enforced at both parse/validation time and runtime: `isValidFrozenGlob` rejects NUL bytes, leading `/` or `\`, Windows drive letters, and `..` segments; `FrozenGuard` resolves `workdir` via `realpath`, inspects entries with `lstat`, skips top-level `.git` and `.indaba`, enforces a `256 MiB` streaming per-file hash ceiling and `100,000` walked-entry cap, and fails closed if any symlink (including broken symlinks) resolves outside `workdir`. `baseline-store.ts` validates `taskId` and `stepId` against `SAFE_SEGMENT`, refuses symbolic links at `.indaba`, `.indaba/baselines`, `<taskId>`, and `<stepId>.json`, confines targets inside `realpath(projectDir)`, and fails closed on corrupt or non-regular baseline files.

`parseFrozenWaivers` refuses glob wildcards (`*`, `?`, `[`, `]`), leading `/`, Windows drive letters, `..` traversal, NUL bytes, control characters, and empty or oversized (>300 character) reasons. Agent-authored files such as `.indaba-decisions/` or `supersedes:` lines are never read as waivers. Error messages, guard failure messages, and waived paths pass through `this.redact(...)` before reaching step outcomes or spans; file contents and waiver reasons are never emitted to spans. No HTTP calls were added.

## 5. Observability and honest numbers

Step spans record `indaba.guard.frozen.baseline_count` (exact count of baseline entries hashed before Attempt 1), `indaba.guard.frozen.violations` (exact count of unwaived violations), and `indaba.guard.frozen.waived` (JSON-encoded string array of baseline paths actually altered under an active waiver, omitted when empty so `SpanAttributeValue` remains `string | number | boolean`).

No token count, cost, or duration calculation was changed or invented. Unwaived failures report up to 20 deterministically sorted `<path> (modified | deleted | replaced)` lines (with `(+ N more)` beyond 20) followed by one actionable sentence instructing the agent to restore the files or ask the operator for an explicit waiver.

## 6. Dependencies and packaging

No runtime, optional, or dev dependency was added (`package.json` and `pnpm-lock.yaml` are unchanged). `specs/`, `examples/`, `.agents/`, and `.indaba/` remain excluded from published package tarballs by each package's `files` allowlist. `pnpm build` succeeded across all packages (including `@indaba/web`), and the built `indaba` CLI validated and explained `examples/feature-ratchet.workflow.ai.yml` cleanly.

## 7. Verification

All toolchain, end-to-end, and node gates were executed natively on **Windows (`win32`, Node 22, pnpm 9)** on 2026-12-19 and passed end to end; Linux (`ubuntu-latest`) and macOS (`macos-latest`) will be verified by GitHub Actions CI on the pull request.

Tests that fail without this change and catch regressions include `packages/core/test/guard-baseline.test.ts` (19 tests), `packages/engine/test/frozen-guard.test.ts` (5 tests), `packages/engine/test/frozen-engine.test.ts` (5 tests covering parser/validator/schema rules, Attempt-1 retry baseline protection, persisted resume reload and corrupt-file fail-closed handling, operator waivers, agent self-waiver rejection, wildcard waiver rejection, and span attributes), and `packages/cli/test/plan-explain.test.ts` (51 tests).

```text
$ pnpm qa
> biome check .
Checked 598 files in 495ms. No fixes applied. (0 errors)
> tsc -p tsconfig.json --noEmit && tsc -p packages/web/tsconfig.json
(0 errors)
> vitest run --coverage
 Test Files  259 passed (259)
      Tests  4895 passed | 5 skipped (4900)
   Duration  187.97s
All files | 96.56% Stmts | 91.84% Branch | 96.8% Funcs | 96.75% Lines

$ pnpm build && pnpm vitest run --config vitest.e2e.config.ts
 Test Files  17 passed | 1 skipped (18)
      Tests  52 passed | 1 skipped (53)
   Duration  118.32s

$ node scripts/validate-skills.mjs
All 23 skills validated successfully! (0 Security Threats / 0 Syntax Errors)

$ node scripts/sync-claude-skills.mjs --check
.claude/skills is in sync (23 skills)

$ node scripts/sync-agent-docs.mjs --check
AGENTS.md, GEMINI.md and the cycle file are in sync (4 tracks, 8 stages, 23 skills, 9 gates, 20 rules)

$ node scripts/check-workflow.mjs
workflow.ai.yml matches the repository

$ node scripts/security-audit.mjs --source
security audit: no findings (source, manifests, tsconfig, biome.json)

$ node scripts/build-site.mjs --check
site: every page of docs/ is on the site (32 in the navigation)

$ node --test scripts/*.test.mjs
# tests 136
# pass 135
# fail 0
# skipped 1

$ node packages/cli/dist/bin.js validate examples/feature-ratchet.workflow.ai.yml
feature-ratchet is valid (3 steps, 2 roles).

$ node packages/cli/dist/bin.js plan examples/feature-ratchet.workflow.ai.yml --explain
1. implement ...
   guards: frozen tests/specs/**, tests/fixtures/**, **/__snapshots__/**, vitest.config.ts, scripts/** [waive_from_input=frozen_waivers] [this step only] (declared)  <- file, line 53
   guards: diff_within_scope src/**, tests/specs/** (implied)  <- file, line 47
readiness: 6 ready, 0 to look at
```

## Known gaps

- **Interactive mid-run waiver rulings:** Deliberately out of scope for this slice (`spec.md` section 4); `GuardCheckContext.waivers` is already structured to accept engine-recorded rulings once `specs/ruling-channel` is implemented.
- **File-symlink test on Windows hosts without Developer Mode:** `packages/engine/test/frozen-guard.test.ts` skips creating a file symlink when Windows refuses unprivileged `symlink()`; Ubuntu and macOS CI runners exercise that assertion unconditionally.
- **Cross-OS verification:** Local verification ran on Windows only; Ubuntu and macOS test suites run in GitHub Actions CI before merging.

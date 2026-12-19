# Implementation plan: Frozen files guard and tamper-proof waivers (`frozen-guard`)

## 1. Boundary and module map

1. **`@indaba/core` (pure domain, zero `node:` imports):**
   - `packages/core/src/workflow/model.ts`: add `GuardType.Frozen = 'frozen'` and optional `readonly waiveFromInput?: string` on `GuardDefinition`.
   - `packages/core/src/extension/guard-baseline.ts` (new, re-exported from `packages/core/src/index.ts`):
     - `BaselineEntryKind`, `BaselineEntry`, `GuardBaseline`, `FrozenWaiver`, `GuardCheckContext`, `BaselineCapableGuard`, `isBaselineCapableGuard`;
     - `parseFrozenWaivers(raw: readonly string[])`: trims entries, splits at first `:`, normalizes `/` separators, rejects empty paths, leading `/`, `..` segments, NUL bytes, control characters, and glob wildcards (`*`, `?`, `[`), and requires a trimmed reason of 1 to 300 characters;
     - `diffFrozenBaseline(before, after, waivers?)`: pure lexicographical comparison returning `{ violations, waived }` where new keys in `after` are allowed, missing keys in `after` are `'deleted'`, kind mismatches are `'replaced'`, and SHA-256 mismatches are `'modified'`, filtering waived paths into `waived`;
     - `formatFrozenFailure(violations)`: deterministic message listing up to 20 `<path> (<change>)` lines, `(+ N more)` when above 20, and one actionable remediation sentence.
   - `packages/core/src/workflow/explain.ts`: add optional `readonly waiveFromInput?: string` on `ExplainedGuard` and populate it when `g.waiveFromInput !== undefined`. Leave `GapCode` untouched so exhaustive consumer switches do not break.

2. **`@indaba/engine` (filesystem hashing, persistence, parser, validator, executor):**
   - `packages/engine/src/guard/frozen-guard.ts` (new, exported from `packages/engine/src/index.ts`):
     - `FrozenGuard implements BaselineCapableGuard`: walks `workdir` with `lstat`, `realpath` and `readdir` (skipping `.git` and `.indaba`), rejects any glob or matched symlink escaping `realpath(workdir)`, matches relative paths with `matchesAny(guard.paths, relPath)` from `@indaba/core`, streams SHA-256 via `createReadStream` + `createHash('sha256')` up to `256 MiB` per file (and `100,000` visited entries max to prevent resource exhaustion), and implements `prepare`, `checkWithBaseline` (delegating to `diffFrozenBaseline`), and fail-closed `check`.
   - `packages/engine/src/guard/baseline-store.ts` (internal helper):
     - Persists and reloads `GuardBaseline` JSON atomically under `<projectDir>/.indaba/baselines/<safeTaskId>/<stepId>.<guardIndex>.json` (outside isolated worktrees, and ignored by `.indaba` exclusions in project runs). If a persisted file already exists for `(taskId, stepId, guardIndex)` (a retry or a resumed run), the engine loads and validates its JSON shape rather than re-running `prepare`, failing closed if the persisted file is unreadable or corrupt.
   - `packages/engine/src/guard/registry.ts`:
     - Register `new FrozenGuard()` in `GuardRegistry.withDefaults()`;
     - Add `prepare(definition, workdir): Promise<GuardBaseline | undefined>`;
     - Extend `check(definition, workdir, options?: { readonly baseline?: GuardBaseline; readonly context?: GuardCheckContext })` so calling `guards.check` routes `BaselineCapableGuard` with a baseline to `checkWithBaseline` while keeping recording test doubles (`explain-parity.test.ts`) working seamlessly.
   - `packages/engine/src/parser/parser.ts`, `validator.ts`, and `editor/schema.ts`:
     - Parse optional `waive_from_input` on a guard node (`guardNode.string('waive_from_input', false)`), mark it referenced in `interpolator.referenced` so `unusedInputs` does not warn when an input is used solely by `waive_from_input`, validate that `type: "frozen"` has non-empty `paths` that do not escape root (`..` traversal or NUL bytes), refuse `waive_from_input` on non-`frozen` guards unless a baseline guard supports it (specifically validate `waive_from_input` names a declared `text` or `path`? Wait: `spec.md` AC-10 specifies `text` input—either single multiline `text` or `text` with `list: true`! Let's check `inputs.ts`: in `workflow-inputs`, a list of `<path>: <reason>` strings is `type: text` with `list: true`, and a single text block is `type: text`! Supporting `input.type === 'text'` covers both `list: true` and scalar/multiline `text`!), and add `waive_from_input` to `GUARD` in `editor/schema.ts`.
   - `packages/engine/src/engine/step-executor.ts` and `workflow-engine.ts` (plus `resolution.ts`):
     - Capture or reload `StepGuardBaselines` (`ReadonlyMap<number, GuardBaseline>`) once before Attempt 1 in `WorkflowEngine.execute` (before calling `executor.run`), validate any `waive_from_input` values from `ResolvedInputs` via `parseFrozenWaivers` before calling any runner (failing fast on malformed waivers before spending tokens!), pass `{ guardBaselines, span }` into `executor.validate`, and record `indaba.guard.frozen.baseline_count`, `indaba.guard.frozen.violations`, and (when non-empty) `indaba.guard.frozen.waived` on the step's span. Pass the step's Attempt-1 `guardBaselines` into conflict `Resolver` so `executor.validate(step, landing)` during conflict resolution checks against the step's Attempt-1 baseline too!

3. **`indaba` CLI, documentation, example, and changelog:**
   - `packages/cli/src/plan-explain.ts`: render `waive_from_input=<name>` and `[this step only]` in `guardText` for `frozen` guards.
   - `examples/feature-ratchet.workflow.ai.yml`: runnable example workflow demonstrating `type: "frozen"` with `waive_from_input`.
   - `docs/workflow-format.md`: document `frozen` and `waive_from_input` in the Guards section with an example.
   - `CHANGELOG.md` and `specs/DEPENDENCY_MAP.md`: record the minor addition under `[Unreleased] -> Added` and mark `frozen-guard` implemented.

## 2. Stage 5 Analysis Audit

1. **Public signature / semver check:** `Guard` and `GapCode` gain no required or union-widening members; `BaselineCapableGuard` is optional; `GuardDefinition.waiveFromInput` and `ExplainedGuard.waiveFromInput` are optional; semver impact is `minor` (below 1.0).
2. **Core purity check:** `packages/core/src/extension/guard-baseline.ts` imports only relative `./index.js` and `../workflow/model.js` types—zero `node:` modules.
3. **Runtime dependency check:** Zero dependencies added.
4. **Security check:** Zero shell or git calls; `lstat` + `realpath` enforce workspace confinement; NUL bytes, `..` traversal, and wildcards in waivers are rejected; failure messages and waiver reasons pass through `this.redact`.
5. **Determinism check:** Lexicographical path sorting, zero wall-clock or random calls, Attempt-1 baseline preserved across retries and resumes.
6. **Resource bound check:** `256 MiB` per-file streaming SHA-256 cap, `100,000` directory-entry walk cap, `20`-path failure listing cap.

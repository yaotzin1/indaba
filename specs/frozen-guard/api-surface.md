# API surface contract: Frozen files guard and tamper-proof waivers (`frozen-guard`)

> **Provisional (stage 1).** Written alongside [`spec.md`](spec.md) so the public surface and plugin compatibility can be reviewed upfront. Becomes immutable during stage 6 once stage 3 approves it.

## Semver classification

**minor** (below 1.0).

Reasoning: `GuardType.Frozen`, `GuardDefinition.waiveFromInput`, `BaselineCapableGuard`, `FrozenGuard` and the `indaba.guard.frozen.*` span attributes are all additive. Existing workflows without `type: "frozen"` and existing plugins implementing `Guard` compile and behave identically (`Guard` itself gains no required member).

## Public symbols added

| Export (package, module) | Kind | Signature |
| :--- | :--- | :--- |
| `@indaba/core` (`workflow/model.ts`) | const member | `GuardType.Frozen: 'frozen'` |
| `@indaba/core` (`extension/guard-baseline.ts`) | type | `BaselineEntryKind = 'file' \| 'symlink'` |
| `@indaba/core` (`extension/guard-baseline.ts`) | interface | `BaselineEntry { readonly kind: BaselineEntryKind; readonly sha256: string }` |
| `@indaba/core` (`extension/guard-baseline.ts`) | interface | `GuardBaseline { readonly version: 1; readonly entries: Readonly<Record<string, BaselineEntry>> }` |
| `@indaba/core` (`extension/guard-baseline.ts`) | interface | `FrozenWaiver { readonly path: string; readonly reason: string }` |
| `@indaba/core` (`extension/guard-baseline.ts`) | interface | `GuardCheckContext { readonly waivers?: readonly FrozenWaiver[] }` |
| `@indaba/core` (`extension/guard-baseline.ts`) | interface | `BaselineCapableGuard extends Guard { prepare(guard: GuardDefinition, workdir: string): Promise<GuardBaseline>; checkWithBaseline(guard: GuardDefinition, workdir: string, baseline: GuardBaseline, context?: GuardCheckContext): Promise<GuardResult> }` |
| `@indaba/core` (`extension/guard-baseline.ts`) | function | `isBaselineCapableGuard(guard: Guard): guard is BaselineCapableGuard` |
| `@indaba/core` (`extension/guard-baseline.ts`) | function | `parseFrozenWaivers(raw: readonly string[]): { readonly waivers: readonly FrozenWaiver[] } \| { readonly errors: readonly string[] }` |
| `@indaba/core` (`extension/guard-baseline.ts`) | function | `diffFrozenBaseline(before: GuardBaseline, after: GuardBaseline, waivers?: readonly FrozenWaiver[]): { readonly violations: readonly { readonly path: string; readonly change: 'modified' \| 'deleted' \| 'replaced' }[]; readonly waived: readonly string[] }` |
| `@indaba/engine` (`guard/frozen-guard.ts`) | class | `FrozenGuard implements BaselineCapableGuard` (`readonly type = 'frozen'`, `readonly description: string`) |

## Public symbols changed

| Name | Before | After | Impact |
| :--- | :--- | :--- | :--- |
| `GuardDefinition` (`@indaba/core`) | `{ readonly type: GuardType; readonly paths: readonly string[] }` | gains optional `readonly waiveFromInput?: string` | additive optional property; existing literals without `waiveFromInput` remain valid under `exactOptionalPropertyTypes` |
| `GuardRegistry` (`@indaba/engine`) | `withDefaults()` registers `git_diff_empty` and `diff_within_scope`; `check(def, workdir)` | `withDefaults()` also registers `FrozenGuard`; gains `prepare(def, workdir): Promise<GuardBaseline \| undefined>` and `check(def, workdir, options?: { readonly baseline?: GuardBaseline; readonly context?: GuardCheckContext })` | additive optional parameter on `check` and new `prepare` method |

## Removed or deprecated

None.

## Workflow schema, CLI, events and attributes

| Surface | Name | Change |
| :--- | :--- | :--- |
| workflow `steps[*].guards[*].type` | `"frozen"` | added: hashes existing matched files before Attempt 1, allows new files, fails when any existing matched file is modified, deleted, moved or replaced |
| workflow `steps[*].guards[*].waive_from_input` | `<input name>` | added (optional, valid on `"frozen"`): names a `list` or `text` workflow input holding `<relative-path>: <reason>` waivers |
| `indaba schema` and `indaba catalog --json` | `guards` | lists `"frozen"` with its one-line description and schema field `waive_from_input` |
| `indaba plan --explain` / `--json` | step guards & gaps | shows `frozen` globs, `waive_from_input` origin, and informational notice `frozen_step_scoped` reminding authors that `frozen` guards only steps declaring it |
| step span | `indaba.guard.frozen.baseline_count` | added (`number`): count of existing files hashed before Attempt 1 |
| step span | `indaba.guard.frozen.waived` | added (`readonly string[]`, present when non-empty): workspace-relative paths whose modifications/deletions were permitted by an active waiver |
| step span | `indaba.guard.frozen.violations` | added (`number`): count of unwaived violations (`0` when the guard passes) |

## Defaults introduced or changed

| Option | Old default | New default |
| :--- | :--- | :--- |
| `waive_from_input` on `frozen` guard | (none) | absent (zero waivers permitted) |
| per-file hash size ceiling in `FrozenGuard` | (none) | `256 MiB` (matches `ReadBaseline`, fails closed above ceiling) |

## Checks

- [ ] Every type appearing in a new public signature (`BaselineEntryKind`, `BaselineEntry`, `GuardBaseline`, `FrozenWaiver`, `GuardCheckContext`, `BaselineCapableGuard`) is exported from `@indaba/core`
- [ ] `Guard` itself gains no required method, keeping third-party guard plugins compatible
- [ ] `@indaba/core` stays 100% pure (`parseFrozenWaivers` and `diffFrozenBaseline` take plain values and perform zero filesystem or `node:crypto` calls)
- [ ] `pnpm qa` (Biome, `tsc` strict, Vitest) passes with no suppression comment

# API surface contract: Iterative feature ratchet and bounded-context architecture (`spec-ratchet-epic`)

> **Provisional (stage 1, epic overview).** The binding contracts live in each feature's `api-surface.md`:
> [`frozen-guard/api-surface.md`](../frozen-guard/api-surface.md), [`path-ownership/api-surface.md`](../path-ownership/api-surface.md),
> [`step-fanout/api-surface.md`](../step-fanout/api-surface.md) and [`context-selection/api-surface.md`](../context-selection/api-surface.md).

## Semver classification

**minor** (below 1.0) across all constituent features.

Reasoning: every new workflow field (`waive_from_input`, `owners`, `for_each`, `context`), guard type (`frozen`), capability interface (`BaselineCapableGuard`), CLI flag and span attribute is optional and additive. Existing workflows and third-party `Guard` or `Runner` plugins continue to type-check and run unchanged.

## Public symbols added

None directly by the epic; each feature directory declares its own exports.

## Public symbols changed

None directly by the epic; see [`frozen-guard/api-surface.md`](../frozen-guard/api-surface.md), [`step-fanout/api-surface.md`](../step-fanout/api-surface.md) and [`context-selection/api-surface.md`](../context-selection/api-surface.md).

## Removed or deprecated

None.

## Workflow schema, CLI, events and attributes

| Surface | Feature | Summary of addition |
| :--- | :--- | :--- |
| guard type `frozen` and `waive_from_input` | [`frozen-guard`](../frozen-guard/spec.md) | Hash-based immutability ratchet for existing matched files, allowing new files and engine-verified waivers |
| top-level `owners` | [`path-ownership`](../path-ownership/spec.md) | Role ownership over shared paths and wire contracts |
| step `for_each` (`input_artifacts`, `permissions.fs.write` with `item.id`) | [`step-fanout`](../step-fanout/spec.md) | Per-item step expansion with tamper-proof `item.id` write and guard scopes |
| role and step `context`, `indaba.prompt.*_bytes` | [`context-selection`](../context-selection/spec.md) | Bounded artifact/section inlining for text runners, static-first prompt prefixes and prompt-byte telemetry |

## Defaults introduced or changed

None at the epic level; existing workflows behave identically when the new optional fields are omitted.

## Checks

- [ ] Every constituent feature keeps `@indaba/core` pure (zero dependencies, zero `node:` imports)
- [ ] Existing `Guard` plugins remain binary- and source-compatible (`BaselineCapableGuard` is an optional capability interface)
- [ ] `pnpm qa` and `node scripts/check-workflow.mjs` pass at every slice

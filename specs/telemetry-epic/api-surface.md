# API surface contract: telemetry-epic

> **Immutable during stage 6.** The epic has no code of its own; the contracts are in the four features.

## Semver classification

**minor** (provisional): every addition is new and optional. Confirmed per feature.

Reasoning: the epic adds views and exports; it changes no default, no workflow field and no existing option.

## Public symbols added

None by the epic itself. See [`telemetry-model`](../telemetry-model/api-surface.md),
[`telemetry-tui`](../telemetry-tui/api-surface.md), [`telemetry-web`](../telemetry-web/api-surface.md) and
[`telemetry-history`](../telemetry-history/api-surface.md).

## Workflow schema, CLI, events and attributes

| Surface | Name | Change |
| :--- | :--- | :--- |
| CLI | `indaba telemetry <run>` | new, `telemetry-history` |
| HTTP | `GET /api/v1/telemetry/history` | new, read-only, `telemetry-history` |
| Span attributes | `indaba.usage.cache_read_tokens`, `indaba.usage.cache_creation_tokens` | new and optional, `telemetry-model` (C-02) |

## Defaults introduced or changed

None.

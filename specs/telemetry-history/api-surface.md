# API surface contract: telemetry-history

> **Immutable during stage 6.** Nothing locks this file; it holds because agents hold it. An
> implementation that finds this wrong stops and returns to stage 3; it does not edit this file.

## Semver classification

**minor** (provisional): a new command and new exports, below 1.0. The export's JSON shape is a public contract from its first release.

## Public symbols added

| Export (package, module) | Kind | Signature |
| :--- | :--- | :--- |
| `@indaba/core` `TelemetrySummary`, `TelemetryHistory`, `TelemetryComparison` | interfaces | one run's totals; a list of them; the per-step difference of two runs |
| `@indaba/core` `compareTelemetry` | function | `(previous: TelemetryModel, current: TelemetryModel) => TelemetryComparison` |
| `@indaba/engine` `telemetryHistory` | function | `(options: { root: string; limit?: number; workflow?: string }) => Promise<TelemetryHistory>` |
| `@indaba/engine` `telemetryCsv`, `telemetryJson` | functions | `(model: TelemetryModel) => string` |

## Public symbols changed

None.

## Removed or deprecated

None.

## Workflow schema, CLI, events and attributes

| Surface | Name | Change |
| :--- | :--- | :--- |
| HTTP (`@indaba/server`) | `GET /api/v1/telemetry/history` with an optional `workflow` query | new, read-only, behind the same token as the other endpoints |
| CLI | `indaba telemetry [run]` with `--json`, `--csv`, `--out <file>`, `--workflow <name>` | new |
| Exit codes | 0 done, 1 run not found or unreadable, 2 usage | as the other commands |

## Defaults introduced or changed

None.

## Checks

- [ ] The functions of `@indaba/core` import no `node:` module; reading files stays in `@indaba/engine`.
- [ ] The JSON `schema` number is 1 and is documented in `docs/`.

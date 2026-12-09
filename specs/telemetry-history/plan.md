# Plan: telemetry-history

> Stage 3. Contract: [`api-surface.md`](api-surface.md). Needs `telemetry-model`, `telemetry-tui` and `telemetry-web`.
> Order: [`../telemetry-epic/plan.md`](../telemetry-epic/plan.md).

## Modules touched

| Package | Path | Change |
| :--- | :--- | :--- |
| core | `src/telemetry/compare.ts` (new) | `compareTelemetry(previous, current)`: per step, the difference of cost and tokens when the step is in both runs and both amounts are known; `onlyIn` lists for steps in one run; an unknown on either side gives an unknown difference |
| core | `src/web-contract/telemetry.ts` | `TelemetrySummary`, `TelemetryHistory`, `TelemetryComparison` types |
| engine | `src/trace/telemetry-history.ts` (new) | `telemetryHistory({ root, limit, workflow })`: lists runs through `TraceReader.listRuns`, then reads **one run at a time** with `readAll`, keeps its `TelemetrySummary` and drops its records before the next (AC-07); a run that cannot be read is listed as `unreadable` |
| engine | `src/trace/telemetry-export.ts` (new) | `telemetryJson` (with `schema: 1`) and `telemetryCsv` (RFC 4180 quoting; a cell starting `=`, `+`, `-`, `@`, tab or carriage return is quoted and prefixed with `'`, see the CSV guard below) |
| cli | `src/telemetry.ts` (new), `src/main.ts` | `indaba telemetry [run]` with `--json`, `--csv`, `--out <file>`, `--workflow <name>`, `--limit <n>`; the run argument as in `watch` (id, unique prefix, `latest`); usage errors exit 2 before any read |
| server | `src/server.ts` (and a new `src/telemetry.ts` beside `runs.ts`) | `GET /api/v1/telemetry/history?workflow=` returns `TelemetryHistory`, behind the token like the runs endpoints, with the same host and origin checks |
| tui | `src/telemetry-screen.ts`, `telemetry-state.ts` | a fifth panel, **History**, reading the engine function directly (the dashboard already reads trace files) |
| web | `src/telemetry/` | a **History** view: a table and bars per run, the chosen run marked, the comparison with the previous run per step; data from the new endpoint |

## Decisions in the plan

- **"Latest" and ids.** The same resolution `watch` uses (`isRunId`, a unique prefix, `latest`); no new rule.
- **Which runs.** `listRuns` newest first, then optionally only those with the same workflow name. A run with no workflow
  name is listed only when no workflow filter is given. `--limit` has a default set in T-03 from the measured time to
  read a run, recorded in this file.
- **Memory.** The existing `listRuns` already reads each run in full and keeps only its summary; the history follows that
  pattern, one run at a time, and a test with a generated large trace checks that the peak held is one run's records.
- **CSV guard.** Only text cells (a step, agent, model or participant name) can come from outside; a cell of that kind
  whose first character is `=`, `+`, `-`, `@`, a tab or a carriage return is written with a leading `'` and quoted, the
  guard the OWASP guidance gives. It is the one place the export alters a value, and `docs/` says so. Numeric cells
  are written as plain numbers and are never guarded (no figure here is negative).
- **`--out`.** A path inside the project, confined as every path (`application_security`), created with exclusive create
  so it never overwrites; without `--out` the output goes to standard output.
- **Endpoint.** Read-only, no body; the `workflow` query is a name checked against the same character rule the registry
  uses; an unknown one returns an empty history, not an error.

## Trade-offs

- **Engine function, not a server-only one.** The dashboard and the CLI have no server; the engine already owns the trace
  files.
- **History panel in both views**, rather than a separate command only: a person asks the question where the run is.
- **No cross-folder history** (C-04): it would need a registry of project folders, which does not exist.

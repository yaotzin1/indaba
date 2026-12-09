# Tasks: telemetry-history

> Stage 4. Core first, then the engine, the command and the server, the two views, documentation last. `[ ]` open, `[x]`
> done. One pull request, after `telemetry-model`, `telemetry-tui` and `telemetry-web` are merged.

- [ ] T-01 core: the history types and `compareTelemetry` (AC-03). Tests: a step in both runs gives a difference; a step
  in one is listed under `onlyIn`; an unknown amount on either side gives an unknown difference; equal runs give zero
  differences, not unknown.
- [ ] T-02 engine: `telemetryHistory` (AC-01, AC-07). Tests: runs in newest-first order; a workflow filter; an
  unreadable run is listed as unreadable and never skipped; a generated large set of traces holds one run's records at
  a time (measured by a counter in the test's reader, not by memory size).
- [ ] T-03 measure and set the default `--limit` from the time to read one run; record the result in `plan.md`.
- [ ] T-04 engine: `telemetryJson` and `telemetryCsv` (AC-05). Tests: the JSON has `schema: 1` and the model's field
  names; CSV quoting for commas, quotes and newlines; a name starting with each of `= + - @`, a tab and a carriage return
  is guarded; numbers are not; one row per call plus the header.
- [ ] T-05 cli: `indaba telemetry` (AC-04, AC-06). Tests: table, `--json` and `--csv` output; `latest`, an id and a
  prefix; a missing run exits 1 with the reason; a bad option exits 2 before a file is read; `--out` inside the project
  works, outside it is refused, an existing file is never overwritten; the help text lists the command.
- [ ] T-06 server: `GET /api/v1/telemetry/history` (AC-08). Tests: token required; the same host and origin checks as
  the runs endpoints; an unknown workflow gives an empty history; a bad `workflow` value is refused with the existing
  error shape.
- [ ] T-07 tui: the History panel (AC-02). Tests: a table and a bar per run, the chosen run marked, the comparison with
  the previous run; runs of other workflows are not mixed in; the 80-column layout.
- [ ] T-08 web: the History view (AC-02). Tests in happy-dom: the table and chart from a fixture history; the comparison;
  the same numbers as the CLI's `--json` for the same fixtures.
- [ ] T-09 docs: `docs/getting-started.md` (the command), `docs/terminal.md` and `docs/web-view.md` (the History panel),
  a place for the export's shape and the one altered value (CSV guard), `docs/playbook.md`, `docs/ai-playbook.md`,
  `README.md`, `CHANGELOG.md`, `docs/whats-new.md`, `specs/DEPENDENCY_MAP.md`; run `pnpm site` and `node scripts/sync-agent-docs.mjs --check`.
  Manual: the E-06 check of the epic's tasks.

# Specification: telemetry across runs, and export (`telemetry-history`)

> **Status**: Stages 1 and 2 done (2026-12-09; epic C-01 to C-06 confirmed). Stages 3 to 5 done (plan, tasks, analysis). No code.
> **Stage entry**: 1
> **Semver impact**: minor (provisional): a new command `indaba telemetry`, a history panel in both views.
> **Epic**: [`telemetry-epic`](../telemetry-epic/spec.md), feature `TEL-4`. **Needs**: [`telemetry-model`](../telemetry-model/spec.md);
> follows `telemetry-tui` and `telemetry-web`. **Builds on**: the run list (`RunSummary`) and the trace reader of `@indaba/engine`.

---

## 1. The problem

One run's telemetry answers "where did this run's money go". It cannot answer "is this workflow getting dearer", "did
the change to the prompt cut the tokens" or "which step grew since last week", and the numbers cannot leave Indaba
except as raw trace files.

## 2. User stories

- **US-01.** As a person who runs a workflow often, I see its runs side by side: cost, tokens, duration, outcome and
  retries per run, in order of time.
- **US-02.** As that person, I see this run against the previous run of the same workflow, per step (cost and token
  difference, and which step moved most).
- **US-03.** As that person, I export a run's telemetry as JSON or CSV with `indaba telemetry <run>`.
- **US-04.** As a script author, the export has a stated shape that does not change without a major.

## 3. Acceptance criteria

- [ ] AC-01 (US-01) An engine function builds a `TelemetryHistory` from the runs the project lists (C-04): one
  `TelemetrySummary` per run (the run's totals from `telemetryOf`), most recent first, bounded in count; a run whose trace
  cannot be read is listed as unreadable, never skipped silently.
- [ ] AC-02 (US-01) The dashboard and the web view show it as a **History** panel: a table and a bar per run, the chosen
  run marked. Runs of other workflows are not mixed in unless the person asks.
- [ ] AC-03 (US-02) The comparison with the previous run of the same workflow names the steps that exist in only one of
  them and gives differences only for steps in both; an unknown in either run gives an unknown difference.
- [ ] AC-04 (US-03) `indaba telemetry <run>` prints a table; `--json` prints the model of the run; `--csv` prints one row
  per call with a header row. A run id or `latest` is accepted; usage errors exit 2 before anything is read, a missing
  run exits 1 with the reason.
- [ ] AC-05 (US-04) The JSON carries a `schema` number and the field names are the model's; CSV quotes by the rules of
  RFC 4180 and never starts a cell with `=`, `+`, `-` or `@` unquoted (spreadsheet formula injection from an agent- or
  user-supplied name).
- [ ] AC-06 Nothing is written except to standard output, or to `--out <file>` inside the project (never over an existing
  file; the path confined as every other path). No secret, prompt or output text is in the export (epic AC-06).
- [ ] AC-08 The web view gets the history from the local server through one read-only, token-protected endpoint,
  like the runs list; the dashboard reads the files itself. The endpoint returns the same `TelemetryHistory`.
- [ ] AC-07 Reading many traces is bounded and does not hold them all in memory at once; the plan states the bound from
  measurement.

## 4. Non-goals

No cross-folder history, no database, no upload, no scheduled reports, no budget alerts.

## Artifacts not written

- `data-model.md`: the shapes are in `api-surface.md`.
- `events.md`: no span or event.
- `research.md`: no dependency.

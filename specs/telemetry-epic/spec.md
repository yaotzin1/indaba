# Specification: a rich telemetry view in the dashboard and the web view (`telemetry-epic`)

> **Status**: Stage 1 done (2026-12-09), stage 2 open: section 8 holds the questions for the maintainer. No code.
> **Stage entry**: 1
> **Semver impact**: minor (provisional; each feature confirms its own in its `api-surface.md`): new optional fields
> on the run view, new exports, new views, perhaps new span attributes. Below 1.0.
> **Builds on**: [`observability`](../observability/spec.md) (spans, tokens, cost), [`agent-reasoning`](../agent-reasoning/spec.md)
> (reasoning tokens), [`tui`](../tui/spec.md) (the run view), [`web-app`](../web-app/spec.md) (the Run screen and its cost
> table), [`message-rendering`](../message-rendering/spec.md) (rounds and participants on spans). All implemented.
> **Features**: `TEL-1` [`telemetry-model`](../telemetry-model/spec.md), `TEL-2` [`telemetry-tui`](../telemetry-tui/spec.md),
> `TEL-3` [`telemetry-web`](../telemetry-web/spec.md), `TEL-4` [`telemetry-history`](../telemetry-history/spec.md).

---

## 1. The problem

Indaba records what a run spends: every agent call's tokens (input, output, reasoning), cost, model, duration, step,
attempt and, in a debate, round and participant. What a person sees of it today is small:

1. **The dashboard shows one cost line per step** and a total. There is no view of tokens at all except in the plain
   output. Nothing shows how a run spends over time, which call was the expensive one, or what a retry cost.
2. **The web view has a cost table** (rows per step, a total) and nothing else. No chart, no tokens over time, no split
   by agent, model or round.
3. **Questions a person asks have no screen**: "Where did the money go?", "Which agent is slowest?", "How much did the
   retries cost?", "Is the third round worth its price?", "How much of the output was reasoning?", "How does this run
   compare with the last one of this workflow?".
4. **A run that is still working is the case that matters most**, and the figures arrive only when a call ends.

The aim is a telemetry view of its own, one switch away from the run, rich enough to answer those questions with
charts and tables, in the terminal and in the web view, from one shared set of numbers.

## 2. User stories

- **US-01.** As a person watching a run, one key (dashboard) or one tab (web view) switches the run to its telemetry
  view and back, without stopping or reloading the run, and the view keeps updating while the run works.
- **US-02.** As a person paying for a run, I see the totals at a glance: cost, input, output and reasoning tokens, calls,
  wall time and agent time, each marked `unknown` or `at least` when some calls reported nothing, never a zero that
  is not true.
- **US-03.** As a person asking where it went, I see the cost and the tokens split by step, by agent (runner and model),
  by debate round and by participant, as a table I can order and as a chart.
- **US-04.** As a person watching a run, I see consumption over the run's time: a cumulative cost and token curve, and a
  timeline of calls (one bar per call, placed by when it ran, sized by what it cost), so a slow or expensive call stands
  out and parallel steps are seen as parallel.
- **US-05.** As a person whose steps retry, I see what each attempt cost and the share of the run's cost that went on
  attempts that failed.
- **US-06.** As a person comparing runs, I see this run beside the earlier runs of the same workflow: cost, tokens and
  duration per run, and per step against the last run (`telemetry-history`).
- **US-07.** As a person reading a chart in a terminal with few colours, or with `NO_COLOR`, or as a screen reader user
  of the web view, every chart has a table that carries the same numbers, and no meaning depends on colour.
- **US-08.** As a person who wants the numbers elsewhere, I can export the telemetry of a run as JSON and as CSV from the
  CLI, without opening a view (`telemetry-history`).

## 3. Acceptance criteria

Epic level (each feature adds its own in its `spec.md`):

- [ ] AC-01 (US-01, US-02, US-03, US-04, US-05) One set of numbers. Every figure in the dashboard and the web view comes
  from one pure function in `@indaba/core` that reads the run view and returns the telemetry model
  (`telemetry-model`). Neither front end adds up a token or a price itself, so the two cannot disagree and the totals
  equal the totals the run view already shows.
- [ ] AC-02 (US-02) Honesty about missing data. A call with no reported cost or tokens is counted as unknown and never
  as zero; a sum over a mix is shown as `at least` with the count of unknown calls; a chart marks an unknown call with
  its own mark, not an empty bar. `execute_tool` (shell) calls cost nothing and are left out of cost and tokens, as the
  run view does today.
- [ ] AC-03 (US-01) Live. While a run works, the view updates as the run view updates. The model is recomputed from the
  run view without keeping the whole history twice, and what a long run can cost the view in memory and time is
  bounded (series are reduced to a fixed number of points; the number is set in the plan from measurement).
- [ ] AC-04 (US-07) Every chart has a table with the same numbers one key or one control away, and the dashboard works
  at 80 columns, with only the glyphs and styles the terminal-safe subset of `tui` allows.
- [ ] AC-05 Parity. The dashboard and the web view show the same views with the same names and the same numbers; the
  parity table of each feature says which control differs. `watch --plain` and the exit codes do not change.
- [ ] AC-06 Nothing reaches the telemetry that is not already in the trace. The view adds no secret, no prompt text and
  no agent output, and an agent-supplied name (model, participant, step) goes through the sanitizer of `tui` like
  every other text.
- [ ] AC-07 A trace written before this epic shows what it holds: the views that need a field it lacks (a round, a
  reasoning count) say `not recorded` for it and the rest works.
- [ ] AC-08 No price is invented. A price comes from the runner or from the pricing table, as today; the view never
  estimates a cost, and says where each price came from when a call's cost is open to the person (`runner reported` or
  `pricing table`).

## 4. Non-goals

- Not billing: the figures are what the runners and the pricing table report, not an invoice.
- No budget enforcement; that is [`step-budgets`](../step-budgets/spec.md), which may read this model later.
- No alerting or notifications, no remote metrics service, no change to the OpenTelemetry attributes beyond what a
  feature's `events.md` names.
- Nothing about plans, prices of Indaba or editions; this repository holds no such text (`specs/PRIVATE.md`).
- No editing of data: the views are read-only.

## 5. Ordering and the cut line

```mermaid
graph LR
    Epic(["TEL-EPIC: telemetry-epic"])
    M["TEL-1: telemetry-model"]
    T["TEL-2: telemetry-tui"]
    W["TEL-3: telemetry-web"]
    H["TEL-4: telemetry-history"]
    Epic --> M & T & W & H
    M --> T & W & H
    H -.-> ST["step-budgets (not started)"]
```

`TEL-1` ships first and alone changes nothing a person sees. `TEL-2` and `TEL-3` are independent of each other and each
ships alone; the first release of the epic is `TEL-1` plus whichever of them is ready. `TEL-4` follows both.

## 6. Rules of the epic

- **R-01 One model, two front ends.** A new figure is added to the model first, then drawn. A view that needs a figure the
  model lacks stops and returns to the model's spec.
- **R-02 No chart library in the terminal.** Terminal charts are drawn from the model by Indaba's own code with the
  glyphs of the `tui` safe subset (see `TEL-2`).
- **R-03 The web charts are drawn from the model as SVG by Indaba's own code, or by one pinned MIT-licensed library**;
  which, is question C-03. Any library follows the rule of the repository: open source, MIT-compatible, its whole tree
  checked and recorded in `research.md` before it is added.
- **R-04 Every feature carries a parity table** (dashboard, web view, `--plain`/CLI), like the epic `TUI-EPIC`.

## Artifacts not written

- `data-model.md`: the shapes are in `telemetry-model/api-surface.md`; the epic adds no value object of its own.
- `events.md`: the epic adds no span or event; a feature that does (`telemetry-model`, for cache tokens, if C-02 says so)
  names it in its own `events.md`.
- `research.md`: written by the feature that adds a dependency (`telemetry-web`, if C-03 says a library).
- `plan.md`: written for each feature at stages 3 and 4, after section 8 is answered.
- `tasks.md`: written for each feature at stages 3 and 4, after section 8 is answered.

## 8. Questions for the maintainer (stage 2)

| # | Question | Recommendation |
| :--- | :--- | :--- |
| C-01 | The numbers arrive when a call ends (Claude Code reports usage in its final message), so a live curve moves in steps, not smoothly. Accept that, or also read partial usage from a stream where a runner offers it? | Accept steps; add partial usage only for a runner that already streams it, as a later slice. |
| C-02 | Cache tokens (read and written) are not recorded today, so a Claude Code run's real cost split is invisible. Record them as new optional span attributes (`indaba.usage.cache_read_tokens`, `indaba.usage.cache_creation_tokens`), when a runner reports them? | Yes, as an optional addition in `TEL-1`; absent means `not recorded`. |
| C-03 | Web charts: hand-drawn SVG (no dependency, full control, more code) or one MIT-licensed library? | Hand-drawn SVG: the charts needed (line, stacked bar, timeline bars, heat strip) are simple and keep the bundle and the licence tree unchanged. |
| C-04 | History across runs reads the trace files of the project's `.indaba/`. How far back, and is a run from another folder included? | The runs the project already lists; no other folder. |
| C-05 | Export formats: JSON and CSV only, from `indaba report` or a new command? | A new `indaba telemetry <run>` command with `--json` and `--csv`; `report` stays what it is. |
| C-06 | Key and tab names. | Dashboard: a key not used by any view today, chosen in the plan; web view: a `Telemetry` tab on the Run screen, route `/runs/<id>/telemetry`. |

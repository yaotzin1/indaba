# Tasks: model-mismatch-notice

> Stage 4. Core first, then the engine, the front ends, and documentation last. Each task is checked by the tests named
> with it. `[ ]` open, `[x]` done.

- [x] T-01 core: `modelsDiffer` (AC-01, AC-02). Tests: `haiku` / `claude-haiku-5-5` match; `sonnet` / `claude-haiku-5-5`
  differ; `4.5` and `4-5` match; case ignored; either side undefined gives `false`; a requested name of only separators
  differs; `gpt-5` / `gpt-5-mini` match (the accepted miss, C-03).
- [x] T-02 core: `Tracer.ATTR_RESPONSE_MODEL`, `recordModels`, `recordUsage` without `ATTR_MODEL` (AC-03). Tests: each
  attribute set only when defined; usage priced from the model given; `ATTR_MODEL` untouched by `recordUsage`.
- [x] T-03 core: `RunnerView.requestedModel`, `modelNotices`, `formatModelNotice` (AC-01, AC-05). Tests: a notice per
  differing agent call in runner order; none for a shell call, a missing side, or matching names; the text with and
  without a participant.
- [x] T-04 engine: both models on the call span; the run view's `model` and `requestedModel` (AC-03). Tests: a call that
  asked for `haiku` and reported `claude-sonnet-5-5` carries both and is priced as Sonnet; a call with no model asked has
  no request attribute; a call with nothing reported keeps the old reading; an older trace reads as before with no
  `requestedModel`; the step outcome is unchanged (AC-06).
- [x] T-05 engine: the `engine.model` log record (AC-04, AC-05). Tests: written once for a differing call, at `info`,
  with the four fields; not written otherwise; control characters in a model name are not in the record unescaped.
- [x] T-06 cli: the terminal line for `run` and `quick` at every verbosity (AC-04). Tests: the line for a differing call;
  none for a matching one; a hostile model name printed made printable.
- [x] T-07 server, tui, web: `requestedModel` through the server; the marked notice in the dashboard and the step panel,
  under the header or above the output (AC-04). Tests: TUI single call and debate (no separate `NO_COLOR` or ASCII test: the notice's only mark is
  the ASCII `!`, and its colour is the tone every row has); web in happy-dom, single call and debate.
- [x] T-08 docs: `workflow-format.md` (AC-07), `terminal.md`, `web-view.md`, `upgrading.md`, `CHANGELOG.md`,
  `DEPENDENCY_MAP.md`; `node scripts/build-site.mjs --check`. Manual: one `indaba quick --agent claude-code:haiku` call at
  `read` shows the notice in the terminal (about $0.05).

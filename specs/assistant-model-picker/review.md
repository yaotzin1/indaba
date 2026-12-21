# Self-review: assistant-model-picker

> **Status**: self-review and independent review done, 2026-12-21

Two Indaba reviews (`claude-code`, security and correctness) rejected the first version; their findings were fixed and a
third Indaba step approved the result. The design questions were settled by an Indaba council (spec, section 8).

## 1. Boundary and layering

The list of choices, the model name check and the editing of the profiles file are pure functions of `@indaba/engine`.
`PATH` and environment are read only in `indaba`. `@indaba/core` gains shapes and no import.

## 2. Determinism and failure isolation

Detection is asked at each listing and start and has no clock or randomness. A choice that disappeared is refused. The
random name of the temporary file is made in `indaba`.

## 3. Public surface and semver

Optional fields, a new CLI subcommand and new exports: minor. The panel is no longer off without `assistant.yml`, a changed
default that the CHANGELOG labels as breaking.

## 4. Security

The review found that a program planted in a served project could be started although detection skipped it, which the
assistant already allowed for profiles of the file. The model is now started with a `PATH` without the served projects.
`agy` is given deny rules for the run; its web search could not be stopped, so the person is told. A later Indaba review
of this part rejected it for a missing `execute_url` rule, two places without the web search notice, no test of the notice
and a documentation overstatement; all five were fixed, and the fixes were not reviewed again.
Ids from the page are checked against a fresh detection, a model name cannot be read as an option, and no key is read for
detection. `assistant.yml` is written only after a confirmation on a terminal.

## 5. Observability and honest numbers

No span or attribute is new. The command logs a count.

## 6. Dependencies and packaging

No dependency is added.

## 7. Verification

```
pnpm qa
 Test Files  297 passed (297)
      Tests  5489 passed | 6 skipped (5495)
All files          |   96.02 |    91.22 |   96.54 |   96.22 |                   

node scripts/check-workflow.mjs
passed
```

Live, in Chrome, with no `assistant.yml`: the panel offered `claude` and `agy` and listed the other agents as not
offered, and a request got a proposal from each. The `claude` run had the plan-mode fix of pull request #262.

## Known gaps

- The interactive questions of `indaba settings assistant` were tested with streams and not on a real terminal.
- No OpenRouter or OpenAI-compatible endpoint was called.
- The deny rules of `agy` were tried once each, with 1.6.1 on Windows. The MCP rule was not exercised, and a later version
  of `agy` may add a tool they do not name.
- With a planted program in each of two served roots and none elsewhere, `claude` is listed and fails to start.
- A dangling `assistant.yml` link is replaced by a file.

# Review: model-mismatch-notice

> Stage 8, against `.agents/rules/review.md`. Written 2026-12-08 by the implementing agent; an independent review is
> still to be done on the pull request.

## Stages run

1 Specify, 2 Clarify (C-01 to C-04 confirmed by the maintainer; C-04 after an `indaba quick` debate), 3 Plan
(`api-surface.md`, `events.md`, `plan.md`), 4 Tasks, 5 Analyze (`plan.md` section 5), 6 Implement, 7 Verify, 8 this file.
One stage-3 correction: AC-04's log level is `info`, not `warn` (`plan.md` section 2).

## The seven dimensions

1. **Boundary and layering.** The comparison and the notice text are pure, in `@indaba/core` (`observability/models.ts`,
   `text/model-notice.ts`), with no `node:` import. The engine records and logs; the CLI, the dashboard and the web view
   only show. The dashboard takes the functions through `@indaba/engine`, as it may only import the engine; the web view
   imports core values, which its layers test allows. No concrete runner is named outside the CLI.
2. **Determinism and failure isolation.** No clock, randomness or environment in the new logic. A notice never changes a
   step's outcome, a retry or an exit code (AC-06: the step-executor test checks the outcome). The new rule "Agent tools
   are used as they are" is kept: no flag, mode, model or setting of a tool is changed; Indaba only reports.
3. **Public surface and semver.** Classified in `api-surface.md`: `gen_ai.request.model` changes meaning and
   `Tracer.recordUsage` no longer sets it, so the change is breaking, released as a minor below 1.0 and labelled in
   `CHANGELOG.md` and `docs/upgrading.md`. The rest is additive (`RunnerView.requestedModel` is optional).
4. **Security.** Both model names are untrusted: the terminal line goes through `oneLine` (escape sequences, controls
   and line breaks removed; tested with a hostile name and step id), the log record through the existing `plain` filter
   (tested), the server cleans `requestedModel` like `model`, the dashboard through `safe`, and the web view as React
   text. Neither name reaches a path, a shell or a URL. No secret is involved.
5. **Observability.** Names from the OpenTelemetry GenAI conventions (`gen_ai.request.model`, `gen_ai.response.model`);
   cost still priced as the model that ran, never invented. Both attributes are now recorded with or without token
   usage. An older trace reads as before.
6. **Performance.** One comparison per finished call and one per runner in a view; the number of runners in a view is
   already bounded. No new buffering.
7. **Tests.** 20 new tests over core, engine, CLI, dashboard and web, plus updated assertions where the attribute's
   meaning changed. `pnpm qa`: 4,473 passed, 5 skipped, coverage 96.89 / 92.52 / 96.93 / 97.11 (statements, branches,
   functions, lines), run with `VITEST_MAX_WORKERS=6` (at the default worker count, parallel git tests timed out on this
   machine under load, different ones each time; the four failing files passed alone).

## Manual check

`indaba quick "Reply with the single word ok." --agent claude-code:haiku` on 2026-12-08 printed
`quick_2b30d4fa: asked for haiku; claude-code ran claude-sonnet-5-5` under the step. The dashboard and the web view were
not looked at with a live run; their tests render the notice.

## Not done

- No separate `NO_COLOR` or ASCII test for the dashboard notice (its only mark is the ASCII `!`).
- The 20,000-token budget of Antigravity's always-on rules is recorded in `workflow.ai.yml` and not enforced.

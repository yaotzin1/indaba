# Plan: reply check

## Modules touched

| File | Change |
| :--- | :--- |
| `core/src/support/json-reply.ts` (new), `core/src/index.ts` | `checkJsonReply`: fence, size, object, keys, and a small scanner for the error position |
| `core/src/extension/index.ts`, `guard-baseline.ts`, `workflow/model.ts`, `explain.ts` | the optional members |
| `engine/src/guard/reply-is-json-guard.ts` (new), `registry.ts` | the built-in; the registry passes the context to `check` |
| `engine/src/parser/parser.ts`, `validator.ts`, `editor/schema.ts` (and `document.ts` if it lists guard fields) | `keys` and the load rules |
| `engine/src/engine/outcome.ts`, `step-executor.ts`, `workflow-engine.ts` | a successful outcome carries the reply; `validate` receives it; the file is written |
| `cli/src/plan-explain.ts` | the keys in the guard line |
| `examples/review/pull-request-team.workflow.ai.yml` | last, after a run shows the guard works |
| `docs/workflow-format.md`, `docs/extending.md`, `docs/cookbook-review.md`, `CHANGELOG.md`, `specs/DEPENDENCY_MAP.md` | with the change |

## Where the behaviour lives

The rule "is this reply acceptable" is pure and in core. The engine owns the reply between the call and the check,
and the only file write. The guard is a thin adapter, so a plugin could write the same one.

`validate` is told either the reply or that there is none to check (conflict resolution, owner calls). The second is
an explicit argument, so that forgetting to pass a reply on a new path fails the step instead of skipping the check.

## Trade-offs taken

- **A guard rather than `reply: { format: json }` on the step.** The field would read better and could later tell the
  agent the format. It loses on old versions, which ignore it (C-01).
- **Our own error position.** It costs a scanner to test. Node's message quotes the reply and differs between
  versions, and for some errors it gives no position.
- **A retry pays for the whole call.** A cheaper "repair this JSON" call would be a second model call inside the
  check, and it could change the findings.
- **`JSON.parse` keeps the last of two equal keys.** This is not treated as an error.

## Risks

| Risk | Mitigation |
| :--- | :--- |
| the scanner and `JSON.parse` disagree | `JSON.parse` alone decides; the scanner only locates, and a missing position is omitted |
| reply files accumulate | only steps that opt in, at most 1 MiB checked each; `.indaba/` is the person's to clear |
| redaction alters a stored reply | the check runs on the unredacted text; the docs say the file is redacted |

## Test order

1. The real case: `{"findings":[{"line":1}},{"line":2}],"rejected":[]}` fails with a position and no excerpt.
2. Fence, surrounding text, array, empty, too large, missing keys, hostile strings built from fragments.
3. Parser rules, then an engine run with a fake runner: retry, feedback, saved files, no change without the guard.

## Out of scope for this change

The note-by-note cross-check (C-07) and any schema language.

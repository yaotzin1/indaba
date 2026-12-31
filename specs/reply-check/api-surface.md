# API surface contract: reply check

> **Immutable during stage 6.** An implementation that finds this wrong stops and returns to stage 3.

## Semver classification

**major** (below 1.0 it takes the next minor and says so)

Reasoning: `workflow.ai.yml`, rule `api-surface-classified`, classes a new workflow field (`guards[].keys`), span
attribute (`indaba.reply.path`) and union member as a major. Nothing existing breaks: every change is additive and
optional, a guard written against `check(guard, workdir)` still type-checks and runs, and a workflow without
`reply_is_json` behaves as before. The draft the maintainer approved said "minor"; the independent review corrected it
on 2026-12-31. The next version number is the same either way.

## Public symbols added

| Export (package, module) | Kind | Signature |
| :--- | :--- | :--- |
| `@indaba/core` `checkJsonReply` | function | `(reply: string, keys: readonly string[]) => JsonReplyCheck` |
| `@indaba/core` `JsonReplyCheck` | type | `{ readonly ok: true; readonly json: string } \| { readonly ok: false; readonly reason: string }` |
| `@indaba/core` `MAX_JSON_REPLY_CHARS` | const | `1048576` |

`json` is the object's own text, trimmed and without a fence. `reason` is a fixed sentence plus positions, one
offending character (printed as `U+XXXX` when not printable) or key names from the workflow.

The guard class `ReplyIsJsonGuard` lives in `@indaba/engine/src/guard` and is registered by
`GuardRegistry.withDefaults()`, as the other built-ins are.

## Public symbols changed

| Name | Before | After | Impact |
| :--- | :--- | :--- | :--- |
| `Guard.check` | `(guard, workdir)` | `(guard, workdir, context?: GuardCheckContext)` | none for existing guards |
| `Guard` | | `readonly readsReply?: boolean` | the guard needs the step's reply; drives the load rules |
| `GuardCheckContext` | `waivers?` | `waivers?`, `reply?: string` | additive |
| `GuardDefinition` | `type`, `paths`, `waiveFromInput?` | `keys?: readonly string[]` | additive |
| `GuardType` | three members | adds `ReplyIsJson: 'reply_is_json'` | the type of a guard is open |
| `ExplainedGuard` | | `keys?: readonly string[]` | additive |
| `GuardRegistry` | | `readsReply(type: string): boolean` | additive |

`@indaba/engine` also gains `StepExecutor.validate(step, workdir, baseline?, guardBaselines?, span?, reply?: ReplyUnderCheck)`,
the exported type `ReplyUnderCheck` (`{ text: string | undefined; keep(form: 'json' | 'txt', content: string): Promise<void> } | 'not_checked'`),
`ReplyIsJsonGuard`, and `StepOutcome.replied(reply)` with `StepOutcome.reply?`. All are additive; a `validate` call without
`reply` behaves as before unless the step has a reply guard, which then fails.

## Removed or deprecated

None.

## Workflow schema, CLI, events and attributes

```yaml
guards:
  - type: "reply_is_json"
    keys: ["findings", "rejected"]   # optional; non-empty strings
on_failure: { action: "retry_step", target: "verify", max_retries: 1 }
```

| Surface | Name | Change |
| :--- | :--- | :--- |
| guard type | `reply_is_json` | new |
| workflow field | `guards[].keys` | new, optional; other guards ignore it, as they ignore unknown keys today; in the editor schema |
| load errors | reply guard on a shell, debate or `write_file` step, with `board.post`, or with `paths`; bad `keys` | new |
| CLI | `plan --explain` | `guards: reply_is_json keys findings, rejected (declared)` |
| span attribute | `indaba.reply.path` | new, on the step span of a step with a reply guard: the saved file, project-relative |
| files | `.indaba/replies/<trace id>/<step id>.<attempt>.json` (passed, no fence) or `.txt` (failed, as replied) | new |

The guard fails with `Guard reply_is_json failed: <reason>`. When it receives no reply it fails.

## Defaults introduced or changed

| Option | Old default | New default |
| :--- | :--- | :--- |
| `keys` | not applicable | none required |

## Checks

- [x] Every type appearing in a new public signature is itself public
- [x] Implementations are not exported for subclassing; the extension point is an interface
- [x] Collections are typed precisely and read-only where they are not mutated
- [x] `pnpm qa` passes with no suppression comment

# API surface contract: prompt-on-stdin

## Semver classification

**minor**

Reasoning: two optional members are added to exported types; nothing is removed, renamed or narrowed. The `claude`
process's argument vector no longer holds the prompt, which only a test that inspects the arguments can observe.

## Public symbols added

| Export (package, module) | Kind | Signature |
| :--- | :--- | :--- |
| `@indaba/runners`, `ProcessSpec` | optional field | `readonly input?: string`: written to the child's standard input as UTF-8, then closed; a spec with input runs on pipes |
| `@indaba/runners`, `PreparedCommand` | optional constructor parameter and field | `new PreparedCommand(command, temporaryFiles?, temporaryDirectories?, input?: string)` |

## Public symbols changed

| Name | Before | After | Impact |
| :--- | :--- | :--- | :--- |
| `ClaudeRunner` command line | `claude -p <prompt> ...` | `claude -p ...`, the prompt on standard input | none for a workflow; an embedder's spawner now receives `input` |
| `AntigravityRunner` command line | `agy [--mode ...] [--model m] -p <prompt>` | `agy [--mode ...] [--model m] --input-format stream-json --output-format stream-json -p=`, the prompt on standard input | none for a workflow; the call now reports the tokens `agy` prints and a status `ERROR` is a failure (addendum 2026-12-11) |

## Removed or deprecated

None.

## Workflow schema, CLI, events and attributes

None.

## Defaults introduced or changed

None.

## Checks

- [x] Every type appearing in a new public signature is itself public
- [x] Collections are typed precisely and read-only where they are not mutated
- [x] `pnpm qa` passes with no suppression comment

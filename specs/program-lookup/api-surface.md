# API surface contract: which program a name means

> **Immutable during stage 6.** Nothing locks this file; it holds because agents hold it.

## Semver classification

**major** (below 1.0 the next minor, labelled breaking).

Reasoning: no signature changes, but a run can start another program, or none, where it started one before.

## Public symbols added

None. The lookup is internal to `@indaba/engine` and `@indaba/runners`, and no export index names it.

## Public symbols changed

| Name | Before | After | Impact |
| :--- | :--- | :--- | :--- |
| `BASELINE_ENV_NAMES` (`@indaba/runners`) | without it | holds `NODEFAULTCURRENTDIRECTORYINEXEPATH` | a child receives the variable when the host has it |

## Removed or deprecated

None.

## Workflow schema, CLI, events and attributes

None.

## Defaults introduced or changed

| Option | Old default | New default |
| :--- | :--- | :--- |
| where a program named without a folder is found | the operating system's search | the folders `PATH` names in full, outside the project |
| `cmd.exe` | the first on the search | the one in the Windows system folder |
| the folder an `acp` `claude` or `codex` preset starts in | the step's working directory | an empty folder under `~/.indaba` |
| the name a program receives for itself, outside Windows | the name as written | the path it was found at |
| `PATH` of those two presets | the host's | the host's without the project's entries |
| `PATH` of an agent program or protocol agent | the host's | without entries not written in full and the project's `node_modules/.bin`; outside Windows never empty |

## Checks

- [x] Every type appearing in a new public signature is itself public: no new public signature
- [x] Implementations are not exported for subclassing
- [x] Collections are typed precisely and read-only where they are not mutated
- [x] `pnpm qa` passes with no suppression comment

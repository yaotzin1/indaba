# API surface: quick run

> **Status**: provisional, stage 1. Not a contract until the clarifications in `spec.md` are confirmed and stage 3 has
> written the signatures.

## Command line

| Command | Options |
| :--- | :--- |
| `indaba quick <goal>` | `--agent <runner>[:<model>]` (required, repeatable), `--goal-file <path>`, `--file <path>` (repeatable), `--permissions <level>`, `--plan`, `--save <file>`, and the run options that apply (`--workdir`, `--timeout`, `--tui`, `-v`, `--plugin`, `--allow-full-access`) |

Exit codes as `indaba run`; 2 for a usage error.

## Exports, workflow fields, events and span attributes

No workflow field. The core function and anything recorded about a quick run are to be written at stage 3.

## Semver classification

Minor: a new command.

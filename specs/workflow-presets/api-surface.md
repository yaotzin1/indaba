# API surface: Workflow presets

> **Status**: Draft. Nothing here is decided until section 8 of [`spec.md`](spec.md) is confirmed.

## CLI

| Surface | Change |
| :--- | :--- |
| `indaba init` | new command |
| `indaba init --from <url>` | new option |
| `--sha256 <hash>` | new option, valid only with `--from` |

The names of the options that choose a preset and a target name are not decided.

## Workflow file

`engine` is a new optional top-level string that holds a version range. The JSON Schema, the form editor and
`docs/workflow-format.md` have to learn it.

## Exports

The exports of `@indaba/core` and `@indaba/engine` are decided at stage 3.

## Semver

The draft classifies the change as a minor below 1.0, because it adds a command and an optional field and changes no default.
The maintainer should confirm this, since the rule `api-surface-classified` calls a change of the workflow file schema a major.
Below 1.0 both readings give the next minor.

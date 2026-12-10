# API surface contract: harness-epic

> **Immutable during stage 6.** The epic has no code in the packages; the contracts are the generated files and the checks.

## Semver classification

**none** for the npm packages: no export, option, field, event or attribute changes. The development workflow changes.

## Surfaces

| Surface | Name | Change |
| :--- | :--- | :--- |
| `workflow.ai.yml` | an `id` on each `architecture.rules` entry | `H-1` |
| Generated file | `AGENTS.md` (an index, one line per rule) | `H-2` |
| Deleted file | `.agents/rules/workflow_rules.md` | `H-2` (C-04) |
| Generated blocks | `<!-- rule:id -->` in topic rules | `H-3` |
| Script output | `check-workflow.mjs` prints bytes per agent | `H-4` |
| Generated files | `specs/<name>/DIGEST.md` | `H-5` |

## Defaults introduced or changed

None for a consumer.

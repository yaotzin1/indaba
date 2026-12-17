# Plan: work-graph-index

## Modules touched

| File | Change |
| :--- | :--- |
| `packages/core/src/work-graph/model.ts` | the model, the grouping rules and the queries, pure |
| `packages/engine/src/work-graph/history.ts` | `git log` into commit records |
| `packages/engine/src/work-graph/cache.ts` | the cache under `.indaba/graph/` |
| `packages/engine/src/workspace/git.ts` | optional byte limit and added variables |
| `packages/cli/src/graph.ts`, `main.ts` | the `graph` command |

## Where the behaviour lives

Every decision about features and links is in the pure domain. The engine only reads git and the cache. The command only
chooses and prints.

## Trade-offs taken

- A partial clone is always refused. Allowing one depends on the git version honouring `GIT_NO_LAZY_FETCH`, which was
  not verified.
- A merge commit that brought commits in adds no file change, so a change made only while resolving a merge is not seen.
- The whole history is held in memory and in one JSON file. The bound is 20,000 commits and 64 MiB of `git log`.

## Risks

| Risk | Mitigation |
| :--- | :--- |
| a repository's configuration starts a program | every git command goes through one function with safe settings; a test sets `core.fsmonitor` |
| the cache is forged | ignored when git tracks it, validated, and never read through a link |

## Out of scope for this change

The picture, the replay, runs and costs, and renaming or merging features by hand.

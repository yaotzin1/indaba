# Self-review: work-graph-index

> **Status**: written by the implementing agent; no independent review of the code yet.

## 1. Boundary and layering
The model is in `@indaba/core` with no import. The architecture and layers tests pass.

## 2. Determinism and failure isolation
The graph depends only on the records. Ties break by name. A cache that cannot be written leaves a warning and an answer.

## 3. Public surface and semver
Minor: a new command and new exports. `Git.run` gains optional settings.

## 4. Security
A test found that the first version of the cache ran `git ls-files` without the safe settings, so `core.fsmonitor` of
the repository ran. Every git command of the work graph now goes through `runSafely`.

## 5. Observability and honest numbers
No model is called. Guessed features are labelled with their rule. Truncated and shallow history is said.

## 6. Dependencies and packaging
None added.

## 7. Verification
The commit hook runs `pnpm qa` and the node gates; CI runs them on three systems.

## Known gaps
- On this repository 55 of 223 commits are `unsorted`, and the strongest file pairs are dominated by `CHANGELOG.md`.
  Files that nearly every change touches may need to be weighed down before the picture is drawn.
- The bound of 20,000 commits is not measured (T-06).

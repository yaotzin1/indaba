# Self-review: work-graph-feature-rules

> **Status**: slice 1 was reviewed by reading the combined code on 2026-12-18. **No gate, build or test has run**, so
> T-05 is open and the slice is not done.

## 1. Boundary and layering
`auto-layout.ts` is in `@indaba/core` and imports only types, from relative modules. It reads no clock, randomness or
environment, and the package does not export it. The server makes no new git call. The core architecture test was read
and not run.

## 2. Determinism and failure isolation
`detectLayout` reads only the commit records, breaks example ties by name and sorts `moduleFolders` by folder.
`workGraphBetween` reuses the whole history's `grouping` and `moduleFolders`.

## 3. Public surface and semver
The change is major (the next minor below 1.0). The types, exports, `--json` shapes and `CONTRACT_VERSION` `'1.8.0'`
in the code agree with `api-surface.md`, and `CHANGELOG.md` records them. A search of `packages`, `docs` and `scripts`
found no remaining `1.7.0`.

## 4. Security
The server passes `grouping.examples` through `sanitize`, `indaba graph` passes them through `shown()`, the page
validates `grouping` in `isWorkGraph` and renders the names as React text, and slice 1 writes no new file.

## 5. Observability and honest numbers
The change adds no span and calls no model. `layout` memberships are marked as guessed, and the grouping sentence
prints the counts computed from the history read.

## 6. Dependencies and packaging
The slice adds no dependency. The packed install and the audit were not run.

## 7. Verification

The run's gate failed twice on `pnpm qa`, and the run then stopped because a retry tried to change `vitest.config.ts`,
which was outside its scope. The saved patch was applied to a branch and checked on Windows:

- The build, strict `tsc`, Biome and the four node gates passed.
- Vitest without coverage reported 4744 passed, 5 skipped and 1 failed. The failure was a 30-second timeout in
  `parallel-resolution.test.ts`, and that file passed all 13 tests when run alone.
- On this repository `Auto` reported 7 packages holding 317 of 341 files, with 64 commits left `unsorted`.
- On a second library it reported 9 source folders holding 193 of 327 files, with 46 commits left `unsorted`.
  The fixed rules had left 12, because `release` commits no longer form a feature.

**Not run:** `pnpm e2e`, `pnpm smoke`, the web view in a browser and the monolith of the complaint.

## 8. Slices 2 and 3 (2026-12-18)

T-07 was written and joined with slice 3 in one Graph screen. **No gate, build or test has run on it**, because the
session was not permitted to run Biome, `tsc` or `pnpm qa`. The code and its tests were checked by reading only.

- Core stays pure and unchanged by T-07. Tags are read through `runSafely`, at most 10000.
- The settings file is the only new write, and the header text of the web view now says so.
- Repository names in the panel are React text, and the terminal passes them through `shown()`.
- With one package or folder, the contract's sentence reads `1 package, such as core, hold …`, which is ungrammatical.
  It was kept as written in `api-surface.md`.

## Known gaps
- The thresholds and name lists were tried on two repositories only.
- The detection limits of `plan.md` remain in force and are documented in `docs/work-graph.md`.

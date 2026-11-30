# Tasks: which program a name means

## Infrastructure

- [x] **T-01** The lookup in the engine and the runners, used by git and both spawners. (AC-01, AC-03, AC-04)
- [x] **T-02** The programs of Windows by full path; the browser opener elsewhere starts in `/`. (AC-03)
- [x] **T-03** The project's `PATH` entries are passed over. (AC-02)
- [x] **T-04** The empty folder of an `npx` preset. (AC-05)
- [x] **T-05** The variable passes to child processes. (AC-06)
- [x] **T-06** The readiness probe counts the same folders. (AC-07)
- [x] **T-11** The narrower `PATH` of agents. (AC-09, AC-10)

## Tests

- [x] **T-07** Each behaviour has a test that failed first, with harmless stand-in programs.
- [x] **T-08** A real `claude` call through the preset from the empty folder. `codex` was not run.

## Documentation

- [x] **T-09** `docs/getting-started.md`, `docs/workflow-format.md`, both playbooks, `CHANGELOG.md`,
  `specs/DEPENDENCY_MAP.md`.
- [ ] **T-10** With the release: the security note of `CHANGELOG.md` and the advisory.

## Stage 7: Verification

- [x] `pnpm qa` and the node gates, output in `review.md`.
- [ ] CI on Linux and macOS.

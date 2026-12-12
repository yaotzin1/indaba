# Tasks: quick run

> Stage 4. Test first in every task.

## Slice 1: read means read (first pull request)

- [x] **T-01** `@indaba/engine`: a level written on a debate step reaches every participant's runner request; role and
  `defaults` blocks still do not. Recorded on the participant's span. (AC-14)
- [x] **T-02** `@indaba/engine`: `checkPermissions`, the full-access list and the run bounds cover a debate step with a
  written level; a runner that cannot hold it is refused before anything starts. (AC-14)
- [x] **T-03** `@indaba/core`: `plan --explain` shows the level of a debate step; the parity test covers it.
- [x] **T-04** `@indaba/engine`: the fingerprint of the working tree, with its bound; a step at `read` fails only for a
  change made during it; a declared guard is unchanged. (AC-15)
- [x] **T-05** `@indaba/engine`, `indaba`: outside a git repository a `read` step runs, and `plan` and the start of the run
  say nothing checks the result. (AC-15)
- [x] **T-06** documents (`workflow-format`, both playbooks), `CHANGELOG.md` with the breaking label.
- [x] **T-17** `@indaba/engine`: a debate participant that was refused a permission and gave no reply fails with a
  fixed reason. Documents and changelog. (AC-17)

## Slice 2: the builder (second pull request)

- [x] **T-07** `@indaba/core`: `parseQuickAgent` and `quickWorkflow` with their structured problems. (AC-01, AC-02, AC-09,
  AC-10, AC-16), with `acp_agent` (C-10 revised). The files of AC-11 are listed here; that they are inside the project
  and exist is checked by the command (T-10)
- ~~**T-08**~~ Dropped on 2026-12-04 (C-10 revised): no runner needs the marker since `specs/acp-model-choice`.
- [x] **T-09** `@indaba/engine`: `quickWorkflowText`; its output parses and round-trips for hostile goals, models and
  paths. (AC-04, AC-07)

## Slice 3: the command (third pull request)

- [x] **T-10** `indaba`: `indaba quick`, its options, usage errors and exit codes; no file is read. (AC-01, AC-03, AC-08,
  AC-09, AC-11)
- [x] **T-11** `indaba`: the preview with the goal, the models, the folder, the commit and the uncommitted changes;
  `--plan` starts nothing. (AC-06, AC-12)
- [x] **T-12** `indaba`: `--save`, which refuses an existing file and writes what runs. (AC-07)
- [x] **T-13** `indaba`: the run itself through the path of `run`, with `--tui`, and the transcript path afterwards.
  (AC-04, AC-05, AC-13)
- [x] **T-14** an end-to-end test of the built command with a shell-free fake runner plugin.
- [x] **T-15** documents, `CHANGELOG.md`, `specs/DEPENDENCY_MAP.md`, `review.md`.
- [x] **T-16** by hand, with the maintainer's agreement: one debate with the real command-line agents at `read`.

## Slice 4: the reply is printed

- [x] **T-17** `indaba`: redacted, line-buffered printing of streamed output, with a test. (AC-19)
- [x] **T-18** `indaba`: a one-agent quick run streams its output by default, with tests. (AC-18)
- [x] **T-19** documents, `CHANGELOG.md`, `review.md`.


# Tasks: single-file-write

> **Status**: Not started. Each task lands with its tests.

## Core

- [ ] **T1.** `WriteFileSpec` and `StepDefinition.writeFile` (AC-01).
- [ ] **T2.** `TaskPacket` validation: version, fields, limits (AC-01).
- [ ] **T3.** `parseFileReply`: markers, CRLF, one optional final newline, inner markers (AC-05).
- [ ] **T4.** The failure tail of 4000 UTF-8 bytes and the fixed retry lines (AC-12, AC-13).
- [ ] **T5.** `RunResult.truncated` (AC-06).

## Runners

- [ ] **T6.** `finish_reason: length` sets `truncated`, also through wrapper runners (AC-06).

## Engine

- [ ] **T7.** Parse and validate `write_file`: permissions, tool-free runner, refused fields (AC-01, AC-03, AC-04).
- [ ] **T8.** Read the packet and check its hash and the redactor (AC-02).
- [ ] **T9.** Path checks: confinement, symlink, `.git`, `.isk/`, ratchet lock, `frozen` (AC-04, AC-08, AC-14).
- [ ] **T10.** The atomic writer and the stale check, for new and existing files (AC-07, AC-09).
- [ ] **T11.** The executor branch from packet to write (AC-02, AC-03, AC-05, AC-06).
- [ ] **T12.** The retry reset forwards the failure (AC-10, AC-13); a parallel run asks no intent (AC-15).
- [ ] **T13.** Span attributes (AC-11).

## CLI, documents and closure

- [ ] **T14.** `plan --explain` and the editor schema show `write_file`.
- [ ] **T15.** An end-to-end test with a fake text runner: compile, write, a failing test, a recompile and a pass.
- [ ] **T16.** Documents, the example workflow, `CHANGELOG.md`, `DEPENDENCY_MAP.md`.
- [ ] **T17.** `pnpm qa`, `pnpm e2e`, `pnpm smoke`, the node gates and `review.md`.

# Tasks: single-file-write

> **Status**: Done. Each task landed with its tests.

## Core

- [x] **T1.** `WriteFileSpec` and `StepDefinition.writeFile` (AC-01).
- [x] **T2.** `TaskPacket` validation: version, fields, limits (AC-01).
- [x] **T3.** `parseFileReply`: markers, CRLF, one optional final newline, inner markers (AC-05).
- [x] **T4.** The failure tail of 4000 UTF-8 bytes and the fixed retry lines (AC-12, AC-13).
- [x] **T5.** `RunResult.truncated` (AC-06).

## Runners

- [x] **T6.** `finish_reason: length` sets `truncated`, also through wrapper runners (AC-06).

## Engine

- [x] **T7.** Parse and validate `write_file`: permissions, tool-free runner, refused fields (AC-01, AC-03, AC-04).
- [x] **T8.** Read the packet and check its hash and the redactor (AC-02).
- [x] **T9.** Path checks: confinement, symlink, `.git`, `.isk/`, ratchet lock, `frozen` (AC-04, AC-08, AC-14).
- [x] **T10.** The atomic writer and the stale check, for new and existing files (AC-07, AC-09).
- [x] **T11.** The executor branch from packet to write (AC-02, AC-03, AC-05, AC-06).
- [x] **T12.** The retry reset forwards the failure (AC-10, AC-13); a parallel run asks no intent (AC-15).
- [x] **T13.** Span attributes (AC-11).

## CLI, documents and closure

- [x] **T14.** `plan --explain` and the editor schema show `write_file`.
- [x] **T15.** An end-to-end test with a fake text runner: compile, write, a failing test, a recompile and a pass.
- [x] **T16.** Documents, the example workflow, `CHANGELOG.md`, `DEPENDENCY_MAP.md`.
- [x] **T17.** `pnpm qa`, `pnpm e2e`, `pnpm smoke`, the node gates and `review.md`.

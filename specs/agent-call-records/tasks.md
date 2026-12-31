# Tasks: agent call records

Each task is written test first and is checkable on its own.

- [x] T-01. `core`: add the types, the constant and the three `RunResult` fields, and export them. (AC-05, AC-06)
- [x] T-02. `engine`: `CallRecordWriter` for replies: order, cut, notice, run allowance, failures and logging. (AC-01
  to AC-04, AC-09, AC-10)
- [x] T-03. `engine`: the writer for tool records: field bounds, relative and outside paths, valid JSONL when cut, zero
  calls. (AC-05 to AC-09)
- [x] T-04. `engine`: `StepExecutor.invoke` records before the span ends, with a thrown runner, a fallback chain, a
  debate and a `write_file` step covered. (AC-01, AC-12, AC-13)
- [x] T-05. `runners`: Claude Code extraction, `partial` for a skipped line or a missing result. (AC-05, AC-07, AC-11)
- [x] T-06. `runners`: observe Antigravity's other read and search tools in a scratch folder, then extract them, with
  `outputUnreadable` for raw lines. (AC-05, AC-07, AC-11)
- [x] T-07. `runners`: ACP extraction, merged by `toolCallId`, with served reads, against a fake agent. (AC-05 to AC-07)
- [x] T-08. `runners`: confirm that the terminal runners and the OpenAI-compatible runner record `unknown`. (AC-06)
- [x] T-09. `cli`: wire the writer in `createEngine`, and add an end-to-end test. (AC-01, AC-13)
- [x] T-10. Documentation: the docs page about traces, `README.md`, both playbooks, `CHANGELOG.md`,
  `specs/DEPENDENCY_MAP.md` and the site build. State what is unverified and what redaction cannot catch.
- [x] T-11. Verify with `pnpm qa`, `pnpm e2e` and the node gates, run a real Indaba debate and read its records, then
  write `review.md`.

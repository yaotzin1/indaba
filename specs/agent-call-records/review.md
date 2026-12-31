# Self-review: agent call records

> **Status**: reviewed by the author on 2026-12-31

## 1. Boundary and layering

`packages/core` gains types and one constant and imports nothing new. The writer is in `engine`, the extraction is in
`runners`, and only the command line composes them. The engine depends on the `CallRecorder` interface.

## 2. Determinism and failure isolation

No decision reads a clock, randomness or the environment. The recorder never rejects, and a failure to write or redact
is logged once per run. No runner adds a flag or changes a command line. The run allowance is held in memory, so a
resumed process starts a new one. With parallel steps, completion order decides which calls are left out.

## 3. Public surface and semver

Minor (`api-surface.md`). Exports, three optional `RunResult` fields, `StepExecutorOptions.callRecords` and span
attributes are new. One effect is visible to a consumer's own scripts: `.indaba/traces` now holds a folder per run
beside the files. Four tests of this repository assumed otherwise and were updated, and the changelog says so.

## 4. Security

File names come only from ids that pass the hexadecimal check, and files are created exclusively. A reported path is
compared lexically and never opened. Text is stripped of control sequences, then redacted, then cut. Logs hold fixed
sentences, the trace id and an error's class. Redaction knows only the values it is given, so a secret an agent read
from a file can appear in a reply or a command; `docs/cli.md` says this.

## 5. Observability and honest numbers

`indaba.tools.report` keeps `unknown` apart from a count of zero, and `partial` apart from both. `docs/cli.md` says what
was not observed against a real tool: `agy` tools other than `read_file` and `run_command`, and every ACP agent.

## 6. Dependencies and packaging

No dependency is added. The new files are under `packages/*/src` of packages that are already published.

## 7. Verification

Run on Windows with Node 22. macOS and Linux run only in CI.

```
pnpm qa    Test Files 327 passed (327); Tests 5951 passed | 7 skipped (5958)
           All files  statements 95.94  branches 90.91  functions 96.18  lines 96.18
pnpm e2e   Test Files 18 passed | 1 skipped (19); Tests 53 passed | 1 skipped (54)
```

A real run of a `claude-code` and `antigravity` debate (trace `ae3d2b72524ef64fbfdc0359da3b1e7a`) wrote a reply file and a
tool file for each of its three calls. Claude Code's record held one read with its returned range and four searches.
Antigravity's held a read and a shell command. The debate itself ended `participant_failed`, because `agy` denied a
command at the level `read` and gave no answer; both denied commands are recorded with the outcome `error`, and both
replies are empty. That failure is the tool's behaviour in headless plan mode and is not changed here.

The packed-install smoke test and the dependency audit were not run locally.

## Review of the diff through Indaba

After the pull request was opened, three reviewers and a verifier read the source and documentation diff (trace
`c0e8e07fc2ef0ce23eafa250578dd6cc`). The verifier confirmed 19 findings and rejected 4 as duplicates. A change was made
for each of the 19, with tests for most of them, and they were not reviewed a second time. `pnpm e2e` then passed with
54 tests and 1 skipped.

## Known gaps

- `agy` 1.6.5 did not offer `grep_search`, `find_by_name` or `list_dir` to a headless run, so their parameter names are
  assumed. Observe them when a version offers them.
- No ACP agent was run.
- Nothing deletes old records. Add retention when the folder's size is reported as a problem.

# API surface: resume safety

All additions are optional. Two changes of behaviour are breaking, which below 1.0 takes the next minor.

## Behaviour (breaking)

- An `on_failure` retry no longer resets a completed descendant of the target that is off the path to the failed step.
- `indaba resume` refuses unsealed records, including every run recorded before this change.

## `@indaba/core`

- `ResumeRefusalCode` gains `records_unverified` (a new union member).
- `ResumePlan` gains `restoredFiles?: readonly string[]` and
  `retryReruns?: readonly { failing: string; target: string; steps: readonly string[] }[]`.

## `@indaba/engine`

- `RunSealer { seal(content): string; matches(content, seal): boolean }` and `hmacSealer(key)`.
- `WorkflowEngineOptions.sealer?`, `AssessResumeInput.sealer?` and `AssessResumeInput.trustRecords?`.
- `readResumeSource(projectDir, runId, sealer?)`; `ResumeSource.verified?`, and `RecordedBaseline.sha256?`.

## CLI

- `indaba resume --trust-records`.

## Events and records

- The reason of a step reset by a retry becomes `retry of <failed>: it failed and sends the work back to <target>` when the target is another step; a
  step that retries itself keeps `retry of <step>`.
- A new event `indaba.step.kept` on the root span (`indaba.step.id`, `indaba.retry.failed_step`).
- A new file `.indaba/runs/<traceId>/seal.json`: `{ "version": 1, "seal": "<64 hex>" }`.
- The sealed facts also hold the real path of the project and whether every change of the run was kept.
- `changesBetween` diffs with `--no-renames --src-prefix=a/ --dst-prefix=b/`, whatever the git settings of the person are.
- `ResumePlan.restoredFiles` is read with `git apply --numstat`; a patch git cannot read is `landing_does_not_apply`.
- `seal.json` is `{ version: 1, seal, artifacts }`; `ResumeSource.changedArtifacts?`, `ResumePlan.resumedBefore?`, and the
  file `.indaba/runs/<traceId>/resumed.txt`, one run id per line.

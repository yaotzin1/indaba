# Self-review: Resume a failed or escalated run

> **Status**: self-reviewed on 2026-12-31 for release R1 (engine, trace, `indaba resume`). R2 (T-17 to T-19) is not
> implemented. A second review by an AI agent on 2027-01-01 found three defects,
> each reproduced and then fixed with a test: a resume changed bytes of files that are not UTF-8, a change to a role of a
> step that had not run was refused, and a guard added to the stopping step could not be satisfied. No person has reviewed
> the change. Stages 6, 7 and 8 were run for R1.

## Defect history

| Found by | Defect | State |
| :--- | :--- | :--- |
| AI review, 2027-01-01 | A resume changed bytes of files that are not UTF-8 | Fixed with a test |
| AI review, 2027-01-01 | A change to a role of a step that had not run was refused | Fixed with a test |
| AI review, 2027-01-01 | A guard added to the stopping step could not be satisfied | Fixed with a test |
| AI gap analysis | A run whose workspace could not be recorded was resumed without the reused steps' changes (AC-04) | Fixed with a test |
| AI gap analysis | A step that never started in a resumed run lost its first guard baseline at the next resume (AC-14) | Fixed with a test |
| AI gap analysis | `landings.json` and the `landings` folder were read, and landings written, through links out of the project (AC-22) | Fixed with a test |
| AI gap analysis | The refusals `landing_missing` and `landing_damaged` did not name the step | Fixed with a test |
| AI gap analysis | `workflow_invalid` did not carry the validation problems | Fixed with a test |

The last five defects were found by an Indaba debate and fixed by an Indaba build, whose agent could not execute
commands and whose gate escalated on one unsorted import. A later session sorted the import, corrected two of the new
tests and ran the checks on 2027-01-01 on Windows. `pnpm lint` and `pnpm typecheck` exited 0, and
`vitest run --coverage --testTimeout=240000` reported 6043 passed and 9 skipped, with 95.84% of statements, 90.88% of
branches, 96.19% of functions and 96.06% of lines. The longer timeout was needed because tests timed out at the default
on a loaded machine. The node gates and the 140 script self-tests passed. No person has reviewed these changes. Section 7
describes the code as it was before them.

## 1. Boundary and layering

The types, limits and the digest comparison are in `@indaba/core`, which gains no `node:` import. Reading records,
computing digests, writing landings and restoring a worktree are in `@indaba/engine`. The command is in `indaba`. The
architecture and layers tests pass.

## 2. Determinism and failure isolation

The comparison is pure and follows the order of the file. Recording a landing never throws into a run, and a failed
recording marks the run as not resumable. A refusal that arises while the worktree is rebuilt removes the worktree before
any trace is opened. Retry counters and feedback start empty in the resumed run.

## 3. Public surface and semver

The change is a major, which below 1.0 takes the next minor: a command, `run --source-path`, new exports and new span
attributes. `api-surface.md`, `events.md`, `data-model.md` and AC-14 were amended after the second review (stage 3), and they need the
maintainer's eye. A run records what a resume needs only when a caller gives `RunOptions.source`, so a program that embeds
the engine without it makes runs that cannot be resumed.

## 4. Security

A run id is checked before a path is built, the recorded workflow path must stay inside the project, a landing may only
have the name made from its number and step, and each patch is checked against its SHA-256. A test shows that a text
input does not appear in the trace files. The security audit reports no findings. The SHA-256 detects damage and does
not stop a person who can write `.indaba/`, who can rewrite both a patch and its record.

## 5. Observability and honest numbers

The new run names the original, a reused step has a status record and no span, and it therefore adds no cost and no
attempt. No number is estimated.

## 6. Dependencies and packaging

No dependency is added.

## 7. Verification

`pnpm qa` exited 0:

```
 Test Files  334 passed (334)
      Tests  6019 passed | 9 skipped (6028)
Statements   : 95.75% ( 26988/28184 )
Branches     : 90.77% ( 21913/24140 )
Functions    : 96.04% ( 5975/6221 )
Lines        : 95.98% ( 25709/26783 )
```

`pnpm e2e` exited 0 with 55 tests passed, and the script self-tests reported 140 passed and 0 failed.
`node scripts/check-workflow.mjs` exited 0, as did the skill validation, both sync checks, the security audit and the
site check. `pnpm mutation` and `pnpm smoke` were not run.

## Known gaps

- No test covers `resume --tui` or a resume of a debate.
- The acceptance criteria in `spec.md` stay unticked, because they were not checked one by one.
- The links to a single file (`landings.json`, a patch) are tested only where the platform lets a test create them, which
  excludes Windows.
- A guard baseline is not copied into the resumed run's folder, so deleting the baselines of an older run makes the step
  fail closed in a later resume.
- A problem of an invalid workflow is listed with its first line only, so a YAML error does not show the quoted source.
- Inputs are asked for before the run is assessed, so a person can type them and then be refused.
- Folders of runs that did not complete stay until a person removes them, and each resume copies the landings (C-07).
- T-10: none of the 20 shipped workflows has an isolated step that writes an output under `.indaba/`, and none expands its
  graph. Files under `.indaba/` in a worktree are still not restored.
- The keys of an MCP server's environment are part of the header digest and their values are not.
- `changedSteps` lists only steps that ran, because a step that never ran has no recorded digest.
- `resume --check` writes a log file, as every command does.
- The size of a landing in real runs is not measured, so the limits are starting values.
- Section 8 of `spec.md` was followed as proposed and still awaits the maintainer.

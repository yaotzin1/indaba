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

## Release R2 (the server and the contract, 2027-01-02)

R2 adds the offer and the resource to `indaba ui`, the contract types and `CONTRACT_VERSION` `1.14.0`. It changes
`api-surface.md` where the code had to differ from it (optional `RunControl` members, `--source-path` on `resume`, the
child's command line, `bad_request` and `resume_in_progress`, and the content of `use`). It relies on the proposals C-01
to C-05, C-08, C-10 and C-11 of the spec. It also fixes a gap of R1: a run started from the page recorded its temporary
copy as the workflow file, so it could not be resumed.

### Security review

A separate AI agent reviewed the diff on 2027-01-02 without editing it. No person has reviewed the change.

| Finding | Severity | State |
| :--- | :--- | :--- |
| A retry in a resumed run resets the target and every step that depends on it, reused steps included, and the resume did not list all of them | High | The page's confirmation now lists them, with a test. **The engine still runs them again, which contradicts AC-18 and also applies to `indaba resume`, whose line about reused steps is then wrong.** C-02 says that a retry takes the normal route, so the maintainer has to decide |
| A step id shaped like a credential was redacted before the summary of use was built, so the step ran without being listed | High | Fixed with a test: redaction applies to answers only |
| The roles that own paths were missing from the summary of use | Medium | Fixed with a test |
| A landing patch of any size was read into memory before it was refused, and repeated `GET` requests did the work in parallel | Medium | Fixed: the size is checked first (with a test), and one offer per run is made at a time. The offer is still not cached |
| One run could be resumed twice at the same time | Medium | Fixed for one server, with a test. A terminal and a second server are not covered |
| The restored files are checked only against digests kept inside the project, and no confirmation lists them. A planted `.indaba/` folder can therefore change a file that a confirmed command calls | Medium | Addressed by `specs/resume-safety` (#305): the records are sealed with a key outside the project, the server verifies the seal, and the plan lists the restored files. The merge of that change into R2 was not reviewed by a separate agent |
| The acknowledgement of a re-run covers only the stopping step, is not bound to the content hash, and shows redacted and shortened commands | Low | Open (AC-19 and C-03) |
| The child does not check the copy against the confirmed hash, as for a start | Low | Open |

The review found the `Host` and `Origin` checks, the shape checks, the argument array, the path handling and the
concurrency limit sound.

### Verification of R2

These ran on Linux with Node 22 after the fixes above. `pnpm install` and `node scripts/install-hooks.mjs` exited 0, and
`pnpm qa` exited 0:

```
 Test Files  338 passed (338)
      Tests  6087 passed | 8 skipped (6095)
Statements   : 95.86% ( 27320/28498 )
Branches     : 90.89% ( 22194/24418 )
Functions    : 96.16% ( 6039/6280 )
Lines        : 96.08% ( 26018/27077 )
```

`pnpm e2e` exited 0 with 55 tests passed, and the script self-tests reported 140 passed and 0 failed. The skill
validation, both sync checks, `check-workflow`, the security audit and the site check exited 0. Windows and macOS were
not run here.

### Known gaps of R2

- `landing_does_not_apply` reaches the page only as a failed start.
- `GET /api/v1/runs/{id}` assesses the run on every request, which reads and hashes its landings and starts git. The cost
  was not measured.
- A run that the page started before this change records its copy, so it has to be resumed with
  `indaba resume <run-id> <file>`.
- AC-19, AC-21, AC-22 and AC-25 stay unticked, because parts of them belong to the page or were not checked one by one.
- `pnpm mutation` and `pnpm smoke` were not run.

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

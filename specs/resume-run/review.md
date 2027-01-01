# Self-review: Resume a failed or escalated run

> **Status**: self-reviewed on 2026-12-31 for release R1 (engine, trace, `indaba resume`). R2 (T-17 to T-19) is not
> implemented. A second review by an AI agent on 2027-01-01 found three defects,
> each reproduced and then fixed with a test: a resume changed bytes of files that are not UTF-8, a change to a role of a
> step that had not run was refused, and a guard added to the stopping step could not be satisfied. No person has reviewed
> the change. Stages 6, 7 and 8 were run for R1.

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
- `RunRecording.start` does not mark a run incomplete when a custom `WorkspaceManager` returns a workspace that cannot be
  recorded, so a resume of such a run would lack the reused steps' files.
- Inputs are asked for before the run is assessed, so a person can type them and then be refused.
- Folders of runs that did not complete stay until a person removes them, and each resume copies the landings (C-07).
- T-10: none of the 20 shipped workflows has an isolated step that writes an output under `.indaba/`, and none expands its
  graph. Files under `.indaba/` in a worktree are still not restored.
- The keys of an MCP server's environment are part of the header digest and their values are not.
- `changedSteps` lists only steps that ran, because a step that never ran has no recorded digest.
- `resume --check` writes a log file, as every command does.
- The size of a landing in real runs is not measured, so the limits are starting values.
- Section 8 of `spec.md` was followed as proposed and still awaits the maintainer.

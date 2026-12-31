# Self-review: Resume a failed or escalated run

> **Status**: self-reviewed on 2026-12-31 for release R1 (engine, trace, `indaba resume`). R2 (T-17 to T-19) is not
> implemented. No second reviewer has read the change. Stages 6, 7 and 8 were run for R1.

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
attributes. Two items differ from `api-surface.md` and `events.md` and need the maintainer's eye:

- `RunOptions` gains `source` beside `resume`. A run records what a resume needs only when a caller gives `source`, so a
  program that embeds the engine without it makes runs that cannot be resumed.
- The root span of a resumed run also carries `indaba.run.resume.digests`, because reused steps have no span of their own
  and a second resume needs their digests.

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
 Test Files  332 passed (332)
      Tests  6000 passed | 9 skipped (6009)
Statements   : 95.66% ( 26941/28161 )
Branches     : 90.68% ( 21879/24126 )
Functions    : 95.99% ( 5966/6215 )
Lines        : 95.9% ( 25664/26761 )
```

`pnpm e2e` exited 0 with 55 tests passed, and the script self-tests reported 140 passed and 0 failed.
`node scripts/check-workflow.mjs` exited 0, as did the skill validation, both sync checks, the security audit and the
site check. `pnpm mutation` and `pnpm smoke` were not run.

## Known gaps

- The new code is covered less than the rest: `engine/src/resume` has 82.08% of statements and 77.82% of branches. The
  floor of the repository applies to the whole and passes.
- No test covers `resume --tui`, a resume of a debate or of parallel steps, or a failing disk during recording.
- Tests of the refusals `base_commit_missing`, `landing_does_not_apply`, `landing_too_large`, `expanded_graph`,
  `run_cancelled` and `run_not_ended` through the command are not written.
- T-10: none of the 20 shipped workflows has an isolated step that writes an output under `.indaba/`, and none expands its
  graph. Files under `.indaba/` in a worktree are still not restored.
- The keys of an MCP server's environment are part of the header digest and their values are not.
- A landing is computed from snapshots of the run worktree rather than from the diff that `land()` applies.
- `changedSteps` lists only steps that ran, because a step that never ran has no recorded digest.
- `resume --check` writes a log file, as every command does.
- The size of a landing in real runs is not measured, so the limits are starting values.
- Section 8 of `spec.md` was followed as proposed and still awaits the maintainer.

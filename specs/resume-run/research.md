# Research: Resume a failed or escalated run

> Options considered for the one hard decision, how the state of the run worktree comes back, and for three smaller ones.
> Nothing was measured; every claim below is from reading the code on 2026-12-22 or is labelled a judgement.

## 1. How the run worktree's state is restored

**Facts.** The run worktree is created from `HEAD` by `GitWorktreeManager.create` (`git worktree add --detach <path> HEAD`) when
the first isolated step needs it. Steps run in forks of it; a finished step's change is computed by `diff()` and applied by
`land()`. `WorkflowEngine.run` destroys the run worktree on every ending. The step-stall checkpoint (`checkpoint()`) records
`{ head, tree, refs }`, where `tree` is a tree object written by `git write-tree` in the worktree's private index.

| Option | What it is | For | Against |
| :--- | :--- | :--- | :--- |
| **A. Patch files per landing** (chosen) | Write the binary diff `land()` already has to `.indaba/runs/<traceId>/landings/`; replay in order onto a new worktree at the recorded base | No reliance on git object lifetime; plain files a person can read; the data is already computed; no refs touched | Disk use grows with the size of the changes; file content sits in `.indaba/` and needs care (AC-26); a replay can fail to apply |
| B. Keep the checkpoint's tree objects alive with private refs | `refs/indaba/runs/<traceId>/<step>` pointing at a commit of the tree | Compact (git deduplicates); exact tree | Adds refs to the person's repository (the engine already guards branches and tags against tampering and a new namespace is a new surface); objects are lost if the refs are pruned or the repository is re-cloned; harder to inspect |
| C. Rely on `artifacts.patch` | Use the declared patch file | Nothing to build | Only workflows that declare it; it is overwritten after every step, so it holds the last state and nothing in between; it does not tell which step produced which change |
| D. Keep the worktree after a failure | Skip `destroy()` for a failed or escalated run | Exact state, including `.indaba/` files; this is what `step-budgets` designs for a cap stop | A kept worktree per failed run is a disk and clean-up burden; it changes the teardown that every run has today; a worktree can be edited by hand between the failure and the resume, so its state is not what the run left; it does not survive a second checkout |
| E. Re-run the reused steps | Run everything again | Simple | It is the thing the feature exists to avoid |

**Chosen: A.** D remains available later for a run that stopped for another reason (C-01). The judgement behind A is that
restoring from what the engine already computed is the smallest change that makes the restore deterministic.

## 2. Which steps are "reused"

Considered: reuse every `COMPLETED` step and run the rest (chosen), or let the person pick any earlier step to resume from.
The second turns the feature into "run from step N" and asks the engine to decide what to throw away; it is a different
feature (`single-step-run`, and a possible follow-up). The stopping step is also the only point where the recorded state is
guaranteed consistent, because everything before it completed and everything after it never started (parallel steps that were
running when the run halted are not `COMPLETED` and run again).

## 3. Whether a changed workflow is refused

Considered: refuse any change of the file's SHA-256, accept any change, or compare per step (chosen). The first stops the
commonest use, fixing the failing step. The second can combine a reused result with a definition that would have produced a
different one. The per-step digest costs one attribute per step and keeps the person's freedom where it is safe. A change
in a role, a default or an artifact path alters the digests of the steps that use it, so a change that matters reaches the
refusal; the header digest catches what is not in any step.

## 4. How the two runs are linked

Considered: an OpenTelemetry span link, an attribute (chosen), or a new index file. I found no link support in the tracer
contract, so a span link is a change to a core contract for one feature. An attribute on the root span is read by the
existing reader without a change, survives a copy of the trace folder and needs no file of its own. The list of runs a
run was continued by (`resumedBy`) is computed by the reader from the other runs' attributes, bounded to the runs listed.

## 5. Where inputs come from

Considered: store the text values (privacy: `workflow-inputs` C-10 refused it), refuse any resume of a workflow with text
inputs (too strict for a form that is common), or require the person to supply them again and check the digest (chosen).
The digest makes "the same inputs" checkable without storing them.

## What I could not establish

- The real size of a landing in a typical run; `MAX_LANDING_BYTES` is a starting value.
- Whether a `.indaba/` file in a worktree is needed by a later step in any shipped example; the limit is stated, not
  measured (T-10 checks the examples).
- How `RunBoard.replay` behaves with a marker for carried-over records (T-07).

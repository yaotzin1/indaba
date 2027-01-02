# Resume safety: what a retry runs again, and whether a run's records can be trusted

> **Status**: Implemented and merged in #305; not released. The maintainer approved the two decisions
> on 2027-01-02.

## 1. Why

A security review of `specs/resume-run` found two problems that exist without the page.

1. An `on_failure` retry reset the target **and every step that depends on it**. A completed side branch, such as a deploy
   that had nothing to do with the failure, ran a second time. After a resume this contradicted `resume-run` AC-18.
2. A resume applies the patches, inputs and completed steps that `.indaba/` records. The checksums sat beside the data,
   so whoever changed one could change the other, and Git shows neither.

## 2. Acceptance criteria

### The retry

- [x] AC-01. A retry resets the target, every step on a path from the target to the failed step, the failed step, and
      every other descendant of the target that is **not** `COMPLETED`.
- [x] AC-02. A `COMPLETED` descendant of the target that is on no such path keeps its result and is not run again. The run
      records this and logs that the step was made before the retry.
- [x] AC-03. When a failure sends the work back to another step, the reason of each reset names both steps.
- [x] AC-04. A resume plan names, before anything starts, the reused steps that a retry could run again, with the step
      whose failure would do it.

### The records

- [x] AC-05. A run that fails or escalates is **sealed**: an HMAC over what a resume reuses from it (the workflow digests,
      the base commit, the digest of each landing, the completed steps, the recorded inputs, the guard baselines and the
      board) is written to `.indaba/runs/<traceId>/seal.json`. The values come from the engine's memory, so a file changed
      while the run was going does not get into the seal.
- [x] AC-06. The key is 32 random bytes in the user's configuration folder, outside every project, readable by its owner
      only. It is never written into a project, a trace or a log.
- [x] AC-07. A resume of records with no seal, or with a seal that does not match them, is refused as
      `records_unverified`. `indaba resume --trust-records` continues anyway and says so.
- [x] AC-08. A resume plan lists the files that the restored changes write.
- [x] AC-09. The seal covers the declared outputs of completed steps as they lie in the project. A resume after one
      changed is refused, naming it; `--trust-records` continues.
- [x] AC-10. A resume plan says which runs already continued the run. It does not refuse, because a resume that was
      cancelled has to stay possible to repeat.

- [x] AC-11. The resume offer of `indaba ui` verifies the seal as the command line does; the page cannot override it.

## 3. Limits

- With `--parallel` above 1, a side branch that is **still running** when the failure happens is stopped and runs again
  (`specs/parallel-steps`, AC-28). Only a completed one is kept.
- A declared output is digested when the run ends, so a change made by a later step of the same run is sealed with it.
  Files that no step declares in `outputs` are not covered.
- The workflow file for the steps that had not completed is not sealed; a resume allows it to change.
- A seal does not expire. The note of earlier resumes that the plan shows is not sealed and can be deleted.
- A kept step keeps a result made before the retry, even when a step it depends on was run again. This holds for the
  instances of a `for_each` step too.
- Outside a resume, a guard baseline file already present for the task id is used as before (`specs/frozen-guard`).
- A project folder that was moved or copied does not match its seals.
- A program that runs with the person's own rights can read the key and seal what it likes.
- A run recorded before this change, or on another machine or by another user, has no matching seal.
- `--trust-records` accepts the records as they are, and the run that follows is sealed with them.
- A caller of `@indaba/engine` that gives no sealer gets no check, as before.

## Artifacts not written

- `plan.md`: the change is two small additions to `workflow-engine` and `resume-run`; section 2 names them.
- `research.md`: no external research.
- `data-model.md`: the one new record, `seal.json`, is described in `api-surface.md`.
- `events.md`: the one new span event, `indaba.step.kept`, is described in `api-surface.md`.
- `tasks.md`: the change was made as one slice.

## Out of scope

A way to mark a step as never repeatable, encryption of the records, and the page's part of the above, which follows in
`resume-run` release R2.

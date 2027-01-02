# Events and attributes: resume a failed or escalated run

> A contract, like `api-surface.md`. Names follow the OpenTelemetry GenAI conventions where one exists and the `indaba.`
> prefix where none does (`specs/observability`). A resumed run is **a new trace**; the original trace is never written to.

## Span attributes on the root span (every run, R1)

Recorded by every run so that a later resume has what it needs (AC-01 to AC-03). None of them holds a secret, a prompt, an
output or a text input.

| Attribute | Type | Meaning |
| :--- | :--- | :--- |
| `indaba.workflow.source` | string | the workflow's path relative to the project directory, forward slashes; for a run started from a copy, the path given by `--source-path` |
| `indaba.workflow.sha256` | string | SHA-256 of the file's bytes, 64 lowercase hexadecimal characters |
| `indaba.workflow.header_digest` | string | digest of everything that is not a step ([`data-model.md`](data-model.md)) |
| `indaba.workspace.base_commit` | string | the full object id the run worktree was created from; set when the first isolated step creates the worktree, absent when none was created |
| `indaba.run.landings_complete` | boolean | false when a landing could not be kept (AC-05) |

## Span attributes on the root span of a resumed run (R1)

| Attribute | Type | Meaning |
| :--- | :--- | :--- |
| `indaba.run.resumed_from` | string | the trace id of the run this one continues |
| `indaba.run.resume.step` | string | the stopping step the resume started at |
| `indaba.run.resume.reused_count` | int | how many steps were reused |
| `indaba.run.resume.depth` | int | how many resumes the chain holds, from 1 |
| `indaba.run.resume.changed_count` | int | how many steps that run differ from the recorded definition |
| `indaba.run.resume.digests` | string | `stepId=digest` of each reused step, comma-separated, because a reused step has no span and a later resume needs its digest |
| `indaba.run.resume.baselines` | string | `stepId=index:digest:taskId` of each guard baseline the chain holds, comma-separated: the step, the guard's position when the baseline was taken, the guard's digest and the task whose folder holds the file. A step that never starts in this run has no span, and a later resume still needs its first baseline. Absent when the chain holds none |

## Span attributes on a step span (every run, R1)

| Attribute | Type | Meaning |
| :--- | :--- | :--- |
| `indaba.step.definition_digest` | string | SHA-256 of the canonical JSON of the parsed step (AC-02) |
| `indaba.step.baseline_guards` | string | `index:digest` of each guard of the step that keeps a baseline, comma-separated; set when it has one |
| `indaba.landing.seq` | int | the landing's sequence number, set when the step's change was landed and recorded |
| `indaba.landing.bytes` | int | the size of the recorded patch |
| `indaba.landing.sha256` | string | SHA-256 of the patch file |

A **reused** step has no step span in the resumed run: nothing ran, so there is nothing to time, price or attribute.

## Span event

`indaba.run.resumed` on the **root span of the resumed run**, once, before the first step runs:

| Attribute | Type | Meaning |
| :--- | :--- | :--- |
| `indaba.run.resumed_from` | string | as above |
| `indaba.run.resume.step` | string | as above |
| `indaba.run.resume.reused` | string | the reused step ids, comma-separated, at most 50, then `+N more` |
| `indaba.run.resume.changed` | string | the changed step ids that will run, same bounds |
| `indaba.run.resume.restored_landings` | int | how many landings were applied to the new worktree |
| `indaba.run.resume.base_moved_by` | int | commits between the recorded base and `HEAD`; absent when it could not be counted |
| `indaba.run.resume.inputs_digest_matched` | boolean | always true on a started resume; a mismatch is a refusal and no run exists |
| `indaba.run.resume.rerun_acknowledged` | boolean | true when the stopping step is a shell step and the person acknowledged it |

## Step status reason

The `step_status` event of a reused step, in the new run's `events.jsonl`: `from` `PENDING`, `to` `COMPLETED`, reason
`Reused from run <original trace id>: not run again.` (a fixed string with the id). `indaba watch`, `indaba ui` and
`indaba report` show it as they show any reason.

## Ordering

1. The root span opens with the attributes above.
2. The new worktree is created from the recorded base and the landings are applied in order.
3. `indaba.run.resumed` is added to the root span.
4. One `step_status` record per reused step, in the order they completed in the original.
5. The run continues as any run does; the first step span is the stopping step's.

If step 2 fails (`base_commit_missing`, `landing_does_not_apply`) the run is **not started**: no trace is opened, no worktree
remains, and the refusal is returned to the caller. A refusal is therefore never a failed run in the list.

## Cost

No cost attribute is added. A run's cost is the sum of its own `invoke_agent` spans, as today; the reused steps contribute
nothing and are shown as reused, not as zero. The page computes a chain's figures from the runs it lists, never from a stored
total, so nothing here can be counted twice (AC-25).

## What is not emitted

No span link (the tracer contract has none, section 6 of `spec.md`), no patch content, no file name from a patch, no input
value, no output text.

# Specification: Resource scopes (steps that share something outside the files wait for each other)

> **Status**: Draft, specification only: nothing here is implemented and this change adds no code.
> **Stage entry**: 1 (the decisions in section 8 are recommendations the maintainer confirms)
> **Semver impact**: minor (one optional step field, new span attributes; a workflow without `resources` behaves as
> today; below 1.0). Provisional; confirmed in [`api-surface.md`](api-surface.md).
> **Builds on**: [`specs/parallel-steps`](../parallel-steps/spec.md) (implemented: `max_parallel`, the admission of steps,
> `touches` on a shell step, AC-10, and the wait of a step, AC-13).
> **Meets**: [`specs/agent-sandbox`](../agent-sandbox/spec.md) (specified, not built: running a step in a container is
> its job, and stays out of this spec).
> **Origin**: a review of where Indaba's isolation stops (2026-12-10): a git worktree isolates files, not a database, a
> port or a device.

---

## 1. The problem

Steps that run at the same time each work in a fork of the run worktree, so their files cannot collide. Their
side effects can. Two steps that each start the test database on the same port, write the same lock file outside the
project, or drive the same device fail in ways git never reports: one step breaks, and the retry blames the wrong thing.
`touches` and the intents of `parallel-steps` speak of paths in the project, so they cannot express this. Today the
author's only answer is to set the limit to 1 for the whole run.

## 2. User stories

- **US-01.** As a workflow author, I want to name what a step uses outside the files, so two steps that would collide do
  not run at the same time while the rest still do.
- **US-02.** As a workflow author, I want `indaba plan` to show which steps a shared resource serializes, so I know what
  parallel steps will cost me before I run.
- **US-03.** As a person reading the trace, I want a waiting step to say it waits for a resource and which one.

## 3. Acceptance criteria

- [ ] AC-01. Any step may declare `resources`, a list of strings. Absent means none. `touches` is unchanged, and a
  resource name is never matched as a path or a glob.
- [ ] AC-02. A name is trimmed, non-empty, at most 128 characters, without control characters, and appears once in a step's
  list. An invalid name is an error that names the step and the field, found by `indaba validate`.
- [ ] AC-03. In v1 every declared resource is held exclusively: while one step holds it, no other step holds it.
- [ ] AC-04. A step is admitted only when all its resources are free, and it takes all of them at once or none. It therefore
  never holds one resource while it waits for another, so two steps cannot wait on each other.
- [ ] AC-05. A step waiting for a resource does not count toward the limit of steps that may run at once, and is admitted when
  the resources free up and a slot is open.
- [ ] AC-06. A wait for a resource is not counted against `max_waits`, and a step is never admitted while a resource it
  declares is held. A wait has no timeout of its own. It can last as long as the holder, which includes its landing, a
  resolution and a ruling a person has not yet given.
- [ ] AC-07. A step holds its resources from its admission until it has landed or has ended without landing (failed, timed
  out or cancelled). The holding covers its work, its guards, its review, its landing and a resolution of that landing
  (`parallel-steps` AC-24), because a resolution calls the step's agent and runs its guards again. A step that is put
  back to wait (`parallel-steps` AC-13 and AC-16) releases them at once. A step aborted by a retry releases them when its
  execution has ended, not when it is reset. In every case it takes them again when it is admitted again.
- [ ] AC-08. Admission and reservation use one order: first the steps that `parallel-steps` AC-08a runs alone, then the
  step that became ready first, and then, for steps that became ready together, the position in the workflow's order. A
  step that is put back keeps the time it first became ready. A waiting step reserves every resource it declares against
  the steps after it in this order, so a later step cannot take one of them even when it is free. When nothing is running,
  no resource is held, and the first ready step in this order is admitted.
- [ ] AC-09. Resources and the path intents of `parallel-steps` (AC-12) are separate: two steps whose paths do not meet are
  still serialized by a shared resource, and two steps that share no resource are still subject to the paths rule.
- [ ] AC-10. Where steps never overlap (a limit of 1, a step in the project directory), `resources` changes nothing in the
  scheduling. AC-11 and the step attribute of AC-12 apply all the same.
- [ ] AC-11. `indaba plan` shows each step's resources and names the steps a shared resource serializes. It says that
  Indaba does not check that a step uses only what it declares.
- [ ] AC-12. The span `indaba.step.wait` gains `indaba.wait.reason` (`intent` or `resource`). A step waits for a resource
  when a slot is free but a resource it declares is held or reserved. For such a wait, `indaba.wait.resource` names the
  first such resource in the order the step wrote them, and `indaba.wait.blocker` names the step that holds or reserves
  it. A step's span records `indaba.step.resources` (the names, in the order written).
- [ ] AC-13. The locks belong to one run, in the engine's memory. Nothing is written to disk and nothing is shared between
  runs or processes.
- [ ] AC-14. Every new line is covered by tests; the 85% floor holds.

## 4. Non-goals

- Creating, starting, partitioning or cleaning up the thing a resource names (a database, a port, a container, a
  network). That is `agent-sandbox`, or the step's own commands. This spec only orders steps.
- Choosing a free port or any value for a step (an ephemeral port is an environment value, not a lock).
- Checking that a step uses only the resources it declares, or that a declared resource exists. A name is an author's
  label, like `touches`.
- Shared (read) locks. Exclusive only in v1 (C-01).
- A lock between two runs, or two processes, or two machines (C-03).
- Priorities, preemption, or a timeout of its own for a wait.

## 5. Behaviour on failure

| Situation | Expected behaviour |
| :--- | :--- |
| a step is put back to wait for another step's paths | it releases its resources at once |
| the holder's landing is in a resolution | it keeps its resources until the landing ends |
| the holder fails, times out or is cancelled | its resources are released and the next waiting step is admitted |
| the holder is retried (`retry_step`) | it releases, and takes them again when it is admitted again, behind steps already waiting |
| the run is cancelled | waiting steps never start; every held resource is released |
| a name is invalid | `indaba validate` fails, naming the step and field; nothing starts |
| the process dies midway | the locks were in memory and die with it; nothing is left to clear |
| two separate `indaba run` processes use one resource | not covered (C-03); the author must not run them at once |
| a step uses a resource it did not declare | not detected (AC-11 says so in the plan) |

## 6. Security and data handling

Names are written by the author in the workflow file, never taken from model output, so no untrusted text becomes a
name. A name appears in spans, logs and the plan output; it must not carry a secret, and the docs say so. No name reaches
a shell, a path or a command: it is compared as a string.

## 7. Where it lives

- `@indaba/core`: the optional `resources` member of the step model, its validation, and the pure admission decision
  (which waiting steps may start, given the held resources, the limit and the order they became ready).
- `@indaba/engine`: holding and releasing at the points of AC-07, the spans.
- `indaba` (CLI): the plan output of AC-11.

## 8. Clarifications

Recommended defaults, for the maintainer to confirm:

- **C-01.** Open: lock modes. Recommended: exclusive only in v1, as the simplest rule that cannot be misread. An entry that
  is a string today leaves room for a later `{ name, mode: shared | exclusive }` form, which would be a minor addition.
- **C-02.** Separate `resources` rather than names inside `touches`. `touches` are globs of project paths that only a shell
  step may have, and are matched by `parallel-steps` AC-12; a name like `db:test` would be read as a path. A separate
  field also works for agent steps, which cannot state a resource in their intent call.
- **C-03.** Locks within one run only. A lock between runs needs a file or a service outside the run, with stale-lock
  rules; recommended its own specification if it is asked for.
- **C-04.** Open: the release point. Recommended, and written as AC-07: after the step has landed. Releasing after the guards
  would let steps start sooner, but a resolution and a guard run on the combined result (`parallel-steps` AC-22a, not
  implemented) would then use a resource that another step may hold.
- **C-05.** A name's form (`db:postgres-test`, `port:8080`) is a convention in the docs. Indaba does not parse it.

## Artifacts not written

- `plan.md`: the order of work is written when this is implemented.
- `tasks.md`: as `plan.md`.
- `research.md`: the method is mutual exclusion in a scheduler; no external fact is needed.
- `data-model.md`: nothing is stored; the locks are in memory (AC-13).
- `events.md`: no new event class; the span attributes are in `api-surface.md`.

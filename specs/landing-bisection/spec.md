# Specification: Landing bisection (name the step whose landing made the combined result fail)

> **Status**: Draft, specification only: nothing here is implemented and this change adds no code.
> **Stage entry**: 1 (the open decisions in section 8 are for the maintainer to confirm)
> **Semver impact**: minor (one optional workflow field, one span, new attributes; a workflow without `land_bisect`
> behaves as today; below 1.0). Provisional; confirmed in [`api-surface.md`](api-surface.md).
> **Builds on**: [`specs/parallel-steps`](../parallel-steps/spec.md) (implemented: landing one at a time, AC-22 to AC-25)
> and [`specs/run-integration`](../run-integration/spec.md) (**not implemented**: the check of the merged result before
> the swap, AC-07). This spec is implemented after it.
> **Origin**: the idea that `landing-recheck` names and leaves out ("bisecting a failed combined merge to find the step
> that broke it"), and a review of where Indaba's deterministic checks stop (2026-12-10).
> **Scope**: it diagnoses and reports. It retries nothing (C-02).

---

## 1. The problem

Steps that ran at the same time land one at a time. Each passed its own guards, and each landing applied cleanly, yet the
combined result can fail a check. A check on every landing (`landing-recheck`) finds the step at the cost of a check per
step, so an author with an expensive check leaves it off and checks once, when the run is integrated (`run-integration`
AC-07). When that one check fails after N landings, nothing says which step is to blame.

The landings are ordered. If the engine keeps the change that each landing applied, the answer can be found by search:
apply the first k landings to the commit the run started from, run the check, and halve the range. That costs about
log2 N checks, and it names a step by what the check said.

## 2. User stories

- **US-01.** As a workflow author with an expensive check, I want to check once at the end and still learn which step's
  landing made it fail, without paying a check for each landing.
- **US-02.** As a person reading the run, I want to be told plainly when no single landing can be named, and why.

## 3. Acceptance criteria

What this needs that does not exist today:

- [ ] AC-01. The engine records, for each landing and in order, the change that the landing actually wrote into the run
  worktree, including the result of a resolution. Today it records only the paths (`Resolver.recordLanded`).
- [ ] AC-02. A scratch fork can be made from the commit the run worktree was created at, without the changes made since.
  Today `GitWorktree.fork` copies the whole current state of the run worktree. The scratch fork is removed whatever
  happens.
- [ ] AC-03. *Assumed from `run-integration` AC-07.* The merged result is checked with guards before the swap, and a
  failing check ends the integration as `failed`. That failure starts a bisection. The integration check needs a merge,
  so `indaba validate` refuses `land_bisect` unless `integrate.mode` is `merge`.

The behaviour:

- [ ] AC-04. A workflow may declare `land_bisect`, with a non-empty `guards` list (the guard definitions of
  `workflow-format`, same schema). An empty list is a validation error.
- [ ] AC-05. A bisection changes nothing in the run worktree or the target. It runs one check at a time. The run keeps the
  status `run-integration` gives it, no step changes state, and nothing is retried.
- [ ] AC-06. The *base* is the commit the run worktree was created at, which may be older than the target's tip. With N
  recorded landings, the bisection first runs the guards on the base alone. If they fail, the outcome is `base_failing`.
  It then runs them on the base with all N landings applied. If they pass there, the outcome is `not_reproduced`: the
  failure depends on something that is not a landing, such as a change on the target, a change made directly in the run
  worktree, or a difference between these guards and those of the integration check.
- [ ] AC-07. With N of 0, the outcome is `no_landings` and no check is run. This is the case at a parallel limit of 1,
  where steps work directly in the run worktree.
- [ ] AC-08. Otherwise it searches the prefixes of the landing order. Prefix k is the base with the first k recorded
  changes applied in order. It keeps a range whose lower end is known to pass and whose upper end is known to fail, and
  halves it, so it runs at most ceil(log2 N) further checks and stops when the range is one landing wide.
- [ ] AC-09. The step of that landing is the *culprit*: the check passes before its landing and fails after it. The report
  names it, lists the steps that landed before it, and says that the failure may also depend on them. It carries the name
  of the failing guard and its output, cut and redacted as failure feedback is.
- [ ] AC-10. The changes of a prefix are applied as uncommitted changes against the base, so a guard that reads
  `git status` sees them.
- [ ] AC-11. If a recorded change does not apply, or a guard cannot run, the outcome is `inconclusive`, with that reason.
- [ ] AC-12. A bisection runs at most 2 + ceil(log2 N) checks (the base, all landings, and the prefixes). It adds no ceiling
  and no default number of its own.
- [ ] AC-13. The search reads no clock and no random source: the same landings and the same check results give the same
  outcome. It assumes a check that gives one answer for one state.
- [ ] AC-14. The span `indaba.bisect` records `indaba.bisect.landings`, `indaba.bisect.checks`, `indaba.bisect.outcome`
  (`culprit`, `base_failing`, `not_reproduced`, `no_landings` or `inconclusive`) and, for `culprit`, `indaba.bisect.step`.
- [ ] AC-15. Every new line is covered by tests; the 85% floor holds.

## 4. Non-goals

- Retrying the culprit, or changing the run worktree to take its landing out (C-02).
- Saying whether the culprit would pass without the earlier landings, or finding two steps that break only together.
- A check on every landing. That is `landing-recheck`; with it on, the step being landed is already known.
- Repeating a check to detect a flaky one. A flaky check can name the wrong step; the author's check must be repeatable.

## 5. Behaviour on failure

| Situation | Expected behaviour |
| :--- | :--- |
| there are no recorded landings | `no_landings`; no check is run |
| the base alone fails the guards | `base_failing`; no step is named |
| all the landings together pass the guards | `not_reproduced`; no step is named |
| the search ends on one landing | `culprit`; the report names the step |
| a recorded change does not apply, or a guard cannot run | `inconclusive`, with that reason; no step is named |
| the run is cancelled | no further check starts, the scratch fork is removed and no step is named |
| the process dies midway | nothing was written to the run worktree or the target; scratch forks remain under `.indaba/worktrees/` as today |

In every case the integration ends `failed` as `run-integration` specifies.

## 6. Security and data handling

The guards are written by the author in the workflow file, like every guard, and run in a scratch fork. Their output is
untrusted: it is cut and redacted before it reaches the report, a span or a log. No model-produced text reaches a command,
a path or a shell. Changes are applied with argument arrays and confined to the scratch fork.

## 7. Where it lives

- `@indaba/core`: the optional `land_bisect` member of the workflow model, and the pure search (the next prefix to try,
  given the results so far, and the outcome), which takes no clock and no random source.
- `@indaba/engine`: recording the landed changes, building prefixes in the scratch fork, running the guards, the span.

## 8. Clarifications

- **C-01.** Open: should the check be its own `land_bisect.guards` list, or the guards of the integration check?
  Recommended its own list, so an author can name a narrower check. AC-06 reports `not_reproduced` when the two disagree.
- **C-02.** **Decided by the maintainer on 2026-12-13: diagnose only.** A review found that a retry cannot work as first
  written, because integration starts after the run has ended and its run worktree is gone. A retry needs its own
  specification, which would also change `run-integration`.
- **C-03.** Opt-in. A check costs time, so it is off unless the author writes `land_bisect`.
- **C-04.** Open: a history where a later landing repairs an earlier break is not monotonic, and the search may name a
  different landing than a full scan would. Recommended: document it and do not scan.
- **C-05.** Decided 2026-12-14 (maintainer): a command guard with a signal and a timeout is specified before this is
  implemented. Until that guard exists, the built-in guards read only `git status`, and `Guard.check` takes no abort
  signal and no timeout: a check that runs a build needs a plugin guard, and cancellation waits for the check that is
  running.

## Artifacts not written

- `plan.md`: the order of work is written when this is implemented, after `run-integration` AC-07.
- `tasks.md`: as `plan.md`.
- `research.md`: the method is a binary search over an ordered list of changes; no external fact is needed.
- `data-model.md`: the recorded changes are held in memory for the run; no stored format is added.
- `events.md`: no new event class; the span and its attributes are in `api-surface.md`.

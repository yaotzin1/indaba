# Specification: Landing bisection (name the one step whose landing broke the combined result)

> **Status**: Draft, specification only: nothing here is implemented and this change adds no code.
> **Stage entry**: 1 (the decisions in section 8 are recommendations the maintainer confirms)
> **Semver impact**: minor (one optional workflow field, one span, new attributes; a workflow without `land_bisect`
> behaves as today; below 1.0). Provisional; confirmed in [`api-surface.md`](api-surface.md).
> **Builds on**: [`specs/parallel-steps`](../parallel-steps/spec.md) (implemented: landing one at a time, AC-22 to AC-25,
> the reset of a retried step), [`specs/landing-recheck`](../landing-recheck/spec.md) (**not implemented**: the scratch
> fork in which guards run on a combined state, AC-02) and [`specs/run-integration`](../run-integration/spec.md)
> (**not implemented**: the check of the merged result before the swap, AC-07). This spec is implemented after both.
> **Origin**: the idea that `landing-recheck` names and leaves out ("bisecting a failed combined merge to find the step
> that broke it"), and a review of where Indaba's deterministic checks stop (2026-12-10).
> **Not part of it**: finding two steps that break only together (section 4), and a check on every landing, which is
> `landing-recheck`.

---

## 1. The problem

Steps that ran at the same time land one at a time. Each passed its own guards, and each landing applied cleanly, yet the
combined result can fail a build or a type-check. A check on every landing (`landing-recheck`) finds the step at the cost
of a build per step, so an author with an expensive check leaves it off and checks once, when the run is integrated
(`run-integration` AC-07). When that one check fails after N landings, nothing says which step is to blame. The author
reads N diffs, or a model guesses.

The landings are ordered and each one is a recorded patch, so the answer can be found by search: apply the first k
landings to the base, run the check, and halve the range. That costs about log2 N checks, not N, and names a step by
what the check said, not by a guess.

## 2. User stories

- **US-01.** As a workflow author with an expensive build, I want to check once at the end and still learn which step broke
  it, without paying a build per landing.
- **US-02.** As a workflow author, I want only the step that broke the result sent back to retry, with the failing output,
  and the steps that did not break it left alone.
- **US-03.** As a person reading the run, I want an honest "I cannot blame one step" when two landings are only wrong
  together, not a wrong name.

## 3. Acceptance criteria

Assumptions taken from other specifications (each is a dependency, and none of them is built here):

- [ ] AC-01. *Assumed from `landing-recheck` AC-02.* A scratch fork of the run worktree exists in which a list of guards
  runs on a combined state, and it is removed whatever happens. Bisection uses it and adds no second mechanism.
- [ ] AC-02. *Assumed from `parallel-steps`.* The run keeps the order in which steps landed and, for each landing, the patch
  that landing wrote. A landing that applied nothing is not a landing here.
- [ ] AC-03. *Assumed from `run-integration` AC-07.* The merged result is checked with guards before the swap, and a
  failing check ends the integration as failed. That failure is what starts a bisection, and the **base** of the
  bisection is the commit that failing merge was built on.

The behaviour:

- [ ] AC-04. A workflow may declare `land_bisect`, with a `guards` list (the guard definitions of `workflow-format`, same
  schema). Without it nothing here happens and the integration fails as `run-integration` specifies.
- [ ] AC-05. With `land_bisect`, a failed check of AC-03 over N landed steps (N of at least 1) starts a bisection. It
  changes nothing in the run worktree or the target, and runs one check at a time.
- [ ] AC-06. The bisection first runs the `land_bisect` guards on the base alone. If they fail, the outcome is
  `base_failing`: no step is blamed and no step is retried.
- [ ] AC-07. Otherwise it searches the prefixes of the landing order. Prefix k is the base with the first k patches applied
  in order, in a scratch fork. It keeps a range whose lower end is known to pass and whose upper end is known to fail,
  and halves it, so it runs at most ceil(log2 N) prefix checks and stops when the range is one landing wide. The step of
  that landing is the *suspect*.
- [ ] AC-08. It then runs the guards on the base with the suspect's patch alone. If they fail, the suspect is the
  *culprit*. If they pass, the outcome is `interaction`.
- [ ] AC-09. For a culprit, the step fails with feedback that names the guard and carries its output, cut and redacted as
  failure feedback is, and the step's own `on_failure` applies (`retry_step` up to `max_retries`, `escalate` or
  `fail`). No new counter or retry policy is added. Steps that landed after the culprit are not failed.
- [ ] AC-10. For `interaction`, the run ends `escalated`. No step is retried. The report names the suspect and the steps that
  landed before it, and says that the suspect passes alone and the combination fails.
- [ ] AC-11. If a prefix does not apply cleanly, or a guard cannot run, the outcome is `inconclusive`: the run ends
  `escalated` and no step is blamed.
- [ ] AC-12. A bisection runs at most 2 + ceil(log2 N) checks (the base, the prefixes, the suspect alone). They count against
  the run's budgets and timeouts as any guard does; this spec adds no ceiling and no default number of its own.
- [ ] AC-13. The search reads no clock and no random source: the same landings and the same check results give the same
  outcome. It assumes a check that gives one answer for one state.
- [ ] AC-14. The span `indaba.bisect` records `indaba.bisect.landings`, `indaba.bisect.checks`, `indaba.bisect.outcome`
  (`culprit`, `interaction`, `base_failing` or `inconclusive`) and, for `culprit` and `interaction`, `indaba.bisect.step`.
- [ ] AC-15. Every new line is covered by tests; the 85% floor holds.

## 4. Non-goals

- Finding two or more steps that break the result only together. v1 reports `interaction` and stops; a pair search is its
  own specification, and would cost more than log2 N checks.
- A check on every landing. That is `landing-recheck`; with it on, the step being landed is already known.
- Repeating a check to detect a flaky one. A flaky check can name the wrong step; the author's check must be repeatable.
- Reordering landings to find another culprit, or searching the history of the target branch.
- Choosing a different step to retry than the one the search names. The graph is the one that was written.

## 5. Behaviour on failure

| Situation | Expected behaviour |
| :--- | :--- |
| the base alone fails the guards | `base_failing`; the integration fails as without bisection; no step is blamed |
| the search ends on a suspect that fails alone | `culprit`; that step fails with feedback and its `on_failure` applies |
| the suspect passes alone | `interaction`; the run ends `escalated`; nothing is retried |
| a prefix does not apply cleanly | `inconclusive`; the run ends `escalated` |
| a guard cannot run (git state unreadable, process cannot start) | `inconclusive`, with that reason |
| the run is cancelled during a check | the scratch fork is removed, nothing is blamed, the step is cancelled |
| the process dies midway | nothing was written to the run worktree or the target; scratch forks remain under `.indaba/worktrees/` as today |
| the culprit's `max_retries` are used up | the run ends `escalated`, as `on_failure` already specifies |

## 6. Security and data handling

The guards are written by the author in the workflow file, like every guard, and run in a scratch fork. Their output is
untrusted: it is cut and redacted before it reaches the next prompt, a span or a log. No model-produced text reaches a
command, a path or a shell. Patches are applied with argument arrays and confined to the scratch fork. The scratch forks
are removed whatever happens.

## 7. Where it lives

- `@indaba/core`: the optional `land_bisect` member of the workflow model, and the pure search (the next prefix to try,
  given the results so far, and the outcome), which takes no clock and no random source.
- `@indaba/engine`: building prefixes in the scratch fork, running the guards, failing the culprit step into its
  `on_failure`, the outcomes, the span.

## 8. Clarifications

Recommended defaults, for the maintainer to confirm:

- **C-01.** Open: should the oracle be its own `land_bisect.guards` list, or the `land_check` guards of `landing-recheck`?
  Recommended its own list. With `land_check` on, each landing was checked and a break is already attributed to the step
  being landed, so bisection is for the author who checks once.
- **C-02.** Open: how is the culprit's landing taken out of the run worktree while the steps after it stay? Recommended:
  rebuild the run worktree from the base by replaying the landings in order without the culprit, with a landing that no
  longer applies handled by the resolution of `parallel-steps` AC-24.
- **C-03.** Opt-in. A check costs a build, and a wrong blame costs a retry, so it is off unless the author writes
  `land_bisect`.
- **C-04.** Open: a history where a later landing repairs an earlier break is not monotonic, and the search may name a
  different step than a full scan would. Recommended: document it and do not scan.
- **C-05.** Open: should `interaction` offer the suspect's earlier landings for a second search? Recommended no for v1.

## Artifacts not written

- `plan.md`: the order of work is written when this is implemented, after `landing-recheck` and `run-integration`.
- `tasks.md`: as `plan.md`.
- `research.md`: the method is a binary search over an ordered list of patches; no external fact is needed.
- `data-model.md`: no stored format of its own; the landing order and the patches already exist.
- `events.md`: no new event class; the span and its attributes are in `api-surface.md`.

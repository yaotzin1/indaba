# API surface: Landing bisection

> **Semver impact**: minor (below 1.0). One optional workflow field and one span with attributes. A workflow without
> `land_bisect` behaves as `parallel-steps` and `run-integration` specify. Classified under
> `.agents/skills/api_surface/SKILL.md`. Provisional until stage 3.
> **Depends on**: `specs/parallel-steps` (implemented), `specs/landing-recheck` and `specs/run-integration` (neither implemented).

## `@indaba/core`

```ts
/** The workflow model gains one optional member (AC-04): guards that name the step whose landing broke the result. */
export interface WorkflowDefinition {
  // ...existing members unchanged...
  readonly landBisect?: LandBisectDefinition;
}

export interface LandBisectDefinition {
  readonly guards: readonly GuardDefinition[];
}

/** The pure search (AC-07, AC-13): no clock, no random source. Names are provisional until stage 3. */
export type BisectOutcome = 'culprit' | 'interaction' | 'base_failing' | 'inconclusive';
```

`GuardDefinition` is the existing type; nothing is added to it.

## Workflow file

| Surface | Name | Change |
| :--- | :--- | :--- |
| workflow | `land_bisect` | new, optional; holds `guards`, a list of guards (same schema as a step's `guards`); absent means no bisection |

## Span attributes and states

| Surface | Name | Change |
| :--- | :--- | :--- |
| span | `indaba.bisect` | new, one per bisection |
| attribute | `indaba.bisect.landings` | new: the number of landed steps searched |
| attribute | `indaba.bisect.checks` | new: the number of guard runs, at most 2 + ceil(log2 N) |
| attribute | `indaba.bisect.outcome` | new: `culprit`, `interaction`, `base_failing` or `inconclusive` |
| attribute | `indaba.bisect.step` | new: the step id, for `culprit` and `interaction` |

## Defaults

None changed. Bisection is off unless `land_bisect` is written (C-03).

## Changes to other specs

Made when this one is accepted: `run-integration` says in its failure table that a failed pre-swap check starts a
bisection when `land_bisect` is present; `landing-recheck` drops "bisecting" from its non-goals and points here.

## Checks

- [ ] Every type in a new public signature is itself public
- [ ] `landBisect` is `readonly`, optional, and reuses `GuardDefinition`
- [ ] The search takes its inputs and returns its outcome; it imports nothing from `node:`
- [ ] `pnpm qa` passes with no suppression comment

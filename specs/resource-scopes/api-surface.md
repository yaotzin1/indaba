# API surface: Resource scopes

> **Semver impact**: minor (below 1.0). One optional step field and new span attributes. A workflow without `resources`
> behaves as `parallel-steps` specifies. Classified under `.agents/skills/api_surface/SKILL.md`. Provisional until stage 3.
> **Depends on**: `specs/parallel-steps` (implemented).

## `@indaba/core`

```ts
/** The step model gains one optional member (AC-01). Names are labels, not paths (AC-01, C-02). */
export interface StepDefinition {
  // ...existing members unchanged...
  readonly resources?: readonly string[];
}
```

The pure admission decision of `parallel-steps` takes the resources that are held and the order in which steps became
ready as two more inputs (AC-04 to AC-08). Its exported name and signature are fixed at stage 3.

## Workflow file

| Surface | Name | Change |
| :--- | :--- | :--- |
| step | `resources` | new, optional list of strings, held exclusively while the step works (AC-03); valid on any step |

## CLI, span attributes and states

| Surface | Name | Change |
| :--- | :--- | :--- |
| `indaba plan` | resources and serialized steps | new lines in the output (AC-11) |
| span `indaba.step.wait` | `indaba.wait.reason` | new: `intent` or `resource` (existing waits are `intent`) |
| span `indaba.step.wait` | `indaba.wait.resource` | new: the name waited for, when the reason is `resource` |
| step span | `indaba.step.resources` | new: the declared names, in the order written |

## Defaults

None changed. A step without `resources` is admitted as today.

## Changes to other specs

Made when this one is accepted: `parallel-steps` says in its admission stage that a step also waits for its resources
(AC-04 here); `agent-sandbox` is named in `parallel-steps` as the place where a step's environment is provided.

## Checks

- [ ] Every type in a new public signature is itself public
- [ ] `resources` is `readonly` and optional; `touches` is not changed
- [ ] The admission decision stays pure: no clock, no random source, no `node:` import
- [ ] `pnpm qa` passes with no suppression comment

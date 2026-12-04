# API surface contract: A role's model on an ACP agent

> **Immutable during stage 6.** Nothing locks this file; it holds because agents hold it. An
> implementation that finds this wrong stops and returns to stage 3; it does not edit this file.

## Semver classification

**minor (breaking, below 1.0)**

Reasoning: no export changes, but how a run behaves does. A step on `acp` or `openclaw` with a `model` whose agent
lists no model option, or not that model, ran on the agent's default and now finds the runner unavailable (and fails
when no fallback is left). A changed behaviour is a major; below 1.0 it takes the next minor, labelled breaking.

## Public symbols added

None.

## Public symbols changed

| Name | Before | After | Impact |
| :--- | :--- | :--- | :--- |
| `AcpRunner.run` (`@indaba/runners`) | `request.model` ignored | the model is chosen through the session's model option, or the call rejects with `RunnerUnavailableError` before the prompt | behaviour; signature unchanged |
| `OpenClawRunner.run` (`@indaba/runners`) | the same | the same | behaviour; signature unchanged |

## Removed or deprecated

None.

## Workflow schema, CLI, events and attributes

| Surface | Name | Change |
| :--- | :--- | :--- |
| workflow field | `roles.<name>.model` (and a step's) on `acp` and `openclaw` | now has its documented meaning; see the defaults |
| ACP messages sent | `session/set_config_option` | new, only when a model is asked for and is not already current |
| error text | the three fixed reasons below | new |

The reasons (`<model>` is the workflow's string):

- `The agent offers no choice of model, so it cannot run on "<model>".`
- `The agent does not offer the model "<model>".`
- `The agent refused to switch to the model "<model>".`

## Defaults introduced or changed

| Option | Old default | New default |
| :--- | :--- | :--- |
| a `model` the ACP agent cannot take | ignored; the agent's own model ran | the runner is unavailable before the prompt |

## Checks

- [x] Every type appearing in a new public signature is itself public (no new signature)
- [x] Implementations are not exported for subclassing; the extension point is an interface
- [x] Collections are typed precisely and read-only where they are not mutated
- [x] `pnpm qa` (Biome, `tsc` strict, Vitest) passes with no suppression comment

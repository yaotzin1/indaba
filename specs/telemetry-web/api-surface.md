# API surface contract: telemetry-web

> **Immutable during stage 6.** Nothing locks this file; it holds because agents hold it. An
> implementation that finds this wrong stops and returns to stage 3; it does not edit this file.

## Semver classification

**minor** (provisional): a new route of the page of `indaba ui`, below 1.0.

Reasoning: `@indaba/web` is private and never published; the server's HTTP surface is unchanged except for the
optional cache-token fields of C-02. No dependency is added (C-03).

## Public symbols added

None in a published package. `@indaba/web` modules (`telemetry-model` consumers, chart components) are internal.

## Public symbols changed

| Name | Before | After | Impact |
| :--- | :--- | :--- | :--- |
| the page's routes | `/`, `/runs/<id>`, `/workflows…` | plus `/runs/<id>/telemetry` | additive |

## Removed or deprecated

None.

## Workflow schema, CLI, events and attributes

None.

## Defaults introduced or changed

None.

## Checks

- [ ] The page imports from `@indaba/core` only its pure functions and types; its layers test still passes.
- [ ] No new runtime dependency unless `research.md` records its whole licence tree.

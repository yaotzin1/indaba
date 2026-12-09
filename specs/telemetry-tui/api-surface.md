# API surface contract: telemetry-tui

> **Immutable during stage 6.** Nothing locks this file; it holds because agents hold it. An
> implementation that finds this wrong stops and returns to stage 3; it does not edit this file.

## Semver classification

**minor** (provisional): a new view and a new key, below 1.0.

Reasoning: no existing key, option or output changes. The key is `alt+t` (C-06), checked against the key table so that no existing key moves; a plain-letter alternate is
added only if the plan finds a terminal where `alt+t` does not arrive.

## Public symbols added

| Export (package, module) | Kind | Signature |
| :--- | :--- | :--- |
| `@indaba/tui` `renderTelemetry` | function | `(model: TelemetryModel, state: TelemetryViewState, size: { cols: number; rows: number }) => readonly string[]` |
| `@indaba/tui` `TelemetryViewState` | interface | selected panel, sort column, scroll, frozen |
| `@indaba/tui` chart helpers (`barRow`, `columnChart`, `timelineRows`) | functions | pure, model and width in, lines out; whether they are exported is fixed at stage 3 |

## Public symbols changed

| Name | Before | After | Impact |
| :--- | :--- | :--- | :--- |
| the dashboard key table | its current keys | one more entry | additive |

## Removed or deprecated

None.

## Workflow schema, CLI, events and attributes

None.

## Defaults introduced or changed

None.

## Checks

- [ ] The drawing functions import no `node:` module and read neither clock nor environment; `NO_COLOR` arrives as a parameter.
- [ ] Only `@indaba/tui` imports `ink` and `react`.

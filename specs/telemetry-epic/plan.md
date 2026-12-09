# Plan: telemetry-epic

> Stage 3 (plan) and stage 5 (analysis) for the epic and its four features. Each feature has its own `plan.md` and
> `tasks.md`; this file orders them and records what holds across them.

## 1. Order and pull requests

| PR | Feature | Ships alone | Why this order |
| :--- | :--- | :--- | :--- |
| 1 | `TEL-1` `telemetry-model` | yes; changes nothing a person sees except two optional attributes | everything else reads it |
| 2 | `TEL-2` `telemetry-tui` | yes, after 1 | independent of 3 |
| 3 | `TEL-3` `telemetry-web` | yes, after 1 | independent of 2 |
| 4 | `TEL-4` `telemetry-history` | yes, after 1, 2 and 3 | adds a panel to both views, so both must exist |

`TEL-2` and `TEL-3` may be built at the same time by two agents once `TEL-1`'s `api-surface.md` is fixed; the contract
is `telemetry-model/api-surface.md` and nothing else (`.agents/rules/agent_orchestration.md`).

## 2. What the code already gives (checked 2026-12-09)

- A call's figures are on `RunnerView` (`packages/core/src/web-contract/run.ts`): `costUsd`, `inputTokens`,
  `outputTokens`, `reasoningTokens`, `model`, `startedAt`, `endedAt`, `status`, `round`, `participant`. They are filled
  from the span's attributes when the call ends (`packages/engine/src/trace/view.ts`, around `gen_ai.usage.*`). A call
  still running has no figures: this is why a live curve moves in steps (C-01).
- A step has `history` (`AttemptView`: start, end, outcome), bounded, newest kept. A call has no attempt number; it is
  matched to an attempt by time (`telemetry-model` AC-11).
- `RunState.cost` and the per-step sums exist in three places (the reducer, `packages/web/src/cost.ts`,
  `packages/tui/src/panes.ts`). `telemetry-model` T-08 makes them one.
- `claude-stream.ts` adds the cache tokens into the prompt figure before it reaches `TokenUsage`, so today they are
  inside `inputTokens`. The new attributes record the cache part separately and leave `inputTokens` as it is.
- The dashboard's `keyName` (`packages/tui/src/ink/app.ts`) drops every key with `meta` set, so `alt+t` does not reach
  the screen today; `telemetry-tui` T-01 adds it.
- The page already uses `apsw-gridwright` for tables (`CostTable`); the telemetry tables use it too, so there is no new
  dependency.
- `packages/core/src/web-contract/` holds types only (a test enforces it); the function goes in a new
  `packages/core/src/telemetry/` directory and the types in `web-contract/telemetry.ts`.

## 3. Cross-cutting decisions

- **Time.** The model carries times as milliseconds from the run's start (numbers), computed from the run's ISO strings
  with `Date.parse`, which is deterministic. The model reads no clock. A running call's end is the run's latest record
  (`lastAt`), marked open.
- **Units.** Cost in US dollars as a number, as everywhere; tokens as integers; durations in milliseconds. Formatting
  stays in the front ends (`formatRunCost`, `formatTokens` already exist in the page).
- **Naming.** `telemetry` in file and symbol names; the key and tab say "Telemetry".
- **One reduction rule.** When a series or list is over its bound, neighbouring points merge (series) or the oldest calls
  drop with a count (call list); the totals are always computed from the full data first.
- **No clock, no env.** `NO_COLOR` and the terminal width arrive as parameters of the drawing functions.

## 4. Analysis (stage 5)

Checked against the audit list of the cycle; each line is a finding and what the plan does about it.

| Check | Finding | Resolution |
| :--- | :--- | :--- |
| Breaking change without a major | none: every symbol is new; `RunnerView` gets optional members; the reducer's output must not change | `telemetry-model` T-08 compares before and after over every fixture run |
| `node:` import in the domain | `telemetryOf` needs none (`Date.parse` is the language's) | a core architecture test already fails the build otherwise |
| New runtime dependency | none (C-03: hand-drawn SVG; the table component is already a dependency) | none |
| Untrusted data to a shell, path or log | agent-supplied names (model, participant, step id) reach the screen and a CSV; `--out` takes a path | names go through the dashboard sanitizer and are text in the page; CSV quotes and guards formula starts (`telemetry-history` AC-05); `--out` is confined and never overwrites |
| Wall clock in decision logic | none: elapsed time of a running call uses `lastAt` | stated in section 3 |
| Unbounded loop or growth | the call list and the series grow with a run; `history` reads many traces | both bounded with a count of what is dropped (`telemetry-model` AC-07); history bounded and streamed (`telemetry-history` AC-07). The two bounds are set by measurement tasks, not guessed |
| Double counting | cache tokens are already inside `inputTokens` | recorded as a part of input, never added (`telemetry-model` AC-09) |
| A figure invented | a view could show `$0` for unknown, or a rate over missing data | `undefined` plus counts; a rate over fewer than two known calls is `undefined` |
| Contract gaps found by planning | the spec named a `RunView` that does not exist; the call list had no bound; the page needs the history from the server | fixed in the specs in this pull request: `RunSnapshot`, `maxCalls` and `callsDropped`, `GET /api/v1/telemetry/history` |
| Terminal reach of `alt+t` | Ink reports Alt as `meta`; a macOS terminal may send no Alt | `telemetry-tui` T-01 handles `meta` + `t`; the plain-letter alternate of C-06 is added only if a test terminal shows the need |

No finding returns the epic to stage 1.

## 5. Documentation, per feature pull request

Each pull request updates, and says in its report which it did not need to: `README.md` (feature list), `docs/terminal.md`
and `docs/web-view.md` (the views), `docs/logging.md` or the page that lists span attributes (for `TEL-1`),
`docs/getting-started.md` (the new command, `TEL-4`), `docs/playbook.md` and `docs/ai-playbook.md`, `CHANGELOG.md`,
`docs/whats-new.md`, the site build, `specs/DEPENDENCY_MAP.md` and each feature's `tasks.md` and `review.md`.

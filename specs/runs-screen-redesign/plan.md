# Plan: Runs screen redesign

| File | Change |
| :--- | :--- |
| `packages/core/src/web-contract/run.ts` | the three optional fields of `RunSummary` |
| `packages/server/src/**` (the module that builds a `RunSummary` from a trace) | read `endedAt`, `stoppedAt` and `goal` from the trace it already parses; no new file is read |
| `packages/web/src/runs-model.ts` (new) | the strip, the filters and the duration as pure functions |
| `packages/web/src/ui/RunsScreen.ts` | header, strip, filter bar, columns, row actions, clock for running rows |
| `packages/web/src/messages.ts`, `styles.css`, `docs/`, `CHANGELOG.md` | texts, styles, the page that describes the screen |

**Seams.** Every figure of the strip comes from `summaryOf`, so the percentage rule (no finished run reads "none", never 0%)
and the cost rule (lower bound, unknown, never invented zero) are tested without a browser. The running clock is one
`setInterval` of the screen that stops when the tab is hidden, so no row owns a timer.

**Trade-offs.** The strip needs every run of the window, not the visible page, so the list resource must be asked for all
runs of seven days; a project with thousands of runs needs the server to cap the answer, and the strip then says "at least"
(task T-03 measures the cost on this repository's runs before the cap is chosen; it is not chosen in advance).

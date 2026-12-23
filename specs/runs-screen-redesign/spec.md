# Specification: Runs screen redesign (summary strip, filters, step and duration, row actions)

> **Status**: Implemented (goal not recorded yet, see plan.md)
> **Stage entry**: 1
> **Semver impact**: minor (below 1.0): additive fields of the web contract and visible changes to the web view
> **Parent**: [`specs/web-app`](../web-app/spec.md) and [`specs/web-app-actions`](../web-app-actions/spec.md). Where this file is silent, those rule.
> **Source**: a brief of the maintainer of 2026-12-22. The sibling spec is [`workflows-screen-redesign`](../workflows-screen-redesign/spec.md).

---

## 1. The problem

The Runs list has five columns: workflow, state, started, cost and run id. A person who comes back to it cannot tell, without
opening each run, which run needs them: a failed or escalated run does not say at which step it stopped, a running run
does not say for how long, and two runs of one workflow cannot be told apart. There is no filter by state or by workflow,
no total of what is running or what the last week cost, and acting on a run (stopping it, trying again) means opening it.

## 2. User stories

- **US-01.** As a person who runs workflows, I see at a glance how many runs are active, how many need me, how well the
  last seven days went and what they cost.
- **US-02.** As that person, I filter the list by state and by workflow, and search by run id, workflow or goal.
- **US-03.** As that person, a run that is running, failed or escalated shows the step it is at or stopped at, and a
  running run shows how long it has been going.
- **US-04.** As that person, I **Stop** a running run, and **Run again** a finished one, from its row.
- **US-05.** As that person, I read a cost as the page's own words say it: complete, partial ("at least") or unknown, and
  I see why when I point at it.

## 3. Acceptance criteria

**Summary strip**

- [ ] AC-01. Above the table four figures are shown: **Active runs** (state running), **Needs attention** (escalated),
  **Success rate (7 days)** and **Total cost (7 days)**. The 7 days end now and use each run's start time.
- [ ] AC-02. The figures are computed from every run the server lists for the filter, not from the page of the table that
  is visible, and they follow the workflow dropdown but not the state pills (so the strip does not empty itself).
- [ ] AC-03. The success rate is completed runs divided by finished runs (completed, failed, escalated) of the window,
  shown as a whole percent; with no finished run it reads "no finished runs", never 0%. The cost is the sum of the
  runs' known costs; if any run in the window has an unknown or partial cost it reads "at least $X.XX", and with none known
  it reads "unknown", never $0.00 (`no-invented-numbers`).

**Filters**

- [ ] AC-04. Pills **All**, **Running**, **Escalated**, **Failed**, **Completed** filter by state, one at a time with
  `aria-pressed`. A **Workflow** dropdown lists the workflow names that occur, with **All workflows** first. The search box
  matches the run id (any part), the workflow name and the run's goal (AC-08), case-insensitively. All three combine; the
  count under the table is the count after the filters.

**Columns**

- [ ] AC-05. **Workflow** shows the name in bold and, under it, one muted line: the run's goal when it recorded one
  (AC-08), else nothing: a run with no goal shows the workflow name alone, with no empty line and no reserved height. **State** shows the badge and, for a running, failed or escalated run, the step in monospace
  after "@" (AC-06).
- [ ] AC-06. The step is the one that was running (running), the one that failed (failed) or the one that escalated
  (escalated), as the run's own trace says; when the trace does not say, nothing is shown, never a guess.
- [ ] AC-07. **Duration** is the time from start to end of a finished run, and from start to now for a running run,
  updated every second by the page (not by the server) and stopped when the tab is hidden. A run with no recorded end and
  not running (a run that died) shows a dash.
- [ ] AC-08. The goal line comes from the run's trace: the workflow's `goal`, if the file has one at the top level, or the
  first step's goal, shortened to 80 characters with the whole text in `title`. A branch or a PR number is not
  shown (C-01).
- [ ] AC-09. **Cost** is right-aligned in monospace in the page's current sentences ("$3.67", "at least $3.42 (partial)",
  "$0.00 (no model calls)", "unknown"), and its `title` gives the reason: the number of calls with no price, or that no model
  was called. **Run id** is the first 8 characters and an ellipsis, with the whole id in `title`, and a **Copy** button
  (visible on hover and focus) that copies the whole id.
- [ ] AC-10. **Started** is sortable, newest first by default. **Duration**, **Cost** and **State** are sortable too.

**Row actions**

- [ ] AC-11. A row has **Stop** for a running run the server started (the rule of `web-app-actions`: only a run this
  server started can be stopped), and **Run again** for a finished run whose workflow is still in the registry and valid.
  **Run again** starts the workflow again through the existing start action with its confirmations; it does not reuse
  inputs of the earlier run (C-02). Its `title` says that the earlier inputs are not replayed. If a workflow declares `inputs`, **Run again** is meant to open a launch form, empty and with nothing prefilled from the earlier run, instead of starting at once; the page has no such form today (see plan.md). Otherwise the button is absent or disabled with the reason in `title`.
- [ ] AC-12. The actions are shown on hover and on keyboard focus of the row, and are always in the tab order and
  available to a screen reader.
- [ ] AC-13. **Resume** (continue from the failed step) is not part of this spec (C-03).

**Header and pages**

- [ ] AC-14. The header has the subtitle "The runs on this machine, newest first.", a secondary **New workflow** and a
  primary **Run a workflow**, which goes to the Workflows screen.
- [ ] AC-15. Pagination (rows per page, range, arrows) is as today. New texts are in `messages.ts`; the themes work; every
  control has a name, a focus ring and a keyboard path.

## 4. Non-goals

- **Resume** from a failed step, and re-running with the earlier inputs (C-02, C-03): new engine capabilities.
- Branch name and PR number on a row: the run does not record them (C-01).
- A live push of the strip's figures beyond what the list already refreshes.
- Charts or a history of costs; the cost screen of a run is unchanged.

## 5. Behaviour on failure

| Situation | Expected behaviour |
| :--- | :--- |
| the server cannot list runs | the existing error state |
| a trace is unreadable or has no step | the step and duration show a dash; the row stays |
| **Stop** or **Run again** is refused | the message of the existing action; the row is unchanged |
| no run matches the filters | "No run matches." and **Clear filters** |
| clock skew makes a duration negative | a dash |

## 6. Security and data handling

The goal and the step id come from a trace and a workflow file, so they are untrusted text, drawn as text and bounded
(80 characters, the step-id pattern). The run id is shown whole only in `title` and copied with the browser's clipboard
call on a click. No path of the machine is added. **Stop** and **Run again** keep their origin checks and confirmations.

## 7. Where it lives

`@indaba/core` web contract: `RunSummary` gains optional `endedAt`, `stoppedAt` (a step id) and `goal`. `@indaba/server`
fills them from the trace it already reads. `packages/web`: a pure `runs-model.ts` (the strip, the filters, the duration),
`ui/RunsScreen.ts`, `messages.ts`, `styles.css`.

## 8. Clarifications

- **C-01. Proposed.** The subtitle is the goal only. A branch or PR number is not recorded by a run; adding it is a
  separate feature.
- **C-02. Proposed.** **Run again** starts the workflow as **Run** does today, with the same confirmations, and does not
  carry the inputs. A run's inputs are not stored in a form the page can resubmit.
- **C-03.** **Resume** needs the engine to continue a run from a step; no such capability exists, so it is out of scope.
- **C-04.** The brief's "live ticking counter" is done in the page from the start time, so the server sends no tick.

## Artifacts not written

- `events.md`: no event or span is added; the new fields are read from the existing trace.
- `research.md`: the choices are clarifications.

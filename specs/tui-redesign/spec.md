# Specification: Terminal app redesign (full screen, framed panes, parity with the web redesigns)

> **Status**: Implemented (see review.md)
> **Stage entry**: 1
> **Semver impact**: minor (below 1.0); it includes changes that would be breaking at 1.0 (see api-surface.md)
> **Parent**: a feature of [`tui-epic`](../tui-epic/spec.md). Where this file is silent, the epic rules.
> **Source**: a brief of the maintainer of 2026-12-26, after real runs on Windows Terminal.

---

## 1. The problem

On Windows Terminal the terminal app does not fill the screen and writes into the scrollback, the divider between panes
is one row tall so adjacent columns run into each other, list panes are capped at 32 columns so costs and state words are
cut, dingbat glyphs overlap the next word, and the key line is cut before `?` and `q`. The web view has since gained a
summary strip, filters, attempt tabs, a command table, a bounded log viewer, a cost table and workflow filters that the
terminal lacks.

## 2. User stories

- **US-01.** As a person at a terminal, every screen fills it, and leaving gives my scrollback back untouched.
- **US-02.** As that person, I tell the panes and the focused one apart without colour, at any supported size.
- **US-03.** As that person, I see which run needs me, what the last seven days cost, and filter and search the runs.
- **US-04.** As that person, I read one attempt of a step at a time, its commands, its output and its cost.
- **US-05.** As that person, I tell workflows of one name apart, filter them, start one and change several at once.

## 3. Acceptance criteria

**Shell**

- [ ] AC-01. Every screen opens in the alternate screen unless `alternateScreen: false`, and restores raw mode, cursor
  and the primary buffer on exit, abort and error.
- [ ] AC-02. From 12 rows up every pane is a full-height frame with one space of padding, its title in the top border and
  `▶` (`>`) on the focused one. Below 12 rows panes are unframed with a divider on every row.
- [ ] AC-03. The footer is at most `columns - 1` wide. `? help  q quit` stays at its right from 80 columns.
- [ ] AC-04. No state word is cut in a step or run row at 80 columns or more.
- [ ] AC-05. Status and board marks are single-cell glyphs; in ASCII mode every drawn character is 7-bit.

**Home**

- [ ] AC-06. From 14 rows up a strip shows active runs, runs needing attention, the 7-day success rate and cost. It
  follows the workflow filter only. It reads at most 500 runs and says "at least" past that.
- [ ] AC-07. `f` cycles the state filter, `v` the workflow filter, `/` searches id, workflow and goal, `x` clears.
- [ ] AC-08. A row shows state, workflow (`@step` when stopped or running), duration, start (when wide) and cost. A running
  duration ticks once a second only while a shown run is running.
- [ ] AC-09. The inspector shows the goal when recorded, the reason of an unknown or partial cost, and the actions.
  `R` asks before it starts the run's workflow again and says earlier inputs are not replayed.

**Dashboard**

- [ ] AC-10. The header shows workflow, state, start, duration, 8-character run id and an honest cost sentence.
- [ ] AC-11. Until a key is pressed the selected step is the running one, else the last failed or escalated, else the first.
- [ ] AC-12. A step with several attempts shows one at a time (`,` `.`), with its commands (number, text, runner, exit
  code with a mark, time) and that attempt's output.
- [ ] AC-13. `w` toggles wrapping, `/` searches the output with a count, `n` and `N` move between matches. The failure
  policy is one line when the run recorded its structure.
- [ ] AC-14. `c` shows the cost: total, why it is partial or unknown, calls, and per step calls, tokens, cost and a bar
  of the known total. An unknown step has no bar and no figure. There is no budget row.

**Workflows and picker**

- [ ] AC-15. Each entry shows its relative path under its name, at most three tags then `+N`, and its state in a word.
- [ ] AC-16. `f`, `p`, `t` cycle state, project and tag filters; `/` also matches path, project and tags.
- [ ] AC-17. A truncated scan shows a warning naming `s` and `a`.
- [ ] AC-18. `Enter` or `n` starts a valid workflow through the existing flow. `Space` checks entries (at most 50) and
  `P`, `T`, `X` assign a project, add tags and hide them, keeping the successes when some fail.

## 4. Non-goals

- Resume from a step and replaying inputs (the engine cannot).
- Mouse support, a graph in the terminal, copying to the clipboard, a new dependency.
- Changing what `indaba watch --plain` says, other than two glyphs.

## 5. Clarifications

- **C-01.** The workflow filter key is `v` and the state filter key is `f`.
- **C-02.** `R` always asks first, because a workflow confirmed earlier would otherwise start on one key press.
- **C-03.** `R` with several valid workflows of that name opens the picker narrowed to the name. It does not guess.
- **C-04.** Starting from the Workflows screen closes it; cancelling the start returns to Home.
- **C-05.** Marks: completed `√`, failed `×`, in both the app and `--plain`, so one run never has two marks.
- **C-06.** Below 70 columns of list the cost column uses the short words (`-`, `at least $0.53`); the inspector keeps the
  whole sentence.
- **C-07.** The default step follows the run until the first key press.

## Parity

| Capability | Web view | TUI | `--plain` / CLI |
| :--- | :--- | :--- | :--- |
| Summary of active, attention, success and cost | yes (`runs-screen-redesign`) | yes, strip on Home | not planned: `indaba report` sums costs |
| Filter and search runs | yes | yes (`f`, `v`, `/`) | not planned: pipe `indaba watch` through a filter |
| Step stopped at, duration, goal | yes | yes | step states in `watch --plain` |
| Stop and run again | yes | yes (`s`, `R`) | Ctrl+C and `indaba run` |
| Attempt tabs and command table | yes (`run-details-redesign`) | yes | attempts as lines in `watch --plain` |
| Search and wrap output | yes | yes (`/`, `w`) | pipe to a pager |
| Cost breakdown per step | yes | yes (`c`) | `indaba report` |
| Workflow paths, filters, bulk edits | yes (`workflows-screen-redesign`) | yes | `indaba workflows` lists paths; bulk edits not planned |
| Start a workflow from the list | yes | yes | `indaba run` |
| Copy a run id, expand output | yes | not planned: terminal selection and `Enter` on a pane serve this | n/a: text is already copyable |

## Artifacts not written

- `research.md`: the one external fact (Ink's `alternateScreen`) is recorded in plan.md.
- `events.md`: no event and no span attribute is added.

# Specification: Run details redesign (actions, collapsible graph, attempt tabs, bounded log viewer, sticky sidebar)

> **Status**: Implemented
> **Stage entry**: 1
> **Semver impact**: minor (below 1.0): visible changes to the web view and additive fields of the web contract
> **Parent**: [`specs/web-app`](../web-app/spec.md). Where this file is silent, that spec rules.
> **Source**: a brief and a screenshot of 2026-12-22 (run `wg5-pane-usability`). Sibling specs:
> [`runs-screen-redesign`](../runs-screen-redesign/spec.md), the list this page opens from.

---

## 1. The problem

The page of one run is long. The step graph reserves the same height for a one-step workflow as for fourteen steps. A step
that was tried three times shows its three attempts one under the other, each with its full output, so the page becomes a
wall of text. The commands of a step are numbered 1 to 6 with no hint of what they are, and a stack trace or a long agent
report is as tall as its text. The step list and the cost sit under all of this, so they leave the screen when the person
reads a long log. From the page a person can only read: to try again or to edit the workflow, they go back to the list.

## 2. User stories

- **US-01.** As a person looking at a failed or escalated run, I see the state and the actions in the header: edit the
  workflow, run it again, and stop it when it is running.
- **US-02.** As that person, I collapse the step graph, and the page remembers it; a one-step workflow does not take the
  height of a big graph.
- **US-03.** As that person, a step with several attempts shows one attempt at a time in tabs, the latest first, with a
  coloured dot for how each ended.
- **US-04.** As that person, I read each command of a step with its text, its runner, its exit code and its time, and I
  jump to that command's output.
- **US-05.** As that person, long output stays in a bounded box where I can search, wrap, copy and expand it.
- **US-06.** As that person, the step list and the cost stay beside me while I read, and the cost says why a number is
  partial or unknown.

## 3. Acceptance criteria

**Header**

- [ ] AC-01. The header has the back link **Runs**, the workflow name with the state badge, and a muted monospace line with
  the start time, the duration and the run id cut to 8 characters followed by an ellipsis, with a **Copy** button that copies the
  whole id. A running run's duration counts up in the page, once a second, and stops when the tab is hidden.
- [ ] AC-02. **Edit workflow** opens the workflow on the Graph tab of the editor when the registry has the file and it is
  readable; otherwise it is disabled with the reason in its `title`.
- [ ] AC-03. **Run again** starts the workflow again through the existing start action with its confirmations. It is disabled
  while the run is running, and when the workflow is not in the registry or is invalid. It does not carry the inputs of this
  run (C-01). Its `title` says so: "Starts the workflow again. The inputs of earlier runs are not replayed." When the
  page has a form for a workflow's inputs, **Run again** opens that form empty for a workflow that declares `inputs`
  instead of starting at once. The page has no such form yet (`docs/web-view.md`, "Not there yet"), so today it goes
  through the same start panel as **Run**; no test of the form is possible until it exists.
- [ ] AC-04. For a running run the primary button is **Stop run**, with the rule of `web-app-actions` (only a run the server
  started). **Resume from a step** is not offered (C-02).

**Step graph**

- [ ] AC-05. The card **Steps** has a **Collapse graph** / **Expand graph** button with `aria-expanded`; the choice is stored
  in the browser like the theme, never on the server. A collapsed graph leaves the heading and the button only.
- [ ] AC-06. The height of the graph follows its rows: a workflow whose graph has one row of nodes takes the height of one
  row and its labels; it does not reserve more.
- [ ] AC-07. A node shows a status icon (not colour alone), the step name and a sub-label: "completed", "completed · 3
  tries", "escalated", "pending". The step shown in the inspector has a thicker outline. A retry route is drawn dashed with
  the label "If fails: retry (up to N times)" where N is the step's `max_retries`, as the run recorded it.
- [ ] AC-08. Selecting a node selects that step in the inspector and in the step list; selecting a row of the step list
  selects the node. Both are operable by keyboard.

**Inspector**

- [ ] AC-09. The step header shows the name, the state badge, the duration and the attempt shown ("try 3 of 3").
- [ ] AC-10. **What happened** lists the commands as: the number, the command text cut to the first line and 80 characters
  (whole in `title`), the runner, the exit code and the time. An exit code of 0 is drawn as success and any other as a
  failure, with the digit, never colour alone. Selecting a row selects that command and scrolls the log viewer to its output
  when the trace keeps the output per command; when it does not, the row is selectable and the viewer shows the whole
  attempt (C-03).
- [ ] AC-11. A step with more than one attempt shows a tab bar **Try 1**, **Try 2**, **Try 3 · latest**, each with a dot and
  an accessible state word. The shown attempt is the latest, or the one that failed or escalated when several ended
  badly and the latest did not. Only the shown attempt's output is in the page. The tabs follow the ARIA tab pattern
  (arrow keys move, Home and End jump).
- [ ] AC-12. The output is in a box whose height is at most 560 px and which scrolls inside itself. Raw output and a report
  in Markdown both go in it. Its toolbar has **Search output**, **Wrap lines**, **Copy** and **Expand**.
  **Search** marks the matches, shows "n of m" and moves with Enter and Shift+Enter. **Copy** copies the whole attempt's
  output, not the part on screen. **Expand** opens the same output in a dialog with the same toolbar, closed by Escape.
- [ ] AC-13. Lines that start with `+` or `-` in a diff, the lines `Expected` and `Received` and error headers get a
  distinct style that is not colour alone (the marker character stays). Output is only ever drawn as text.
- [ ] AC-14. Under the output a line states the failure policy in one sentence from the workflow's `on_failure`, for
  example "Failure policy: retry up to 2 times, then escalate." A step with no policy says so.

**Sidebar**

- [ ] AC-15. At a width of 1,100 px or more the page has two columns, about 70% and 30%. The right column stays in view
  with `position: sticky` under the navigation bar while the left column scrolls, and scrolls inside itself when it is taller than
  the screen. Under 1,100 px the columns stack, the step list first.
- [ ] AC-16. The **Steps** card lists step, state and time. A step with more than one attempt shows a badge "3 tries" and
  its attempts are collapsed under it; the selected step and any step that failed or escalated are expanded. A row is
  expandable by keyboard and by its arrow.
- [ ] AC-17. The **Cost** card shows **Total** in the page's own words (a number, "at least $X.XX (partial)", or "unknown");
  an **(i)** button, reachable by keyboard, explains in words why it is partial or unknown (how many calls have no price);
  then **Model calls** and the runners. A table lists step, calls, tokens and cost with a bar for each step's share of the
  known total. A step whose cost is unknown shows "unknown" and no bar, never zero. The share is of the known costs, and
  the card says so. The card has no **Budget** row: the old row held the fixed words "no limit" and no data of the contract
  stood behind it, so it is removed, and a test proves the page never draws it.
- [ ] AC-18. New texts are in `messages.ts`. The themes work, every control has a name, a focus ring and a keyboard path.

## 4. Non-goals

- **Resume from a step**, and running again with the same inputs (C-01, C-02): engine capabilities that do not exist.
- Editing a run, deleting a run, comparing two runs, streaming a log line by line beyond what the page does today.
- A change to the trace format beyond C-03.

## 5. Behaviour on failure

| Situation | Expected behaviour |
| :--- | :--- |
| a trace is cut off or unreadable | what can be read is shown; the missing part says "not recorded" |
| a step has no recorded commands | "No commands were recorded for this step." |
| output is very large | the box holds the first `MAX_OUTPUT_LINES` (5,000) lines and says how many were not shown; **Copy** still copies the whole text the server sent |
| the clipboard is refused | the **Copy** button says "Could not copy" for three seconds |
| **Stop** or **Run again** is refused | the message of the existing action |
| the sticky column is taller than the screen | it scrolls inside itself |

## 6. Security and data handling

Output, commands, step names, workflow names and tooltips come from agents and files and are untrusted. They are drawn as
text, never as HTML or a link, with the existing redaction of the trace unchanged. Search runs on text in the page and
sends nothing. **Copy** uses the browser's clipboard call after a click. No path of the machine is added.

## 7. Where it lives

`packages/web`: `ui/RunScreen.ts`, `ui/RunGraph.ts`, `ui/StepPanel.ts`, `ui/CostTable.ts`, a new `ui/OutputViewer.ts`,
`run-model` helpers (attempts, command rows, cost shares, pure and tested), `messages.ts`, `styles.css`. `@indaba/core`
web contract only for C-03.

## 8. Clarifications

- **C-01. Proposed.** **Run again** is **Run** again. The inputs of a run are not stored in a form the page can resubmit.
- **C-02.** **Resume from a step** needs the engine to continue a run from a step with its earlier outputs; nothing like
  it exists. The brief's primary button is therefore **Stop run** for a running run and **Run again** otherwise.
- **C-03. Decided at stage 3.** The command text: the span records it as the redacted `indaba.label`, but `RunnerView` did
  not carry it. The maintainer approved one optional field, `label?: string | undefined` on `RunnerView` (a minor, additive;
  `CONTRACT_VERSION` is not raised, as for `requestedModel` in #201). The engine fills it from `indaba.label`, cleaned like
  other trace text and cut at 200 characters; the page draws it as text only, the first line cut at 80 characters with the
  whole text in the row's `title`, and falls back to the runner's name when the span has none. Per-command output: if the trace stores each command's output on its own span,
  selecting a command jumps to it. If not, the contract is unchanged and the row only selects. The check is the first task.
- **C-04.** The "Estimated based on partial model tokens" note of the screenshot is shown only when the cost is partial, in
  the words of AC-17, and is never a number the page made up (`no-invented-numbers`).

## Artifacts not written

- `events.md`: no event and no span.
- `data-model.md`: no value object changes unless C-03 adds a field, in which case `api-surface.md` lists it.
- `research.md`: the choices are clarifications.

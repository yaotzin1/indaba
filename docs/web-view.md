# The web view

A page in your browser that shows the runs on your machine and follows one of them live: its steps as a graph,
what each step did, what happens if it fails, its output and what it cost. It reads the same files as
`indaba watch` and the terminal dashboard, so the three always agree. It can also start a workflow of the project and stop
a run it started, and open a workflow file to read, change and save it; a run started in a terminal it only shows. It
also lists and organises the workflows Indaba knows (the Workflows screen) and changes the project's logging settings
(the Settings screen).

<p align="center">
  <picture>
    <source srcset="assets/web-view-run-dark.png" media="(prefers-color-scheme: dark)">
    <img src="assets/web-view-run-light.png" width="860" alt="The Run screen of a run with a retry: the header with Edit workflow and Run again, four steps as a graph with the dashed retry route from verify back to code, the selected step with its tries as tabs, its command table and bounded output, and the step list and cost in a column on the right.">
  </picture>
</p>
<p align="center"><sub>The Run screen of a finished run whose <code>verify</code> step failed once and then passed.</sub></p>

> **Status.** In `indaba` `0.10.0-alpha.0` and `@indaba/server` `0.10.0-alpha.0`, on npm under the `next` tag: the Runs,
> Run, Workflows and Settings screens, Run and Stop ([`specs/web-app-actions`](../specs/web-app-actions/spec.md)), and
> the workflow editor (Form, Graph and Source). Install both (below) or run from a checkout.
> `pnpm try:ui -- --demo` also makes a demo project to look at.

## A debate's discussion

A step that is a debate has a closed **Show the discussion** section in its panel: the rounds, who said what, where each
participant ended, and the ruling if you were asked for one. The engine keeps the messages when the debate ends, in
`.indaba/discussions` of the project, or in the folder you name with `indaba run --discussion-dir <dir>`; if you kept them
elsewhere, tell the page with `indaba ui --discussion-dir <dir>` (repeatable). A run from before this was added, or one
whose folder the server was not told about, says that no messages were kept. Secrets are removed when the messages are
written.

## Open it

```bash
indaba ui                      # the runs of the current folder; opens your browser
indaba ui --root ../other-project --root .   # several projects
indaba ui --no-open --port 4173
```

| Option | Does |
| :--- | :--- |
| `--root <dir>` | A project whose runs to show (its `.indaba/traces`); repeatable. Default: the current folder |
| `--discussion-dir <dir>` | Another folder with the kept messages of debates; repeatable. Default: each root's `.indaba/discussions` |
| `--port <n>` | The port to listen on. Default: a free one |
| `--no-open` | Print the address and do not open the browser |
| `--log-level`, `--log-dir` | As for every command: how much goes to the log file, and where it is |

It prints an address with a token, opens it in your browser unless `--no-open`, and serves until `Ctrl+C`. Stopping it
stops the runs started from the page; runs you started in a terminal carry on:

```text
Indaba is serving the runs of:
  /path/to/project

Open this address in a browser (it carries the token, so keep it to yourself):

  http://127.0.0.1:4173/#token=AUrK9NZ7CGDGRlcaz_6Lw...

Stop with Ctrl+C; that also stops the runs started from the page. Runs started in a terminal are not affected.
```

`indaba ui` needs the optional package `@indaba/server` installed next to `indaba`; the page is inside that package, so
there is nothing else to install. Without it the command says so and exits 1:

```text
indaba ui needs the package @indaba/server, which could not be loaded (...).
It must be installed next to indaba. For a global install: npm install -g indaba @indaba/server
With npx, name both packages: npx -p indaba@next -p @indaba/server@next indaba ui
```

Both packages have to be installed in the same place. A global `@indaba/server` is not found by an `indaba` that
`npx` runs from its own cache.

Both packages are on npm under the `next` tag (`0.10.0-alpha.0`): `npx -p indaba@next -p @indaba/server@next indaba ui`.
To work on Indaba itself, use a checkout of this repository: with Node 22 and pnpm 9, build once and use
`pnpm indaba` in place of `indaba`:

```bash
pnpm install
pnpm build
pnpm indaba ui --root /path/to/your/project
```

A checkout that has not been built says `The page of indaba ui has not been built. In a checkout of Indaba, run: pnpm build`.

### A demo with nothing to set up

From a checkout:

```bash
pnpm install
pnpm build
pnpm try:ui -- --demo
```

`--demo` makes a throwaway project in your temp folder, runs a four-step workflow in it (no agent, no API key: its
steps are `node` commands, and one of them fails once so you see a retry), then prints an address:

```text
Open this address in a browser (it carries the token, so keep it to yourself):

  http://127.0.0.1:52344/#token=q5G3fDM5i6QKij...
```

Open that address. `pnpm try:ui -- --root /path/to/your/project` serves the same page over that project, without
opening the browser, but read-only: Runs and Run only, with no Run, Stop, Edit, Workflows or Settings; use
`pnpm indaba ui --root` for those. Either way, a run you start in that project with `indaba run` appears while it runs.

## What you see

### Runs

<p align="center">
  <picture>
    <source srcset="assets/web-view-runs-dark.png" media="(prefers-color-scheme: dark)">
    <img src="assets/web-view-runs-light.png" width="860" alt="The Runs screen: a strip with active runs, runs that need attention, the success rate and the cost of the last seven days, state pills, a workflow dropdown and a search box above a table with the workflow, state and step, start time, duration, cost and run id of each run.">
  </picture>
</p>
<p align="center"><sub>The Runs screen with invented workflows, captured in headless Chrome; the row under the pointer shows its <b>Copy</b> and <b>Run again</b> buttons.</sub></p>

The runs on this machine, newest first. Above the list a strip shows four figures: **Active runs** (running now),
**Needs attention** (escalated), **Success rate (7 days)** and **Total cost (7 days)**. The last two cover the runs that
started in the last seven days. The success rate is the completed runs divided by the finished ones (completed, failed and
escalated) and reads "no finished runs" when there is none, never 0%. The cost adds up the costs that are known: it reads
"at least" when some run in the window has a partial or unknown cost, and "unknown" when none is known, never $0.00. The
strip is read from the runs of the workflow chosen in the dropdown, and it does not follow the state pills, so it does not
empty itself when you filter. It reads at most the newest 500 runs and says "at least" when older runs of the seven days
were left out.

Under the strip, the pills **All**, **Running**, **Escalated**, **Failed** and **Completed** filter by state, one at a time.
The **Workflow** dropdown lists the workflow names that occur, and the search box matches any part of a run id, the
workflow's name and the goal, ignoring case. The three combine, and the count under the list is the count after them.

Each row shows the workflow's name and, under it, the goal the run recorded, when it did. The state is followed by the
step in monospace (`@ review`) for a run that is running, failed or escalated, when the run's own trace says which step;
the page never guesses one. **Duration** is the time from start to end of a finished run and counts up each second for a
running one, and it stays still while the tab is hidden; a run that died with no recorded end shows a dash. The cost is in
monospace, and hovering it shows what it is made of (`3 model calls, 1 with no price`). The run id is shortened, with the
whole id in a tooltip and a **Copy** button that copies it. **Started**, **Duration**, **State** and **Cost** sort the list.

A running row has **Stop**, for a run this server started, and a finished row has **Run again**, when its workflow is still in
the registry and valid. **Stop** asks first, as on the run's own screen. **Run again** opens the Run panel on that workflow with
the same confirmations as **Run**; it does not reuse the inputs of the earlier run, and a **Resume** from the failed step
does not exist. Where an action is not possible the button is disabled and its tooltip says why. The buttons appear when the
row is hovered or focused, and they are always reachable with `Tab` and read by a screen reader. Click a row or the
workflow's name to open the run. The list updates by itself when a run starts or ends. On a narrow screen each run becomes a
card.

### A run

The header has the back link **Runs**, the workflow's name with the run's state, and a line in a monospace font with the
start time, the duration (it counts up once a second while the run is running, and pauses while the tab is hidden) and
the first eight characters of the run id. **Copy** puts the whole id on the clipboard; if the browser refuses, the button
says **Could not copy** for three seconds. The actions are beside the name:

- **Edit workflow** opens the workflow on the **Graph** tab of the editor. It is disabled, with the reason in its tooltip,
  when this server's registry does not have the file or does not open files.
- **Run again** starts the workflow again, through the same questions as **Run a workflow** (what it needs, what it will use).
  It does not replay the inputs of earlier runs, and its tooltip says so; for a workflow that declares inputs, the form opens empty. It is disabled
  while the run is running, and when the workflow is not in the registry or has problems.
- **Stop run** is the main button while a run that this page started is running (see "Run and Stop"). Once the run has
  ended, **Run again** is the main button. The page has no **Resume** button yet. The server of `indaba ui` can already
  resume a run ([Resume over the local server](#resume-over-the-local-server)), and `indaba resume` does it in a terminal.

| Part | Shows |
| :--- | :--- |
| **Steps** (the graph) | Every step of the workflow, left to right in the order they wait for each other (top to bottom below 640 px), including steps that have not run yet. A grey arrow is "waits for" (`depends_on`); it turns green when the step it comes from has completed. A dashed line under the steps is where a failure leads, labelled **If fails: retry (up to 3 times)**. Each step says its state with a symbol and a word, and how many tries it took (`completed · 3 tries`). The graph is as tall as its rows, so a workflow of one step does not take the height of a big one. **Collapse graph** shrinks the card to its heading; the choice is kept in this browser only |
| The step panel | The selected step: its name, state, time and which try is shown (`try 3 of 3`); **What happened**; the output; and a line with the failure policy (`Failure policy: retry up to 2 times, then escalate.`) |
| **Steps** (the list) | Each step with its state and time. A step that ran more than once has a badge (`3 tries`) and its tries are closed, except for the selected step and any that failed or escalated; the arrow in front of the row opens and closes them, also from the keyboard |
| **Cost** | See "Costs" |

On a screen 1,100 px wide or more the page has two columns: the step panel on the left, and the step list and the cost on
the right, which stay in view while you read a long log and scroll inside themselves when they are taller than the
window. On a narrower screen the columns stack, the step list first.

**Tries.** A step that ran more than once shows a row of tabs, **Try 1**, **Try 2**, **Try 3 · latest**, each with a dot
and its state in words. The page opens on the latest try, or on the try that failed or escalated when several ended
badly and the latest ended well. Only the shown try's commands and output are on the page. The arrow keys move between
the tabs, and `Home` and `End` jump to the first and the last.

**What happened** lists the commands of the shown try: their number, the command (the first line of its text cut at 80 characters, with the whole text as the tooltip), the runner, the exit code (`✓ 0` for success and
`✗ 2` for a failure, with the digit, so colour is not the only sign) and the time. Selecting a command scrolls the output
to where that command's output begins. A call whose span recorded no text shows the runner's name in its place.

**Output** is in a box that is at most 560 px tall and scrolls inside itself. Its toolbar has:

- **Search output**: marks every match, says `2 of 5` and moves with `Enter` and `Shift+Enter`. It runs on the text in
  the page and sends nothing.
- **Wrap lines**, on by default.
- **Copy**: copies the whole output of the try, also the part the box does not show.
- **Expand**: opens the same output, with the same toolbar, in a dialog that `Escape` closes.

The box holds the first 5,000 lines and says how many were left out. Lines that start with `+` or `-` in a diff,
the lines `Expected` and `Received`, and error lines get their own style, and the marker stays in the text. An agent's
reply is drawn from its Markdown until you search or tick **Show source**. Output is only ever drawn as text.

Select a step by clicking it in the graph or in the list, or by pressing `Tab` until it is focused and then `Enter`.
The selected step is part of the address (`?step=verify`), so a reload or a copied link opens the same step. When
nothing is selected, the page opens the step that is running, otherwise the last one that failed, otherwise the first.
Drag the canvas to move it; the page's own scroll never zooms it.

### What the states mean

| Symbol and word | Means |
| :--- | :--- |
| `○ pending` | Not started, or reset to run again after a retry |
| `▶ running`, `▶ checking` | Running, or its guards and outputs are being checked |
| `✓ completed` | Finished and passed its checks |
| `✗ failed` | Failed; what happens next is in "If this step fails" |
| `▲ escalated` | Handed to a person: retries ran out, a debate did not agree, or `on_failure: escalate` |
| `■ cancelled` | Stopped |

Colour repeats the symbol and the word and is never the only sign of a state.

### Costs

A cost the page cannot compute is shown as **unknown**, never as zero. A total that includes a model call with no price
says **at least $0.42 (partial)**. A run with no model calls (only commands) says **$0.00 (no model calls)**.

The **Cost** card shows the total (**So far** while the run runs), the number of model calls, and a table of each step that
called a model: its calls (and any still running), its tokens in and out and its cost. When the total is partial or
unknown, the **(i)** button beside it explains in words how many calls have no price. A bar under each step's cost is its
share of the costs that are known; a step whose cost is unknown has no bar. The rows add up to the total, which is the same
number the Runs screen shows.

### When the connection drops

If the server stops answering while you follow a run, a red banner says so, every state turns grey and says
`last known` after its word (`✓ completed, last known`), and the page reconnects by itself, resuming where it left off without repeating or skipping
anything. After 8 failed attempts in a row (about half a minute) it stops asking: the header says **Server stopped**, a
banner says what to do, and **Check again** asks once and picks up again if the server answers. Nothing on the page
claims to be live while it is not.

## Run and Stop

**Run a workflow** on the Runs screen goes to the Workflows screen, where each row has **Run**, and **Run again** on a finished row of the Runs screen opens the same panel on that workflow. The panel shows the workflow files of the projects served and of the folders
added with `indaba workflows add` or imported on the Workflows screen: files named
`*.workflow.ai.yml` or `*.workflow.ai.yaml` up to four folders down, and the project's default
`.indaba/workflow.ai.yml`. Folders `node_modules`, `.git` and the rest of `.indaba/` are not searched, and links are not
followed. A file with problems is listed with them, as `indaba validate` words them, and cannot be run. The search stops
at 200 files (it says so); a file over 1 MiB is listed as invalid.

The list is the workflow registry of those projects, the one `indaba workflows` keeps: each workflow shows the name,
project and tags you gave it with `indaba workflows annotate`, and its last run (state, when, cost). A workflow you hid
is behind **Show the hidden workflows**. The list is read again when you come back to the window, and the folders are
looked at again at most every 30 seconds; a file that was deleted is not offered.

**What the run asks you.** A workflow that declares `inputs` shows one field for each of them before anything else:
a list to pick from for a choice or a true or false value, a box for a list or a longer text, and one line for the rest.
A field you leave alone keeps the input's default, which the field shows. **Continue** goes on with the report and the
confirmations. A value the command line refuses, or a missing one, is shown under its field with your other answers kept,
and nothing is written or started. The values are used for that run only.

**What the run needs.** Pressing **Run** first looks at what the workflow needs on this machine: a runner program that is
not installed, a key that is not set (by name, never by value), a file that is not there, and what the workflow lists under
`requires` that only you can judge. When something needs a look the panel shows it before the run, the critical items
first, and counts the items that are ready instead of listing them. **Confirm for this run** on an item that only you can
judge confirms it for this run alone; you are asked again next time, and nothing is written to the workflow file. **Start
anyway** is always there, with the report above it: the report informs and never stops a run. With nothing to look at, or
when the server cannot say, the panel skips the report and goes on. The panel offers **Start** while it is still looking, so
a slow check never holds a run back.

**The first run asks first.** Before a workflow runs from the page for the first time, the panel shows what its file says
it will use: the runner of every step, the commands it runs (shell commands, an agent's own command, local MCP servers),
what each step may read and write, and the steps that need a person. Press **Run it** to go ahead. The page remembers
that you confirmed this exact content (by its SHA-256), so it does not ask again, and asks again whenever the file
changes, even by a space. What you confirmed is kept outside every project, in your user configuration folder
(`indaba/confirmed-workflows.json` under `%APPDATA%` on Windows, `~/Library/Application Support` on macOS,
`$XDG_CONFIG_HOME` or `~/.config` elsewhere), so a project you download never arrives confirmed.

The summary covers **only what the workflow file declares**. It does not cover scripts a command calls,
`indaba.config`, plugins, or what an agent then does with its own tools. A step with no `permissions` reads
"runner default (unrestricted)".

**Full access asks every time.** When a step's agent has `permissions: { level: full }`, the panel lists those steps
and asks again (**Run it with full access**) every time that workflow starts, even when you confirmed the file before.

**What runs.** Each run is `indaba run --workdir <project> --task-id <id> -- <file>` in a process of its own, started in
the project's folder with the environment `indaba ui` was started with. It runs the exact bytes you confirmed: a copy
under `.indaba/run-inputs/` that is deleted when the run ends. It writes the same trace and log as a run from a terminal,
and `indaba watch` follows it. At most four runs started from the page are alive at once.

The run has no terminal, so a step that needs a person (a login, or `arbiter: human`) ends **escalated**; the panel lists
such steps before you run. Run those workflows in a terminal.

**Stop run** is on the Run screen of a run the page started, while it runs. It asks first, then stops the run as `Ctrl+C`
would: the running step is cancelled and its worktree removed. A run started in a terminal has no Stop on the page.

**Closing `indaba ui`** (`Ctrl+C`, or closing its terminal) stops every run it started the same way, waits up to five
seconds, then ends any that did not stop, with everything they started. The page says so before your first run. If
`indaba ui` itself crashes, or is killed, its runs keep going without it; the next `indaba ui` in that project removes the
copies they left under `.indaba/run-inputs/`.

### Resume over the local server

The server of `indaba ui` offers the resume that [`indaba resume`](cli.md#resume) does, for a program that talks to it
with the token and for the buttons that a later version of the page adds. The page itself shows nothing of it yet.

- `GET /api/v1/runs/{id}` carries `resume`. It says whether the run can be resumed, with the step that stopped it, the
  steps that would be reused and the steps that would run, or else the reason why it cannot.
- `GET /api/v1/runs` names `resumedFrom` on a run that continues another, and `resumedBy` on the run it continues.
- `POST /api/v1/runs/{id}/resume` with `{"step": "<the stopping step>"}` starts the resume as a process of its own and
  answers a `startId`, which `GET /api/v1/starts/{startId}` follows. Like every write it needs the token and the page's
  own `Origin`, and it counts against the four runs alive at once. A second resume of a run is refused while the first
  one is alive.

A resume asks what a start asks, and the request is sent again with each answer: the confirmation of what the steps that
can run use (a retry can run a reused step again, and such a step is listed), and the steps at full access (every time). A shell step that stopped the run starts again from its first
command, so its commands are listed and `rerunAcknowledged` has to be `true`. Confirming a resume does not confirm the
file for a later **Run**, because a resume shows only a part of it.

The request names no file. The server takes the workflow path that the run recorded and looks it up among the workflows
of the run's project. It takes the recorded values of the inputs, and a run of a workflow with a `text` input cannot be
resumed here, because that value is never stored. The changes of earlier steps are never part of an answer or of the log.

## Graph

The **Graph** link opens the [work graph](work-graph.md): which features changed which files of each served folder.
Its panels **Grouping** and **Your own rules** let you choose how commits are grouped and sort them by hand. This saves
`.indaba/graph/settings.json` in the project.

## Workflows

**Workflows** in the header lists every workflow Indaba finds in the folders it looks in: the folder you started
`indaba ui` in (or each `--root`), and the folders you added with `indaba workflows add` or imported here. Under the
title the screen says which folders it is looking in. A table shows each workflow's name with the path of its file
beneath it (relative to its folder, so two workflows with one name are told apart), its project, its tags, the last
result, the last cost, the last run and its state: **valid**, **invalid** (the first problem is in the tooltip) or
**missing**. The name opens the workflow. A long path is cut with an ellipsis and complete in its tooltip. Tags show as
pills, three at most, and the rest of them are in the tooltip of the "+N" pill.

<p align="center">
  <picture>
    <source srcset="assets/web-view-workflows-dark.png" media="(prefers-color-scheme: dark)">
    <img src="assets/web-view-workflows-light.png" width="860" alt="The Workflows screen over a scratch project of 200 invented workflow files: a warning that the scan stopped at its limit, the filter bar, and rows that each show a name with the path of its file under it, tags as pills, a state badge and the Run, Edit and More buttons.">
  </picture>
</p>
<p align="center"><sub>The Workflows screen in the light and dark themes, captured from the built web view over a scratch project of invented workflows (the scan limit warning is real: the project has more than 200 files).</sub></p>

### Filter and search

Above the table, one of the state pills is on at a time: **All**, **Valid**, **Has errors** (invalid and missing) and
**Hidden**. Hidden workflows are only in **Hidden**, and the choice is in the address. A **Project** list and a **Tags**
list hold only the values that occur, in alphabetical order; with several tags chosen, a workflow must have all of
them. The search box finds a name, a path, a project or a tag without regard to case. The pills, the lists and the search
work together, and the count under the table counts what is left. **Clear filters** starts again.

### Act on a workflow

Every row has its own buttons, so nothing needs selecting first:

- **Run** starts the workflow with the same confirmations as the Run a workflow panel. It is off, and says why in its
  tooltip and to a screen reader, for a workflow with errors, a missing file or a hidden one, and when the server does not
  start runs.
- **Edit** opens the workflow on its **Graph** tab.
- **More** opens a menu (Enter, Space or the arrow keys open it; the arrow keys, Home and End move; Escape closes it):
  - **View source** opens the workflow on its **Source** tab.
  - **Duplicate** puts a copy of the file in another folder of the list, under a name you choose or the original's. It
    never overwrites a file, and it lists the places you will usually want to change in the copy (the workflow's name,
    paths, commands). **Open the copy** goes to it.
  - **Edit metadata** changes the name, the project and the tags Indaba shows. They are kept by Indaba beside the files; the
    file itself is never changed. Emptying a name or a project brings the default back (the workflow's own name, the
    folder's name).
  - **Hide from list** takes a workflow out of the way, and **Show in list** brings it back.
  - **Remove from the list** takes off a workflow that has gone missing, or one you added by path whose name Indaba would
    not find by itself. It never deletes a file. For any other workflow, hiding is offered instead, because a scan would
    bring it back.

### Change several at once

Check the box of a row, and a bar above the table says how many are checked and offers **Assign project**, **Add tags**
and **Hide selected**. Each applies to every checked row, one after another, and changes only what Indaba keeps beside
the files, never a workflow file. Tags are added to the ones a workflow already has. If some rows fail, the others stay
changed, the message says how many failed and why, and the failed rows stay checked. At most 50 rows can be changed
together; with more checked the bar asks you to uncheck some. Changing a filter keeps the checked rows that are still
shown and unchecks the others.

### Look again and import

- **Scan again** looks at every folder now and says what changed. When a scan stops at its limit, a warning with the
  number of workflows found says that some files may be missing, and offers **Scan again** and **Import a folder** at once.
  The scan does not enter `node_modules`, `.git`, `.stryker` or `.stryker-tmp` (where a mutation-test run leaves copies of the whole project).
- **Import a folder** adds a folder to the places Indaba looks. Type its path once; Indaba shows the folder it leads to and
  how many workflow files it found there, and adds nothing until you say **Add this folder**. Adding a folder also
  means the page can run its workflows, each after the usual confirmation of what it uses. The folder joins the same list
  as `indaba workflows add`, so both see it.

## Edit a workflow

**Edit** next to a workflow in the Run a workflow panel, **Edit** and **View source** on a row of the Workflows screen, or a workflow's name there, opens it at an address of its own (`/workflows/<id>`), so a
reload opens it again. It works for a workflow with problems too: that is where they get fixed. **Form**, **Graph** and
**Source** switch between three views of the same draft; what you change in one is in the others.

### As a form

The form is shown first when the file can be read as a workflow; otherwise the source view, with the reason.

- **The workflow, its roles and its steps** are fields: the name, each role's runner and model, and for the step you pick
  in the list its id, role, runner, goal, what it waits for, what its agent may change, isolation, what happens on
  failure, the debate fields, what it reads first and must create, its commands and its MCP servers. Each field says what
  it is, in the words of [the workflow format](workflow-format.md).
- **Choices come from your installation.** A runner is one this `indaba ui` knows (plugins included); a role is one the
  file declares; what a step waits for is one of the other steps. A value the file holds that is not one of them (a
  runner of a plugin not loaded here) is shown as it is and marked, never replaced.
- **Only what you touch changes.** A change goes into the file at that one place: your comments, blank lines, order and
  quoting stay as they were. A text field changes when you leave it or press **Enter**; a choice, at once. Clearing an
  optional field removes it; the name and a step's id cannot be left empty.
- **What a step's agent may change** is a choice of **Read only**, **Edit only these folders** (with the globs, one per
  line), **Full access** or **Not set**; what it may read stays as the file says. A rule that is none of them is shown as
  **Custom** and left alone until you pick one. A sentence in a goal ("do not edit files") is a request, not a rule.
- **Steps**: **Add a step** puts one after the step shown, named `step-1`, `step-2` and so on, with the shell runner for
  you to change; **Move up**, **Move down** and **Remove** (which asks first). Removing or renaming a step does not
  rewrite the steps that name it: the problems say where to change them.
- **Problems are at their field**, marked and read out with it; a problem of a whole step is at the top of the step, and
  the rest at the top of the form. All of them are also listed under the form, as in the source view.
- **What the form does not edit** (artifacts, MCP servers, an agent, guards, a key the format does not know) is named,
  with a button that opens the source view at it.

### As a graph

<p align="center">
  <picture>
    <source srcset="assets/web-view-editor-dark.png" media="(prefers-color-scheme: dark)">
    <img src="assets/web-view-editor-light.png" width="860" alt="The Graph tab of the workflow editor with the canvas expanded: a nine-step example workflow wrapped into two rows, each step card with its type badge, goal and command count, a dashed failure route under the steps, the canvas toolbar with Zoom, Fit, Grid and Auto-layout, the bricks on the left and the selected step's settings on the right.">
  </picture>
</p>
<p align="center"><sub>The Graph tab with the canvas expanded, at 51% zoom, for an invented example workflow. Captured from the built web view in headless Chrome.</sub></p>

- **The canvas** lays out the steps of your draft using the same graph as a run: solid arrows for `depends_on` ("waits
  for") and dashed red routes for `on_failure: retry_step`, each labelled with a sentence such as "If verify_fixes fails:
  retry fix (up to 2 times)", where the count is the step's `max_retries`. Each card shows the step's icon and id, a badge
  with its type (**Agent**, **Shell**, **API**, **Control** or **Debate**), one line with its goal or else its role, its
  runner or debate roles, and a pill with the number of commands for a step that has commands. The selected step has a
  thick outline in the accent colour, and a step with problems keeps its problem marker.
- **Layout** sits in the bar next to **Form**, **Graph** and **Source**, and shows while the **Graph** tab is open. Choose
  **Horizontal** or **Vertical**. Horizontal runs left to right and wraps a long chain into rows of whole stages no wider
  than 1,600 px, so that a workflow of fourteen steps is not one row to scroll; a route that joins two rows leaves the end
  of its row and enters the start of the next one without crossing a card. Until you choose, the graph is horizontal on a
  wide screen and vertical below 640 px; after you choose, your choice holds on every width. The choice is kept in this
  browser only (local storage, under one key) and is never written to the workflow file.
- **The canvas toolbar** has **Zoom out** and **Zoom in** with the current value (25% to 200% in steps of 25%), **Fit**
  (the whole graph in view, never above 100%), **Grid** (shows or hides the dot grid; the choice is kept in this browser)
  and **Auto-layout** (fits the graph and moves to its start). While the canvas has the focus, the keys `+`, `-` and `0`
  zoom in, zoom out and fit. The connecting handles and dragging a brick onto the canvas work at every zoom.
- **A proposal of the assistant** that is waiting for your answer shows the steps it would add on the canvas, dashed and
  marked **New**, and lists them with the other steps. **Apply** makes them ordinary steps; discarding the proposal or
  forgetting the conversation removes them. Nothing is added to your draft before you apply.
- **Bricks** on the left add an **Agent step**, an **API step**, a **Shell step** or a **Debate**, or set what happens if
  the selected step fails (**Retry a step**, **Escalate**, **Fail**). Every brick works when clicked or activated with
  **Enter** or **Space**, and can also be dragged onto the canvas or onto a step card.
- **Connections and step settings** on the right show the selected step's **Move up**, **Move down** and **Remove**
  actions (or press **Delete** on a focused step node), each step it waits for with a **Disconnect** button (including any
  missing step marked `no such step`), its failure route with a **Clear on failure** button, and all of the step's
  fields. You can also drag between handles on the canvas to add a dependency or retry route.

### As text

- **As you type**, after a short pause, the page checks the text with the same parser as `indaba validate` and lists the
  problems under it, each with its line and column; press one to put the cursor there. A problem about something
  that is missing (a step with no runner, say) points at the step that lacks it.
- **Tab** indents by two spaces. To leave the editor with the keyboard, press **Escape**, then **Tab**.
- **Save** writes the file. A text with problems is saved too, so you never lose a draft; it cannot run until they are
  fixed. **Run** is there once the saved file has none.
- **Saving changes what you confirmed.** The next Run shows you again what the workflow will use, because its content
  changed.
- **Nothing is overwritten by surprise.** If the file changed on disk after you opened it (another editor, `git pull`),
  saving stops and shows that version beside yours: **Use the version on disk**, or **Keep mine and save**.
- Leaving with unsaved changes (Back, another screen, closing the tab) asks first.

The page edits files that already exist; it does not create, rename or delete one. A file over 1 MiB, or one that is not
UTF-8 text, opens only in your own editor.

## Themes, keyboard and phone

- **Theme.** The page follows your system's light or dark setting. **System**, **Light** and **Dark** in the header
  choose; the choice is kept in this browser only.
- **Keyboard.** Everything works without a mouse: `Tab` through the header, the graph's steps, the step list and the
  panel; `Enter` opens a step. "Skip to the content" is the first stop.
- **Screen readers.** Each step in the graph is announced with its name and state, the tables have headers and names,
  and the page says when the connection drops.
- **Phone.** It works from 320 px wide. Below 640 px the graph runs top to bottom, so a long workflow scrolls with the
  page; turning the phone or widening the window turns it back. On a wider screen a graph too wide for its box opens at
  a size you can read, from the left; drag to see the rest.

## Safety

The page can show your agents' work, so it is built like something that could leak it.

- **Your machine only.** The server listens on `127.0.0.1` and answers only requests addressed to it by its own name
  (`127.0.0.1`, `localhost` or `[::1]` with its port), which stops a web page elsewhere reaching it through DNS tricks.
- **A token per start.** Every request needs the token from the printed address. It travels in the address fragment
  (the part after `#`, which a browser never sends to a server); the page reads it once, removes it from the address
  bar and keeps it in memory, and sends it as a header. Reloading the page therefore asks for the address again. Do not
  share the address while the server runs.
- **What it may change.** The server itself starts nothing and writes nothing. `indaba ui` gives it the work to do:
  write the logging settings (the Settings screen), start and stop runs, save a workflow file it lists, and change the
  list of workflows (details, hide, copy, import a folder, remove from the list; see Workflows above). Every change needs
  the token and must come from the page itself: a request without the page's own `Origin`, which a browser always sends
  on a write, is refused even with the token. To run, save or act on a workflow the page sends an id from the list, never
  a path (only **Import a folder** sends the path you typed, which is resolved and shown back before anything is added);
  the server looks the id up in a fresh
  search, and builds the command from its own values only. A save replaces only the file that id names, inside its
  project, through a temporary file and a rename, so the file is always one whole version; the text of a workflow is
  never written to the log.
- **Text stays text.** Everything a run produced (agent output, commands, messages) is shown as plain text: no HTML, no
  links, and terminal escape sequences are removed by the server first. The page loads nothing from the internet (no
  fonts, scripts or analytics), and a Content-Security-Policy forbids it.
- **What it logs.** Like every command, `indaba ui` appends to the project's log (`.indaba/logs`, see `--log-level` and
  `--log-dir`): the server's start and stop with its address but never the token, each refused request (method, the path
  without any query, status and reason), each stream opening and closing, and anything that failed. It never logs a
  request body or the `Authorization` header. A failure is also printed in the terminal; refused requests are not, so a
  page left open after a restart does not fill it.
- **Third-party code.** The page bundles a few open-source libraries and fonts; their licences ship with it, in
  `page/THIRD-PARTY-LICENSES.txt` inside the `@indaba/server` package.
- **No secrets in what it reads.** A value of an environment variable named like a key, token, secret, password or
  credential is replaced by `[redacted]` before a run writes its trace, so it is not in the files the page shows.

## Messages that replace the page

| Message | What to do |
| :--- | :--- |
| **This page needs its address** | The address had no token, or the server refused it (it was started again, so its token changed). Open the address the terminal printed |
| **The server stopped** | Nothing answers at the address. Start it again, then open the new address |
| **This page is older than the server** | The server was updated while the page was open. Reload |
| **Run not found** | No run has this id, perhaps because its trace was deleted. Go back to Runs |

Messages in the Run a workflow panel:

| Message | What to do |
| :--- | :--- |
| **This workflow has problems, so it cannot run** | Fix the problems listed, then try again |
| **The most runs started here at once are already going** | Wait for one to end, or stop one |
| **Missing**, **Critical**, **Needs you** in the list of what the run needs | The run would probably fail without it (Critical), a program, key or file is not there (Missing), or only you can say whether it is so (Needs you; press **Confirm for this run**). Fix it and press Run again, or start anyway |
| **Your confirmation could not be saved** | Your user configuration folder cannot be written; the run does not start until it can |
| **The run did not start** | It shows what the run printed, up to 2000 characters; correct the cause and try again, or change the answers |
| **This run was recorded before Indaba wrote down which step waits for which** | A run from an earlier version: its steps are shown in the order they ran, with no arrows, and what a failure does is unknown |

## Not there yet

From [`specs/web-app`](../specs/web-app/spec.md) and [roadmap.md](roadmap.md), in the order they are planned: a
published `@indaba/server` that installs, so `indaba ui` works from npm; a health column on the Workflows screen (it needs the health
report); the **Resume** buttons on the page; "run this step"; answering
an agent's questions; applying or discarding a run's changes.

Working on the page itself: [web-view-development.md](web-view-development.md).

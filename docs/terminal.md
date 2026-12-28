# The terminal app

Indaba has a full-screen view in the terminal. It comes with `indaba` (the package `@indaba/tui`), needs no server, and
shows the same runs the [web view](web-view.md) shows. It has two screens: **Home**, the runs of the project, and the
**dashboard** of one run.

## The full screen

Home, the dashboard, `indaba settings` and the questions of `run --tui` fill the terminal and draw on its alternate
screen, so what was in your scrollback is there again when you leave. From 12 rows up each area has a frame with its title
in the top border; below that the frames are left out and a single line divides the areas. The smallest size is 40 by 8.
The bottom line names the keys that matter most, keeps `?` and `q` in sight, and leaves out whole keys rather than cutting
one when the terminal is narrow.

## Home: bare `indaba`

![Home: the figures of the last seven days, the runs and the selected run](assets/tui-home.svg)

On a terminal, `indaba` with no arguments opens Home: the runs of the project, newest first, each with a mark and a word for
its state, its workflow (with `@step` for where a running, failed or escalated run is), how long it took, when it started
and what it cost. A column that does not fit is left out whole. From 80 columns the details of the selected run sit beside
the list, and below that under it: its goal when the run recorded one, why a cost is partial or unknown, and what you can
do with it.

From 14 rows up a line above the list counts the active runs, the runs that need attention (escalated), and the success
rate and total cost of the runs that started in the last seven days. It follows the workflow filter (`v`) and no other. A
window with no finished run says so instead of showing a rate, and a cost that is not all known is "at least" or "unknown",
never zero.

| Key | Does |
| :--- | :--- |
| `Up k` | previous run |
| `Down j` | next run |
| `Enter` | open the run |
| `n` | start a workflow |
| `s` | stop a run started here |
| `R` | run the selected run's workflow again |
| `w` | manage the workflow list |
| `f` | filter by state |
| `v` | filter by workflow |
| `/` | search id, workflow and goal |
| `x` | clear the filters |
| `r` | refresh the list |
| `?` | show or hide this help |
| `q` | quit |

`R` asks first, then starts the workflow as `n` would, with the same checks and confirmations. The inputs of the earlier
run are not replayed. When several workflows have that name, the list opens narrowed to it so you choose.

Without a terminal (a pipe, CI), or with `INDABA_NO_TUI=1`, bare `indaba` prints "No command given." and the usage, exit
status 2, as it always did. `INDABA_ASCII=1` draws with ASCII characters only and `NO_COLOR` turns colour off; states are a
symbol and a word, never colour alone.

## Starting a run from Home

1. Press `n`. The workflows of the project are listed; an invalid one is marked and cannot be started. `/` filters, `h` shows
   hidden ones.
2. Press `Enter`. When something needs a look (a missing program or key, a file that is not there, a decision only you can
   make) it is listed first; ready items are counted, not listed. `c` confirms the selected item for this run only, and
   `Enter` starts anyway: the report never stops a start.
3. A second question says what the workflow will use (runners, commands, what agents may change). `y` confirms.
4. A workflow with steps at the level `full` asks again on its own screen, with its own key (`a`), and a file that changed
   since you looked asks again and says so.

The run starts as a program of its own and opens in the dashboard. Leaving that dashboard with `q` asks whether to detach
(`d`, the run keeps going; `indaba watch <run>` picks it up again), cancel it (`c`) or stay (`n`).

A workflow that declares `inputs` asks for them first, before the report and the confirmations, one question at a time.
`Enter` on an empty answer keeps the default of an input that has one, and for a list or a longer text an empty first line
does the same. `Esc` closes the questions and nothing starts. A refused value is asked again with the reason, and your
other answers are kept.

## The workflow list: `w`

![The workflow list with the details of the selected workflow](assets/tui-workflows.svg)

Each entry has its project and name, a word when it is not valid, up to three tags (then `+N`), and its file on the line
below. The list of `n`, from which a run is started, has the same rows and the same filters.

`w` opens the list of every workflow Indaba knows of in the folders it covers, the same list as `indaba workflows` and the
**Workflows** screen of the web view, and it makes the same changes through the same control, so the three agree. Hidden
entries are off the list until `h` shows them; a hidden, missing or invalid entry says so in a word. A line of news about
the last change stays at the bottom until the next key.

| Key | Does |
| :--- | :--- |
| `j` `k` | move |
| `Enter` `n` | start the selected workflow, if it is valid and not hidden |
| `/` | search by name, project, file or tag |
| `f` | filter by state: all, valid, has errors (invalid or missing), hidden |
| `p` | filter by project |
| `t` | filter by tag |
| `h` | show or hide the hidden entries |
| `Space` | check or uncheck the entry, at most 50 |
| `P` `T` `X` | for the checked entries: assign a project, add tags, hide |
| `x` | hide or show the selected entry |
| `e` | edit its name, project and tags (`Tab` moves between them, `Enter` saves, `Esc` cancels) |
| `c` | copy it into another folder of the list, under a name you may choose, and see what to review in the copy |
| `a` | add a folder: the path is shown back as Indaba resolved it, with how many workflows it holds, and `y` adds it |
| `s` | look at every folder again and say what changed |
| `d` | take a missing entry (or one added by path) off the list; `y` confirms |
| `r` | read the list again |
| `Esc` | back to the runs |

In the edit dialog an emptied name or project goes back to its default (the workflow's own name, the folder's name); only
what you changed is saved. Nothing here writes to a workflow file: the list keeps its own notes beside it, and a copy is a new
file made by the registry. Taking an entry off the list never deletes the file.

## The dashboard of a run

`Enter` on a run, `indaba watch latest`, or `indaba run <file> --tui` opens it: the steps on the left, the selected step's
output on the right (stacked below 80 columns). The line at the top names the workflow, the state, when it started, how
long it has taken, the start of the run id and what it cost; a narrow screen leaves out parts of it, never the state or the
cost. Until you press a key the selected step is the one that is running, else the last failed or escalated one, else the
first.

- **Where the arrow keys are.** From 12 rows up every area has a title: `▶ Steps`, `▶ Detail: <step>`, `▶ Board`. The one
  with the arrow keys has a bright frame and its title starts with `▶` (`>` with `--ascii`), and the bottom line names the same area and says
  where `tab` goes next. `tab` and `shift-tab` visit the steps, the detail and the board at every width.
- **Attempts.** A step that ran more than once shows one tab per attempt; `,` and `.` move between them. The latest is
  shown first. Under the tabs, **What happened** lists each call of the attempt with its command or label, its runner, how it
  ended (`√ 0`, `× 1`) and how long it took.
- **Searching the output.** `/` searches the selected step's output; `Enter` goes to the first match, `n` and `N` to the next
  and previous, `Esc` clears. Matching lines are marked in the left margin. `w` wraps long lines or cuts them.
- **Cost.** `c` shows the total, why it is partial or unknown, the model calls, and for each step its calls, tokens, cost
  and share of the known total. A step with an unknown cost has no bar. `o` or `c` goes back.
- **A pane for each running step**, above the detail, when the terminal has room: its state, attempt, cost and the tail of its
  output. `[` and `]` move between them; `Enter` or `z` enlarges one and `Esc` puts it back. The line under the block says how
  many are running (`Running steps 2 of 5`).
- **Reasoning.** `r` shows the model's reasoning for the step instead of its output (for the runners that stream it), `o`
  goes back; each keeps its place.
- **The board.** `b` opens the notes between steps, and for a run with parallel steps the intents and contracts the steps
  agreed (see [parallel-steps.md](parallel-steps.md)).
- **Following.** `f` follows the newest output; `PgUp` and `PgDn` scroll; `g` and `G` go to the first or last step.
- **Markdown.** What an agent writes is drawn, not shown as its marks: headings (with a line under them, so they stand out
  with no colour), bold, italic, `code`, bullet and numbered lists whose wrapped lines continue under the text, quotes,
  fenced code blocks (never cut inside a word unless one word is wider than the pane), rules and links, which show their
  text and then their address. Anything else is shown as written. `m` shows every reply as the agent wrote it, and `m`
  again draws it; the footer says which one the key gives (`m source` or `m drawn`). The output of a shell command is
  never drawn. A `mermaid` block is shown as code, with a line saying that it is drawn in the web view (`indaba ui`).
- **A debate step** shows its outcome and rounds in both the output and the reasoning view. Its output is shown one call at
  a time, each under a header that names who spoke, the runner and model, the round and the kind of message, such as
  `── agent1 · claude-code (sonnet) · round 2 · AGREEMENT`. A step with one call has no header. When the agent tool ran
  another model than the one the workflow asked for, a line marked `!` says so, such as
  `! agent2: asked for haiku; claude-code ran claude-sonnet-5-5`, under that call's header (or above the output of a
  single call). `indaba run` and `indaba quick` print the same line under the step, at every verbosity.

The full table of keys is in the [playbook](playbook.md#reading-the-board), and `?` lists them in the terminal.

## Without the full screen

`indaba watch --plain` prints lines instead, which is also what you get without a terminal or when the dashboard cannot be
loaded (it says why). It ends with the board when the run has one, and the exit status mirrors the run: 0 completed, 1
failed, 2 escalated, 130 cancelled, 3 when the files end without a final state or the run goes quiet.

## See also

- [Getting started](cli.md#watch) for the options of `watch` and `run --tui`
- [The web view](web-view.md) for the same runs in a browser, and for editing workflows

# The terminal app

Indaba has a full-screen view in the terminal. It comes with `indaba` (the package `@indaba/tui`), needs no server, and
shows the same runs the [web view](web-view.md) shows. It has two screens: **Home**, the runs of the project, and the
**dashboard** of one run.

## Home: bare `indaba`

On a terminal, `indaba` with no arguments opens Home: the runs of the project, newest first, each with a mark and a word for
its state, its workflow, when it started and what it cost. From 80 columns the details of the selected run sit beside the
list.

| Key | Does |
| :--- | :--- |
| `↑` `↓` or `k` `j` | previous or next run |
| `Enter` | open the run in the dashboard |
| `n` | start a workflow |
| `s` | stop a run started here |
| `w` | manage the workflow list |
| `r` | refresh the list |
| `?` | show or hide the keys |
| `q` | quit |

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
(`d`, the run keeps going; `indaba watch <run>` picks it up again), cancel it (`c`) or stay (`n`). A workflow that needs
inputs cannot be started from Home yet: use `indaba run`, which asks for them.

## The workflow list: `w`

`w` opens the list of every workflow Indaba knows of in the folders it covers, the same list as `indaba workflows` and the
**Workflows** screen of the web view, and it makes the same changes through the same control, so the three agree. Hidden
entries are off the list until `h` shows them; a hidden, missing or invalid entry says so in a word. A line of news about
the last change stays at the bottom until the next key.

| Key | Does |
| :--- | :--- |
| `j` `k` | move |
| `/` | filter by name, project, file or tag |
| `h` | show or hide the hidden entries |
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
output on the right (stacked below 80 columns).

- **Where the arrow keys are.** From 12 rows up every area has a title row: `▶ Steps`, `▶ Detail: <step>`, `▶ Board`. The one
  with the arrow keys is inverse and starts with `▶` (`>` with `--ascii`), and the bottom line names the same area and says
  where `tab` goes next. `tab` and `shift-tab` visit the steps, the detail and the board at every width.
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

- [Getting started](getting-started.md#the-home-screen-bare-indaba) for the options of `watch` and `run --tui`
- [The web view](web-view.md) for the same runs in a browser, and for editing workflows

# The command line: every command and option

This page lists what `indaba <command> --help` prints, in one place. The help of the installed version is the final word:
this page was taken from it, and `indaba <command> --help` is how to check it for the version you have.

```bash
indaba <command> [options]
```

The workflow file defaults to `.indaba/workflow.ai.yml`. A wrong option, an unknown runner or a level a runner cannot hold
is a usage error: exit 2, before anything starts.

## Options every command accepts

| Option | Meaning |
| :--- | :--- |
| `--log-level <level>` | `error`, `warn`, `info` or `debug` (default `info`; or `INDABA_LOG_LEVEL`) |
| `--log-dir <dir>` | Folder of the log files (default `.indaba/logs`; a relative one stays in the project) |
| `-h`, `--help` | Show help |
| `-V`, `--version` | Show the version |

`--plugin <specifier>` is not on this list: it loads a plugin first (a file path, or a package name whose default export is an Indaba plugin; repeatable) and only `validate`, `plan`, `run`, `quick`, `catalog` and `workflows` accept it. `schema`, `watch`, `report`, `settings` and `ui` refuse it. The overview printed by `indaba --help` says "Every command accepts --plugin"; that sentence is wrong.

More logging settings are in the `logging:` section of `indaba.config` ([logging.md](logging.md)).

## Commands

| Command | What it does |
| :--- | :--- |
| [`validate [file]`](#validate) | Check a workflow file and print every problem |
| [`plan [file]`](#plan) | Show the execution order without running it |
| [`run [file]`](#run) | Execute a workflow |
| [`resume <run-id>`](#resume) | Resume a failed or escalated run from the step that stopped it |
| [`quick <goal>`](#quick) | Run one goal with the agents you name, without a workflow file |
| [`graph`](#graph) | Show which features changed which files, read from git history |
| [`watch [run]`](#watch) | Follow or read a run from the files it writes |
| [`report [run]`](#report) | Gather the log, trace and environment of a run into a folder |
| [`settings`](#settings) | Show or change the logging settings of the project, or turn on assistant models |
| [`ui`](#ui) | Open the web view of the runs on this machine |
| [`schema`](#schema) | Print the JSON Schema of the workflow file |
| [`catalog`](#catalog) | List the runners, guard types and arbiters this installation offers |
| [`workflows`](#workflows) | List, scan, annotate and copy the workflows of your folders |

## validate

`indaba validate [file] [--input <name>=<value>]...`

Checks a workflow file and prints every problem found. A workflow that asks for inputs needs no values to be checked;
values given with `--input` are checked as `indaba run` would check them.

| Option | Meaning |
| :--- | :--- |
| `--input <name>=<value>` | A value for an input the workflow asks for. Repeatable |
| `--plugin <spec>` | Load a plugin. Repeatable |

## plan

`indaba plan [file] [--explain] [--json] [--input <name>=<value>]...`

Shows the execution order, which inputs the workflow asks for and which are still missing.

| Option | Meaning |
| :--- | :--- |
| `--explain` | Under each step, the value of each setting that decides what it may do and when it stops, where each value comes from (the file and its line, the role, the defaults block, or Indaba), and what the step does not have. A gap is a fact: it never changes the exit code |
| `--json` | Print that explanation as JSON and nothing else on stdout (schema `indaba.plan-explain`, version 1); implies `--explain`. Problems go to stderr |
| `--input <name>=<value>` | A value for an input. Repeatable |
| `--plugin <spec>` | Load a plugin. Repeatable |

## run

`indaba run [file] [options]`

Executes a workflow. Exit codes: 0 completed, 1 failed (also any error), 2 escalated or a usage error, 130 cancelled.

Press Ctrl+C once to cancel a run: the running step is stopped and worktrees are removed. A second Ctrl+C gives up on the run after it writes the last log records (for at most 2 seconds), and a third leaves at once. With `--tui`, a form asks for the inputs you did not give with `--input` before the dashboard opens, and `Esc` cancels the run before anything starts. The run's own output goes to the files described under [What a run leaves behind](#what-a-run-leaves-behind), so `-v` has no effect with `--tui`.

| Option | Meaning |
| :--- | :--- |
| `-w`, `--workdir <dir>` | Project directory the workflow runs against (default `.`) |
| `--task-id <id>` | Task id; names the worktree and the trace |
| `--timeout <secs>` | Per-step timeout in seconds (default 900) |
| `--max-fan-out <n>` | The most instances one `for_each` step may add (default 8; `INDABA_MAX_FAN_OUT` or `parallel.max_fan_out` in `indaba.config` set it too). A workflow cannot raise it |
| `--parallel <n>` | How many steps may run at once (default 1; `INDABA_PARALLEL` or `parallel.max_steps` in `indaba.config` set it too) |
| `--discussion-dir <dir>` | Where the messages of each debate are kept for the web view (default `.indaba/discussions`) |
| `--plugin <spec>` | Load a plugin. Repeatable |
| `--source-path <path>` | The workflow file to record for a resume, relative to `--workdir`, when the file that is run is a copy. It is recorded and never opened by this run |
| `-v`, `--verbose` | Print the cost of each span; `-vv` also streams agent output |
| `--tui` | Run in a process of its own and show it as a dashboard (needs a terminal and `@indaba/tui`). Closing it asks whether to detach (the run goes on) or cancel |
| `--permissions [<step>=]<level>` | Lower what agents may do in this run: `read`, `edit` or `full`. Repeatable. It never raises a level and never writes the file; a step with no level takes only `read` |
| `--allow-full-access` | Acknowledge the steps at level `full` when there is no terminal to ask at |
| `--confirm <id>` | Confirm an item of the readiness report that only you can judge. Repeatable; the run starts either way |
| `--input <name>=<value>` | A value for an input the workflow asks for. Repeatable; a list input is given by repeating it. An input left out is asked for at a terminal; with none, the run does not start (exit 2) |
| `--input-file <name>=<path>` | The value of a text input, read from a file inside the project |

## resume

`indaba resume <run-id> [file] [options]`

Resumes a failed or escalated run from the step that stopped it, as a new run that names the old one. The steps that
completed are not run again: their status, their board entries and, for isolated steps, their changes are carried into
the new run. The original run's files are never changed. The run id is the name of the trace file under `.indaba/traces/`.

The workflow file is the one the run recorded; name `file` to use another. A change to the stopping step or a later one
is allowed. A change to a step that is reused, or to the shared settings of the file, refuses the resume. Values of
inputs that are not of type `text` are taken from the recorded run; give `text` inputs again, with the same value.

What a reused step did outside the checkout (a shell command that published, migrated or sent something) is not undone,
verified or repeated. A shell step that stopped the run starts again from its first command, so Indaba lists its commands
and asks first.

A refusal prints a code and a sentence on stderr and starts nothing. Exit codes: 0 completed, 1 failed or refused,
2 escalated, or an answer is needed and cannot be asked for, 130 cancelled. Only runs made by a version that records
what a resume needs can be resumed. The server of `indaba ui` offers the same resume
([the web view](web-view.md#resume-over-the-local-server)).

**Trusting the records.** A resume applies the patches under `.indaba/`, and Git shows no change there. A run that
fails or escalates is therefore sealed with a key in your configuration folder (`indaba/run-seal.key`, beside the
folder described under [Logging](logging.md), outside every project). Records that were changed, a run made by an earlier
version, and a run of another user or machine do not match, and the resume is refused as `records_unverified`.
`--trust-records` continues anyway; use it only if you know who can write the project folder. A program that runs with
your own rights can read the key, so the seal does not protect against it.

The seal also covers the declared `outputs` of completed steps as they lie in the project. When only those changed, the
refusal names them; `--trust-records` continues if the edit is yours.

The plan says when the run was already resumed. It lists the files that the restored changes write. It also names each reused step that a retry could run again,
with the step whose failure would send the work back to it.

| Option | Meaning |
| :--- | :--- |
| `--from <step>` | The step the run stopped at. Given so a script says what it expects; any other step is refused |
| `--yes` | Acknowledge that a shell step that stopped runs again from its first command, when there is no terminal to ask at |
| `--check` | Say whether the run can be resumed and what would happen, and start nothing (exit 0 or 1) |
| `--trust-records` | Resume although the records of the run carry no matching seal (see below) |
| `-w`, `--workdir <dir>` | Project directory of the run (default `.`) |
| `--task-id <id>` | Task id of the new run; names the worktree and the trace |
| `--timeout <secs>` | Per-step timeout in seconds (default 900) |
| `--parallel <n>` | How many steps may run at once (default 1) |
| `--max-fan-out <n>` | The most instances one `for_each` step may add |
| `--discussion-dir <dir>` | Where the messages of each debate are kept for the web view |
| `--plugin <spec>` | Load a plugin. Repeatable |
| `-v`, `--verbose` | Print the cost of each span; `-vv` also streams agent output |
| `--tui` | Show the resumed run as a dashboard (needs a terminal and `@indaba/tui`) |
| `--permissions <level>` | Lower what agents may do in this run, as for `run` |
| `--allow-full-access` | Acknowledge the steps at level `full` when there is no terminal to ask at |
| `--confirm <id>` | Confirm an item of the readiness report that only you can judge. Repeatable |
| `--input <name>=<value>` | A value for an input the workflow asks for. Repeatable |
| `--input-file <name>=<path>` | The value of a text input, read from a file inside the project |
| `--source-path <path>` | The workflow file to record, relative to `--workdir`, when the `file` that is resumed is a copy |

## quick

`indaba quick <goal> --agent <runner>[:<model>]... [options]`

Runs one goal without a workflow file. One agent runs it once; two or more debate it, and you rule when they do not
agree. Indaba never chooses an agent or a model for you. The workflow is built from these options and checked like a file.
Put `--` before a goal that starts with `-`.

With one agent, what it writes is printed as it arrives, redacted, a line at a time. A debate prints the step states and
where its transcript is.

| Option | Meaning |
| :--- | :--- |
| `--agent <runner>[:<model>]` | An agent (repeatable, required): the runner, and the model after the first `:` |
| `--goal-file <path>` | Read the goal from a file inside the project, instead of the argument |
| `--file <path>` | A file inside the project every agent is told to read first. Repeatable |
| `--permissions <level>` | What the agents may do: `read` (default), `edit` or `full`. `edit` and `full` are for one agent only |
| `--write <glob>` | What an agent at `edit` may change. Repeatable; required by `edit`, refused otherwise |
| `--plan` | Show what would run, and start nothing |
| `--save <file>` | Write the workflow to a new file inside the project (never over an existing one); with `--plan`, only save and show |
| `-w`, `--workdir <dir>` | Project directory the agents work in (default `.`) |
| `--timeout <secs>` | The limit of each call to an agent, in a debate too (a whole number from 1 to 86400) |
| `--tui` | Run it as a dashboard (needs a terminal and `@indaba/tui`) |
| `--plugin <spec>` | Load a plugin. Repeatable |
| `-v`, `--verbose` | Print the cost of each span; `-vv` also streams agent output, which one agent's run does anyway |
| `--allow-full-access` | Acknowledge `--permissions full` when there is no terminal to ask at |
| `--confirm <id>` | Confirm an item of the readiness report that only you can judge. Repeatable |
| `--discussion-dir <dir>` | Where the messages of a debate are kept for the web view (default `.indaba/discussions`) |

## graph

`indaba graph [options]`

The command shows which features changed which files and which files change together, read from the git history of the
project. It works on any repository without a workflow file, changes nothing outside its cache under `.indaba/graph`,
calls no model and sends nothing anywhere. Author names and addresses are never read, and a partial clone is refused.

The command groups the commits as the Graph screen saved for the project, and `Auto` is the default. `--group` and
`--shared` override the saved choice for one run and save nothing, while choices made by hand still apply (except with
`releases`). If the saved file cannot be read, the command prints `The saved grouping could not be read, so Auto is
used.` to the error output.

With `Auto`, a commit belongs to one feature. A choice of that commit wins, and a choice of its files or folders wins over every rule below except the trailer. The first rule that applies is: an `Indaba-Feature:` trailer (recorded);
the one `specs/<name>/` folder it changes; a project folder (`layout`) detected by `Auto` when one module holds strictly
more than half of the commit's files that lie in modules; the branch a merge brought it in from (integration, release
and housekeeping branch names fall through); a ticket id in the subject (a trailing `(#n)` is ignored); the scope of a
conventional commit (non-feature scopes such as `release`, `docs`, `ci`, `deps`, `chore` or `main` fall through); or
`unsorted`. Every rule after `Indaba-Feature:` is a guess, and the text output marks each guessed feature with its rule
ids, such as `(guessed: layout)`.

In the text overview (when the repository has commits and neither `--file` nor `--feature` is passed), the second line
directly below `{project}: … commits, … features, … files` states how the commits are grouped. A count of one uses a
singular noun.

- With `--group specs`, it prints `Grouping by specs: {n} spec folders, such as {a} and {b}. A commit that states its feature keeps it.`, or `Grouping by specs: no spec folder was found, so only stated and chosen features are used.`
- With `--group folders` or `packages`, it prints `Grouping by {mode}: {n} {folders}, such as {a} and {b}, hold {covered} of {considered} files, not counting docs, tests and tooling folders.`, or `Grouping by folders: no folders were found, so only chosen features are used.` (`packages` likewise).
- With `--group releases`, it prints `Grouping by releases: {n} releases, the newest {a}. Each holds the commits since the tag before it.`, or `Grouping by releases: there is no tag, so every commit is unreleased.`
- With `--shared each` and any mode but `releases`, it adds `A commit that touches several features counts in each.`

With `Auto` it states which project folders were chosen and why:

- When a folder tier qualifies (`packages`, `module folders`, `source folders` or `top-level folders`), it prints `Auto grouping: {n} {folders}, such as {a} and {b}, hold {covered} of {considered} files, not counting docs, tests and tooling folders. Other rules also apply.`
- When fewer than 6 considered files exist, it prints `Auto grouping: no project folders are used, because there are fewer than 6 files to judge, not counting docs, tests and tooling folders. Other rules still apply.`
- When no folder tier qualifies otherwise, it prints `Auto grouping: no project folders are used, because no clear set of modules was found. Other rules still apply.`

With `--json` and neither `--file` nor `--feature`, the command prints the `WorkGraph` object (`version: 1`), which
includes `grouping` (`{ mode, shared, choices, layout, modules, covered, considered, examples, reason? }`, where
`choices` holds `{ mode, count, examples }` for every mode), `moduleFolders` (`[{ folder, name }]`,
sorted by `folder`), and on each feature commit member an optional `fileModules` list (`[{ path, module }]` for the
commit's files that lie in a module, omitted when none do or on a claimed merge commit) and an optional `paths` list
(the commit's files counted in that feature, present only when the commit counts in several). `--file <path> --json` prints
`{ version, path, grouping, features, pairs }`, and `--feature <name> --json` prints `{ version, grouping, feature }`.
Time spans given with `--since` and `--until` reuse the `grouping` and `moduleFolders` detected from the whole history
read.

The exit status is 0 on success, 2 for a mistake in the options or a folder that is not a git repository, and 1 for
anything else.

| Option | Meaning |
| :--- | :--- |
| `-w`, `--workdir <dir>` | A folder inside the repository (default `.`) |
| `--file <path>` | The features that changed this file, and the files that change with it |
| `--feature <name>` | The commits and files of one feature |
| `--since <date>` | Only commits made on or after this day (`YYYY-MM-DD`, UTC) |
| `--until <date>` | Only commits made on or before this day |
| `--group <mode>` | Group by `auto`, `specs`, `folders`, `packages` or `releases` (default: what the web view saved) |
| `--shared <count>` | Count a commit that touches several features in one of them or in each: `one`, `each` |
| `--json` | Print the answer as JSON |
| `--open` | Show the graph in the web view (needs `@indaba/server`); serves until Ctrl+C. Takes only `--workdir` |

## watch

`indaba watch [run] [options]`

Follows a run from the files it writes under `.indaba/traces`, or reads a finished one. With no run it lists them, newest
first. A run is its 32-character id (printed when it ends), a unique start of it, or `latest`. On a terminal a run opens as
a dashboard (`q` quits, `?` lists the keys); anywhere else, and with `--plain` or `--output`, it prints lines.

Exit status mirrors the run: 0 completed, 1 failed, 2 escalated, 130 cancelled, 3 when the files end without a final state
or the run goes quiet.

| Option | Meaning |
| :--- | :--- |
| `-w`, `--workdir <dir>` | The project directory (default `.`) |
| `--plain` | Line-oriented output, even on a terminal that could show the dashboard |
| `--ascii` | Draw the dashboard without box or arrow characters |
| `--output` | Also print each line of output a step streams |
| `--thoughts` | Also print the model's reasoning, where the runner streams it, as `[thought]` lines (`--plain` only) |
| `--replay` | Replay a finished run with its original timing |
| `--speed <n>` | Replay speed: 1 (as it happened) or 10 (default 1) |
| `--stale <secs>` | Give up on a run that writes nothing for this long (default 120) |
| `--color` | Colour the states (never the only sign of one); `NO_COLOR` turns it off |

## report

`indaba report [run] [options]`

Gathers what someone helping you needs about one run into a folder: the log lines of the processes that ran it, the run's
trace and events, the workflow file, `indaba.config` and the environment. Everything is redacted the way the log is.
Nothing is sent anywhere. A run is its 32-character id, a unique start of it, or `latest` (the default).

| Option | Meaning |
| :--- | :--- |
| `-w`, `--workdir <dir>` | The project directory (default `.`) |
| `--workflow <file>` | The workflow file to include (default `.indaba/workflow.ai.yml` when it exists) |
| `--out <dir>` | Where the folder is made (default `.indaba/reports`; a relative one stays in the project) |

## settings

`indaba settings assistant [--plain]` lists the models found on this machine that the
[workflow assistant](workflow-assistant.md) can use. On a terminal it asks which to turn on, shows where your content
would go and, once you confirm, writes them to your own `assistant.yml`. With `--plain`, or without a terminal, it only
prints.

`indaba settings [options]`

Shows and changes the logging settings of the project (the `logging:` section of `indaba.config`). On a terminal, with
`@indaba/tui` installed, it opens the Settings screen; anywhere else, and with `--plain`, it prints the settings in use. A
collector's credential is entered as the name of an environment variable; its value is never shown or saved.

| Option | Meaning |
| :--- | :--- |
| `-w`, `--workdir <dir>` | The project directory (default `.`) |
| `--plain` | Print the settings instead of opening the screen |
| `--ascii` | Draw the screen without box characters |

## ui

`indaba ui [options]`

Opens the web view of the runs on this machine ([web-view.md](web-view.md)). The address carries a token and works only on
this machine. Stop with Ctrl+C; closing it stops the runs it started.

| Option | Meaning |
| :--- | :--- |
| `--root <dir>` | A project whose runs to show. Repeatable (default: the current folder) |
| `--discussion-dir <dir>` | Another folder with the kept messages of debates. Repeatable (default `.indaba/discussions`) |
| `--port <n>` | The port to listen on (default: a free one) |
| `--no-open` | Print the address and do not open the browser |

## schema

`indaba schema`

Prints the JSON Schema (draft 2020-12) of the workflow file, for an editor or a form. It states the structure only; rules
across fields (a role must exist, no cycle, a runner must be registered) are what `indaba validate` checks. No options.

## catalog

`indaba catalog [--json] [--plugin <specifier>]...`

Prints what this installation offers a workflow: runners, guard types and arbiters, each with one line, and the values a
workflow field may take. `--plugin` loads plugins first, so what they add is listed.

| Option | Meaning |
| :--- | :--- |
| `--json` | Print JSON instead of text; its `catalog` field is the version of that shape |
| `--plugin <spec>` | Load a plugin. Repeatable |

## workflows

`indaba workflows <list | scan | add | annotate | remove | copy> [options]`

The workflows of this folder and of the folders you added, with their state and last run. The files stay the workflows: the
list only points at them, and nothing here deletes or rewrites one. An `<id>` is the start of an entry's id, as `list`
shows it. `--plugin <spec>` (repeatable) loads plugins first.

| Subcommand | What it does |
| :--- | :--- |
| `list [--all] [--json]` | Scan, then list them (`--all` shows hidden ones) |
| `scan [--json]` | Look at every folder again and say what changed |
| `add <folder-or-file>` | Add a folder to look in, or list one file with another name |
| `annotate <id> [--name <n>] [--project <p>] [--tag <t>]... [--no-tags] [--hide \| --show] [--clear-name] [--clear-project]` | Your name, project, tags or hidden flag for an entry; the file is untouched |
| `remove <id>` | Take an entry out of the list (a missing file, or one added by path) |
| `copy <id> --to <folder> [--name <n>]` | Copy the file into a folder, never over another, and say what to review |

## What a run leaves behind

| Path (under the project directory) | Content |
| :--- | :--- |
| `.indaba/traces/<traceId>.events.jsonl` | The run as it happens: span starts and ends, step status changes and the output and the reasoning steps stream (credentials redacted, 2 MiB at most between them). `indaba watch` reads it |
| `.indaba/traces/<traceId>.jsonl` | One JSON object per ended span: the task, each step, each agent call or command, with `gen_ai.*` attributes, token counts and cost where known. Safe to read and diff; it never contains secrets |
| `.indaba/traces/<traceId>.calls/` | The whole reply of each agent call, and the files its tool says it read or searched (see [Records of agent calls](#records-of-agent-calls)) |
| `.indaba/worktrees/<taskId>` | The git worktree of an isolated step. It exists only while the run is going and is removed when it ends, however it ends |
| `.indaba/artifacts/<step>.transcript.md`, `<step>.ruling.md` | The messages of a debate step and, when an arbiter ruled, its ruling |
| `.indaba/discussions/<traceId>.<stepId>.json` | The same messages of a debate, per run, for the web view to show (redacted, control sequences dropped). `indaba run --discussion-dir <dir>` keeps them elsewhere |
| `.indaba/runs/<traceId>/` | What each completed step added to the run's worktree, as patches, so [`indaba resume`](#resume) can rebuild it. Kept for a run that did not complete and removed when it completes. A run that fails or escalates also gets a `seal.json` there (see [resume](#resume)). The patches are your code; delete the folder when you no longer want to resume |
| `.indaba/run-inputs/` | For a run started from `indaba ui`: the copy of the confirmed workflow file that the run reads |
| `.indaba/registry/` | The list of `indaba workflows` for this folder (with its own `.gitignore`, so it stays on this machine) |
| `.indaba/logs/`, `.indaba/reports/` | The log files of every command (see [Logging](logging.md)) and the folders `indaba report` makes |
| `.indaba-decisions/<workflow>.jsonl` | **Committed, not ignored.** Every arbiter ruling, one JSON line each, and the memory that lets an identical re-run skip the debate. See [Consensus steps](workflow-format.md#consensus-steps) |
| the paths your workflow names under `artifacts` | Whatever the steps wrote there, and the diff of an isolated worktree if you named a `patch` artifact |

`.indaba/` is runtime state; add it to your `.gitignore`. `.indaba-decisions/` is not: commit it.

## Records of agent calls

The event stream cuts an output record at 4096 characters, so every agent call also leaves up to two files, named after
its span: no tool file when the runner reports no calls or none was recorded, and neither file when the runner throws, the
reply cannot be read or the limit of the run is reached. The span's `indaba.reply.file` and `indaba.tools.file` attributes name them, relative to `.indaba/traces`.

- `<spanId>.reply.txt` is the call's whole output. For `claude-code` and `antigravity` this is the final answer without
  the text between tool calls. For terminal runners it is the whole cleaned transcript.
- `<spanId>.tools.jsonl` holds one line for each file read, search and shell command the tool reported: its name, paths
  relative to the working directory (`"outside": true` when one leaves it), pattern or command line, line range and
  outcome. It never holds file content or tool output, although a command line can itself quote content. An `ok` shell
  call means that the command ran; its exit code is not recorded.

The span's `indaba.tools.report` says how much to trust the record:

| Value | Meaning |
| :--- | :--- |
| `reported` | The tool reported its calls. A count of 0 means no read, search or shell call was recorded; MCP calls and tools Indaba does not know are never recorded |
| `partial` | The stream ended early or a call never finished |
| `unknown` | The runner does not say: `codex`, `cursor`, `opencode`, command runners, `openrouter`, OpenAI-compatible endpoints, `claude-code` with `reportUsage: false`, and plugin runners that set no `toolCalls` |

What has been checked against a real tool: `claude-code` 2.1.358, and `read_file` and `run_command` of `agy` 1.6.5. The
other search tools of `agy` and every `acp` agent (`openclaw` included) were not observed, so treat their records with
care. An ACP agent that announces no call records `unknown`.

Both files are redacted before they are written. Redaction knows only the credential values Indaba was given, so a secret
an agent read from a file can appear in a reply or a command. A reply is at most 1 MiB, a call at most 1000 records, a
field at most 2048 characters and a run at most 64 MiB in all; the span says when something was cut or left out. Nothing
deletes these files.

A cost is shown only when the model's price is known and the usage was reported, or when the runner itself reported a
cost; an unknown cost is absent, not zero.

**Which runners report usage.** `openrouter` (the provider's usage frame) and `claude-code` (the CLI's own `result`
event: tokens, with the cache reads and writes counted in the input, and `total_cost_usd`) report it. An `acp` agent may.
`codex`, `antigravity`, `cursor` and `opencode` print nothing Indaba reads yet, so their calls show tokens and cost as
unknown. `claude-code` runs on pipes, not a terminal, and gives the answer to the output stream once it is known; to get
the previous plain-text call, construct the runner with `reportUsage: false` or pass your own `--output-format` in
`extraArgs`.

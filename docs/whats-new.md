# What's new

Indaba is a preview, and every release so far has been published under the `next` tag. This page says what each one
brought, newest first, and what to do when you upgrade. The [CHANGELOG](../CHANGELOG.md) has every change with its semver
class; [upgrading.md](upgrading.md) has the steps. What `latest` points to is not the same thing as the newest release:
`npm view indaba dist-tags` says where each tag is.

## 0.10.0-alpha.0 (2027-01-02)

A run that stopped can be resumed, and the terminal app is redesigned. **It holds breaking changes, hence the minor.**

- **`indaba resume`** continues a failed or escalated run from the step that stopped it.
- **`reply_is_json`** is a guard that fails a step whose reply a program cannot read.
- **Each agent call** keeps its whole reply and what it read under `.indaba/traces/`.
- **Workflow inputs** are asked for in Home and in the web view.
- **`write_file`** lets a model without tools write one file.
- **Breaking:** a retry no longer runs completed side branches again, and the terminal app has a new design.
- **Security:** a link in a parent folder could lead a write out of the working directory. `0.9.0-alpha.0` has this
  problem.

Steps: [upgrading.md](upgrading.md#to-0100-alpha0).

## 0.9.0-alpha.0 (2026-12-24)

The web view is redesigned, and a workflow can start from a goal. **It holds breaking changes, hence the minor.**

- **Redesigned screens:** Runs, the page of a run, Workflows and Graph are easier to read and to act on.
- **A new workflow from a goal** in the web view, with the assistant beside it. You can also add an agent of your own,
  such as GitHub Copilot CLI.
- **Breaking:** the workflow assistant offers the models it finds on your computer without an `assistant.yml`. Nothing is
  sent until you confirm.
- **Breaking:** a debate stops when a participant cannot run, with the outcome `participant_failed`.
- **The engine** expands `for_each` steps, routes shared paths through an owning role (`owners`), selects the context of
  each step, and has a `frozen` guard for existing tests and configs.

Steps: [upgrading.md](upgrading.md#to-090-alpha0).

## 0.8.0-alpha.0 (2026-12-18)

The work graph: see which features changed which files. **It holds breaking changes to the graph, hence the minor.**

- **`indaba graph`** reads the git history of any repository and shows the features, their files and the files that
  change together. It calls no model and sends nothing anywhere.
- **The Graph screen of the web view** draws it (`indaba graph --open`), with search, zoom, a list and a period.
- **You choose how the work is grouped** (automatic, specs, folders, packages or releases) and you can give folders,
  files and commits to a feature of your own.
- **Fixes:** a step running in its own worktree no longer fails in a project that ignores `.indaba/`, and git run in a
  step's temporary folder no longer finds the project's repository.

Steps: [upgrading.md](upgrading.md#to-080-alpha0). The page [work-graph.md](work-graph.md) explains the picture.

## 0.7.0-alpha.0 (2026-12-17)

Split credentials are redacted, and agents' replies are drawn from their Markdown.

- **Security:** a credential split across streamed chunks is now redacted before it is stored, shown, logged or given to
  plugins. Every earlier release has this problem.
- **The dashboard and the web view draw Markdown** in an agent's reply. `m` in the dashboard and **Show source** in the
  web view show the text as written.
- `StepOutput` and `StepThought` arrive redacted and in whole lines when the engine is given a `redact` function.
- Development tools with published advisories are upgraded. No published package gains or changes a dependency.

Steps: [upgrading.md](upgrading.md#to-070-alpha0).

## 0.6.0-alpha.0 (2026-12-14)

A one-agent run shows its answer. **Breaking, hence the minor.**

- **Breaking:** `indaba quick` with one agent prints what the agent writes, between the step states. Before, it printed only
  the step states unless given `-vv`.
- **Streamed output is redacted** before `run -vv` and `quick` print it, so it appears a line at a time. The `--tui`
  dashboard still redacts a chunk at a time.
- **`w` on Home manages the workflow list**: hide, edit, copy, add, rescan and remove entries.
- The `antigravity` runner sends its prompt on standard input, so a long prompt no longer hits the Windows command-line limit.
- `@indaba/core` gains `readMarkdown`, which 0.7.0-alpha.0 draws.

Steps: [upgrading.md](upgrading.md#to-060-alpha0).

## 0.5.0-alpha.0 (2026-12-09)

A debate without a file, and five breaking changes. **Breaking, hence the minor.**

- **`indaba quick "<goal>" --agent <runner>[:<model>]...`** runs one goal, or a debate of two or more agents, without a
  workflow file. It prints what it will send before it starts; `--plan` starts nothing and `--save` writes the workflow.
- **A debate's output is shown one call at a time** in the dashboard and the web view, under a header with the
  participant, runner, model, round and message kind.
- **A notice when an agent tool ran another model than the one asked for**, in `run`, `quick`, the dashboard and the web view.
- **Breaking:** `gen_ai.request.model` is the model asked for, and `gen_ai.response.model` the one that ran; a role's `model`
  now holds for `acp` and `openclaw`; a permission level on a debate step holds every participant; a participant refused a
  permission fails; a step at `read` is judged by what changed during it.
- Claude Code gets its prompt on standard input, so a long prompt no longer fails on Windows.

Steps: [upgrading.md](upgrading.md#to-050-alpha0). The CHANGELOG has the before and after of each.

## 0.4.0-alpha.0 (2026-11-30)

A fix, and a breaking minor because of it. **A file in your project folder could run in place of git, an agent or the
command interpreter.** Indaba now looks a program up, by name, only in the folders `PATH` names in full and outside the
project.

- A program in the project's `node_modules/.bin` is no longer found by name; write its path, or run it through `npm`,
  `pnpm` or `npx`.
- An agent gets a narrower `PATH`.
- The `claude` and `codex` presets of `acp` start outside the project.
- `@indaba/server` carries the licence, and the pseudo-terminal keeps a command as written.

Upgrade from any of `0.1.0-alpha.0` to `0.3.0-alpha.0`. Steps: [upgrading.md](upgrading.md#to-040-alpha0).

## 0.3.0-alpha.0 (2026-11-28)

Two fixes for prompts that could run as commands, and the first run that asks you things.

- **Workflow inputs.** A workflow declares what it needs (a folder, a topic, a choice, a number, yes or no, or a list);
  `--input`, `--input-file`, a question at the terminal or the form of `run --tui` supplies it. A folder outside the
  project is refused before anything starts.
- **A readiness report** before a run says which programs and keys are missing and what needs your confirmation. It informs
  and never blocks.
- **`indaba plan --explain` and `--json`** show, under each step, the value in force of each setting and where it came
  from.
- **The OpenClaw runner**, through its ACP bridge.
- **Security:** a prompt can no longer reach the shell runner, and on Windows a `.cmd` or `.bat` file is never started.

## 0.2.0-alpha.0 (2026-11-18)

Steps that run at the same time, and a home in the terminal.

- **Parallel steps.** With a limit above 1, steps get a fork each, say what they intend to change, agree a contract and
  land one at a time; agents resolve a landing that collides. The default limit is 1. See
  [parallel-steps.md](parallel-steps.md).
- **The terminal app.** Bare `indaba` opens Home; `n` starts a workflow, `s` stops a run, a pane for each running step, the
  reasoning view, and a title row that says where the arrow keys are. See [terminal.md](terminal.md).
- **Host processes are contained** (breaking): an agent or shell command gets a short list of environment variables
  instead of all of `process.env`.
- **`timeout_seconds` and `stall`** on a step, and tokens and cost from the `claude-code` runner.
- **Agent reasoning** on its own channel, shown apart from the output.

## 0.1.0-alpha.5 (2026-10-31)

The run board: steps leave each other short notes, a debate's messages land on the same board, and `indaba watch --plain`
and the dashboard show it. The playbooks for people and for agents, and `llms.txt`, arrived with it.

## 0.1.0-alpha.0 to 0.1.0-alpha.4 (October 2026)

The engine and mesh, the runners, git worktrees, OpenTelemetry traces, logging and `indaba report`, permission levels, the
debate arbiter and its decision ledger, the OpenCode runner, the terminal dashboard, and the web view (`indaba ui`) with
its Runs, Run, Workflows and Settings screens and the workflow editor as a form, a graph and text.

## Next

What is being specified and in which order is on the [roadmap](roadmap.md); the map of how the specifications depend on each
other is `specs/DEPENDENCY_MAP.md` in the repository.

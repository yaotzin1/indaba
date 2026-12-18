<p align="center">
  <img src="docs/assets/indaba-logo.svg" alt="Indaba" width="480">
</p>

# Indaba

[![npm next](https://img.shields.io/npm/v/indaba/next?label=npm%20next)](https://www.npmjs.com/package/indaba)
[![npm latest](https://img.shields.io/npm/v/indaba?label=npm%20latest)](https://www.npmjs.com/package/indaba)
[![CI](https://github.com/yaotzin1/indaba/actions/workflows/ci.yml/badge.svg)](https://github.com/yaotzin1/indaba/actions/workflows/ci.yml)
[![MIT license](https://img.shields.io/npm/l/indaba)](LICENSE)
[![Support on Ko-fi](https://img.shields.io/badge/Ko--fi-support-FF5E5B?logo=ko-fi&logoColor=white)](https://ko-fi.com/yaotzin1)

<p align="center">
  <img src="docs/assets/indaba-council.svg" alt="Six agents seated around a fire, reaching consensus" width="720">
</p>

**A council for your AI agents.** Indaba is an open-source, deterministic orchestration, debate and
observability engine for AI agents, written in TypeScript for Node 22 and newer. It runs the same on
Windows, macOS and Linux. The name is Zulu for a gathering convened to resolve a hard matter by
reaching consensus.

```bash
npx indaba@next quick "Is plan.md ready to build?" --agent claude-code --plan   # one goal, no file; --plan starts nothing
npx indaba@next validate workflow.ai.yml
npx indaba@next plan workflow.ai.yml
npx indaba@next run workflow.ai.yml
```

The first line needs no workflow file: name one agent to ask it, or two to have them debate. See
[Fastest start](docs/getting-started.md#fastest-start-one-goal-no-file).

> **Status.** A preview: `0.8.0-alpha.0` (2026-12-18) is the newest published version, under the `next` tag. The
> `latest` tag is moved after a release is checked, so `npm view indaba dist-tags` says where each one points. The API
> is not stable below 1.0. To work on Indaba, run from a checkout (see [Development](#development)).
>
> **Upgrade from `0.3.0-alpha.0` or older.** `0.4.0-alpha.0` fixed a way in which a file in your project could run in
> place of git or of an agent, and `0.3.0-alpha.0` fixed two ways in which the text of a prompt could run as commands
> on your machine (`0.2.0-alpha.0` and older are deprecated on npm). `0.4.0-alpha.0` is a breaking minor: a program is no
> longer found by name inside the project. See "Security" and "Changed" under `0.4.0-alpha.0` in the
> [CHANGELOG](CHANGELOG.md). `0.5.0-alpha.0` is a breaking minor too (five entries marked "Breaking"): see
> [Upgrading](docs/upgrading.md#to-050-alpha0). `0.6.0-alpha.0` breaks one thing: `indaba quick` with
> one agent now prints its reply ([Upgrading](docs/upgrading.md#to-060-alpha0)).
> `0.7.0-alpha.0` redacts a credential that was split across streamed chunks: if one may be in `.indaba/traces`, delete
> them ([Upgrading](docs/upgrading.md#to-070-alpha0)). `0.8.0-alpha.0` adds the work graph, and its breaking entries
> matter only if you used the graph from a checkout ([Upgrading](docs/upgrading.md#to-080-alpha0)).

**[Documentation](https://yaotzin1.github.io/indaba/)** ·
**[Getting started](https://yaotzin1.github.io/indaba/getting-started.html)** ·
[Cookbook: idea to app](https://yaotzin1.github.io/indaba/cookbook-quick-start.html) ·
[What's new](https://yaotzin1.github.io/indaba/whats-new.html) ·
[Upgrading and security](https://yaotzin1.github.io/indaba/upgrading.html) ·
[CHANGELOG](CHANGELOG.md) ·
[Roadmap](docs/roadmap.md) ·
[Support on Ko-fi](https://ko-fi.com/yaotzin1)

The site is built from [`docs/`](docs/README.md).

- **Deterministic pipelines.** A declarative workflow file is a DAG of steps with quality gates,
  filesystem guards and artifact handoffs. The engine, not a model, decides what runs next.
- **Multi-agent cross-examination.** Roles are backed by different engines (ACP agents such as
  Claude, Codex, Gemini and OpenCode; the Claude Code, Codex, Cursor, Antigravity and OpenCode CLIs; models over
  OpenRouter or any OpenAI-compatible API) and review each other through a blackboard
  with a consensus arbiter, quorum rules and ping-pong detection.
- **Isolation.** A step can run in an ephemeral `git worktree` (`isolation: git_worktree`); the result
  leaves as a patch artifact and the worktree is always removed.
- **Observability.** Every task is a trace; steps and LLM or tool calls are spans carrying
  OpenTelemetry GenAI attributes, token counts and USD cost where known, written to
  `.indaba/traces/<traceId>.jsonl`.
- **A page to watch it in.** A local web view (`indaba ui`) shows your runs and follows one live: the steps as a graph,
  what each did, where a failure leads, and what it cost. It also starts and stops runs, lists your workflows, and edits
  a workflow as a form, a graph or text ([docs/web-view.md](docs/web-view.md)).
- **Notes between steps.** A step can leave short notes (a result, a fact, a question) on a run board and a later step can
  read them, so agents hand work on without sharing a whole conversation. A debate's messages and outcome land on the same
  board. `indaba watch --plain` ends with it and the dashboard has a board pane
  ([docs/playbook.md](docs/playbook.md#reading-the-board)).
- **What changed what.** `indaba graph` reads the git history of any repository and shows which features touched which
  files and which files change together, detecting packages or module folders automatically alongside `Indaba-Feature:`
  trailers, `specs/` folders, merged branches, tickets and commit scopes ([docs/work-graph.md](docs/work-graph.md)). It
  is in `0.8.0-alpha.0` and later.
- **No file for a one-off.** `indaba quick "Is plan.md ready?" --agent claude-code --agent antigravity:<model>` runs one
  goal with the agents and models you name: one agent runs it, two or more debate it, at `read` unless you allow more.
  It shows the folder, the commit and the full text before it starts, `--plan` starts nothing, and `--save` keeps it as
  a workflow file ([docs/getting-started.md](docs/getting-started.md#fastest-start-one-goal-no-file)).
- **Ready before it runs.** `indaba plan` and `indaba run` print a readiness report: which runner programs and keys are
  missing (names only, never values), which files a workflow declares under `requires`, and what needs your
  confirmation (`indaba run --confirm <id>`). It informs and never blocks a run
  ([docs/workflow-format.md](docs/workflow-format.md#what-a-run-needs-requires)).
- **See what a short file means.** `indaba plan --explain` prints, under each step, the value in force of each setting that
  decides what it may do and when it stops, where each came from (the file and its line, the role, `defaults`, or
  Indaba), and what the step does not have (no level, no write scope, no check on its result); `--json` prints the same
  as a stable structure. Offline, no model, and it never changes the exit code
  ([docs/workflow-format.md](docs/workflow-format.md#what-a-short-file-means-indaba-plan---explain)).
- **Ask before it runs.** A workflow can declare `inputs` (a folder, a topic, a choice, a number, a yes/no, or a list of them),
  and `indaba run --input specs=specs/billing` or a plain-words question at the terminal supplies them. A folder that
  does not exist or lies outside the project is refused before anything starts, and a typed value never reaches a shell
  command ([docs/workflow-format.md](docs/workflow-format.md#what-a-run-asks-of-the-person-inputs)).
- **Steps at the same time.** With a limit above 1 (`--parallel`, `INDABA_PARALLEL` or `max_parallel`), steps that work in
  a worktree each run in a fork, say what they intend to change, agree a contract between them and land one at a time;
  agents resolve a landing that collides. The default limit is 1, so a workflow that does not ask for it runs as before
  ([docs/parallel-steps.md](docs/parallel-steps.md)).
- **A home in the terminal.** Bare `indaba` on a terminal opens Home: your runs, start, stop and detach, a pane for each
  running step with the agent's reasoning, a readiness check before a run starts, and `w` to manage the workflow list
  ([docs/terminal.md](docs/terminal.md)).
- **Contained host processes.** An agent or shell command receives a short list of environment variables, not all of
  `process.env`, and a program named without a folder is looked up outside the project (see `0.2.0-alpha.0` and
  `0.4.0-alpha.0` in the [CHANGELOG](CHANGELOG.md)).
- **Not only for code.** A step is an agent, an API call or a command, so a workflow can drive any
  tool reachable by `shell` or an MCP server: for example a media pipeline. Indaba ships no integration
  with any particular application.

MIT licensed. [`docs/vision.md`](docs/vision.md) is the founding requirement, and
[`docs/positioning.md`](docs/positioning.md) says what Indaba is for, what it is not, and which parts exist today.

## What does "Indaba" mean?

**Indaba** (isiZulu, also used in isiXhosa and other Nguni languages) means a *council*, a
*conference* or *a matter for discussion*: the traditional gathering where elders and community
members talk a difficult question through, hear every voice and reach a shared decision. That is the
job this tool does for AI agents: an architect, an implementer and a reviewer, each possibly a
different model or vendor, put their positions on the table, cross-examine each other, and the work
moves forward only when the council reaches consensus.

## What is it for?

AI coding agents are powerful but unreliable alone: they declare victory without running the tests,
edit files they were told not to touch, and agree with themselves. Indaba is the layer around them
that makes the outcome trustworthy and inspectable:

- Run a pipeline you can reason about: spec, implementation, verification, review, as a declared
  graph of steps instead of one long chat.
- Stop agents marking their own homework. Verification is plain commands (`pnpm test`) whose exit
  codes decide pass or fail; review is a structured debate that needs quorum.
- Enforce boundaries. An RFC step cannot touch `packages/`; implementation happens in a disposable
  worktree and leaves as a patch.
- Retry without drowning the model. A failed step is retried with only the latest failure.
- See what it cost. Every step and LLM call is a span with token counts, latency and USD cost.

## Packages

| Package | Holds | Dependencies |
| :--- | :--- | :--- |
| `indaba` | The command line (`validate`, `plan`, `run`, `graph`, `watch`, `ui`, `report`, `settings`, `schema`, `catalog`, `workflows`), plugin loading, the composition root | the three below and `@indaba/tui`; optional `@indaba/server` |
| `@indaba/core` | The pure domain: workflow model, DAG, step state, mesh, `Runner`, `Guard`, `Plugin` and `PluginHost` contracts, tracer. Imports no `node:` module | none |
| `@indaba/engine` | Workflow parser and validator with positioned problems, the workflow file's JSON Schema, `WorkflowDocument` (edits a file and keeps its comments), guards, `WorkflowEngine`, git worktrees, JSONL span exporter | `@indaba/core`, `yaml` |
| `@indaba/runners` | `ShellRunner`, `OpenAiCompatibleRunner` and `OpenRouterRunner`, `AcpRunner`, the agent CLI runners, `RunnerRegistry` | `@indaba/core`; optional `node-pty` |
| `@indaba/tui` | Terminal dashboard for a run, installed with `indaba` (`indaba watch`, `indaba run --tui`), the rich view of Indaba; built on Ink | `@indaba/engine`, `ink`, `react` |
| `@indaba/server` | Optional local server of the web view (`indaba ui`): the runs over HTTP and Server-Sent Events, behind a token, and starting and stopping runs through what the CLI supplies (it spawns and writes nothing itself). Its package carries the built page | `@indaba/core`, `@indaba/engine` |
| `@indaba/web` | The web view's page, built into static files that ship inside `@indaba/server`. Private: never published on its own; its libraries are bundled, with their licences in `page/THIRD-PARTY-LICENSES.txt` | none at run time |

All packages are ESM, ship their types, and need Node 22 or newer.

## Quick start

Prerequisites: Node 22 and git, plus whichever agent CLIs your workflow uses, installed and logged in.

```bash
npx indaba@next validate examples/task-pipeline.workflow.ai.yml
npx indaba@next plan     examples/task-pipeline.workflow.ai.yml
npx indaba@next run      examples/task-pipeline.workflow.ai.yml -w /path/to/project -v
```

For one question and no file, `npx indaba@next quick "Is plan.md ready to build?" --agent claude-code --plan` shows
what would run, and the same line without `--plan` runs it.

In a clone of this repository `indaba` is not a command on your path. Run `pnpm install` and `pnpm build` once, then
write `pnpm indaba <command>` wherever these pages say `npx indaba@next <command>`, for example
`pnpm indaba run examples/task-pipeline.workflow.ai.yml --tui`.

More in `examples/`: `hello.workflow.ai.yml` (shell only, no key or agent; the first run of
[getting-started](docs/getting-started.md)), `api-only.workflow.ai.yml`, `transport-fallback.workflow.ai.yml` (API, ACP
and CLI in one workflow), `review-debate.workflow.ai.yml` (two agents debate a review), `review/` (a pre-commit hook and a GitHub Actions review of each pull request: [cookbook](docs/cookbook-review.md)), `board-handoff.workflow.ai.yml` (two steps pass notes through the board) and `mcp.workflow.ai.yml`. `idea-to-app.workflow.ai.yml` and `crud-inventory.workflow.ai.yml` build a whole tested application, walked through in [docs/cookbook-quick-start.md](docs/cookbook-quick-start.md) (from a few sentences of idea) and [docs/cookbook-crud.md](docs/cookbook-crud.md) (every stage explained). To write the specs yourself and have agents review them, see [docs/cookbook-spec-first.md](docs/cookbook-spec-first.md), with `contacts-review-spec.workflow.ai.yml`, `contacts-review-code.workflow.ai.yml` and `contacts.workflow.ai.yml`. A recipe for each way of working is in [docs/playbook.md](docs/playbook.md), and one for AI agents in [docs/ai-playbook.md](docs/ai-playbook.md) (the site also serves `llms.txt` and `llms-full.txt`). A guided first run of this alpha is in
[docs/using-the-alpha.md](docs/using-the-alpha.md).

`run` exits `0` on success, `1` on failure, `2` when a step was escalated (retries exhausted or no
consensus: a human is needed) and `130` when cancelled. A debate step can name an `arbiter` (`human`, or one a
plugin registers) that rules on a debate that failed; its rulings are kept in a committed
`.indaba-decisions/` and reused when the same question comes up on the same files.

Every command keeps a log in `.indaba/logs/`, redacted, and can also send it to Graylog or any JSON collector
(`indaba.config`, or `indaba settings`). When something goes wrong, `indaba report` gathers the log, trace and
environment of a run into one folder to attach to an issue; it sends nothing. See [`docs/logging.md`](docs/logging.md).

Every command and option is listed in [`docs/cli.md`](docs/cli.md).

[`docs/getting-started.md`](docs/getting-started.md) covers prerequisites, environment variables, each
runner and what a run leaves on disk. [`docs/workflow-format.md`](docs/workflow-format.md) describes
every field of a workflow file. The repository's own root `workflow.ai.yml` is a different thing: the
rules for developing Indaba itself.

## The web view

<p align="center">
  <picture>
    <source srcset="docs/assets/web-view-run-dark.png" media="(prefers-color-scheme: dark)">
    <img src="docs/assets/web-view-run-light.png" width="760" alt="A run in the web view: four steps as a graph with the retry route from verify back to code, the selected step's details and the list of steps with their tries.">
  </picture>
</p>

A page on your own machine that lists your runs and follows one live: every step as a graph (including the ones that
have not run yet), where a failure leads and how many retries are left, what each step did and printed, its tries, and
the cost of each run and of each step, with anything unknown shown as unknown. It has light and dark themes, works with
a keyboard and on a phone. It can run a workflow of the project (showing first what its file says it will use) and stop
a run it started; closing it stops those runs. It opens a workflow file as a form, a graph or text to fix and save it,
checked as you go, without losing the file's comments. Its Workflows screen lists the workflows of your folders, and its
Settings screen changes the logging settings. A run started in a terminal it only shows.

Start it in a project with `indaba ui` (`--root` for other projects, `--no-open`, `--port`, `--discussion-dir`). It needs
the optional `@indaba/server` next to `indaba`; the page comes inside that package. Both are on npm under `next`
(`npx -p indaba@next -p @indaba/server@next indaba ui`); from a checkout:

```bash
pnpm install && pnpm build
pnpm indaba ui                           # the runs of this folder (--root /path/to/project for yours)
pnpm try:ui -- --demo                    # a throwaway run with a retry, no agent or key needed
```

It covers the first delivery steps of [`specs/web-app`](specs/web-app/spec.md): runs, actions, the registry and editing. [docs/web-view.md](docs/web-view.md) explains
the page and its safety model; [docs/web-view-development.md](docs/web-view-development.md) is for working on it.

## The work graph

`indaba graph --open` draws which features changed which files, read from the git history of any repository, including
the work done before Indaba. By default `Auto` detects the project's packages or module folders, skips release and
housekeeping branch or scope names, and states why it grouped the files as it did; the
[work graph page](docs/work-graph.md) explains the picture and how to work with git so the features are exact.
In the web view, you can also group by specs, folders, packages or releases, give folders, files and commits to a
feature by hand, and undo each choice; `indaba graph --group` and `--shared` do the grouping in a terminal.

![The work graph of this repository](docs/assets/work-graph-overview.png)

## Runners

An agent is reached over an **API**, over **ACP** (the Agent Client Protocol), or, as a last resort,
through its **CLI**. A role lists runners in priority order and the first one that can run is used:

```yaml
roles:
  implementer:
    runner: ["acp", "claude-code"]   # ACP first, the CLI only if ACP cannot start
    agent: "claude"
```

| Runner | Runs | Needs | Choose it for |
| :--- | :--- | :--- | :--- |
| `openrouter`, and any OpenAI-compatible endpoint you configure | a streamed chat completion | `OPENROUTER_API_KEY`, or your endpoint's variables | text work: specs, reviews, debate |
| `acp` | any ACP agent (`claude`, `codex`, `gemini`, `opencode`, or your own command) over stdio, with a permission gate | the agent program | agents that edit code |
| `shell` | commands from the workflow file | nothing | verification |
| `claude-code` | `claude -p` | the `claude` CLI | last resort |
| `codex` | `codex exec --sandbox workspace-write` | the `codex` CLI | last resort |
| `antigravity` | `agy -p=`, the prompt on its standard input | the `agy` CLI | last resort |
| `cursor` | `cursor-agent -p` | the `cursor-agent` CLI | last resort |
| `openclaw` | `openclaw acp`: OpenClaw through its ACP bridge; no `read` or `edit` level, no MCP from the workflow | the `openclaw` program and the OpenClaw Gateway | an OpenClaw you already run |
| `opencode` | `opencode run` | the `opencode` CLI | last resort; prefer `acp` with `agent: "opencode"` |

A step's `permissions.level` (`read`, `edit`, `full`) is passed to each runner in its own terms; `indaba catalog` lists
which levels each one can hold, and `indaba run --permissions` lowers them for one run. A level on a debate step holds every
participant, and a step at `read` fails only for what changes while it runs.

A runner is skipped for the next one only when it could not run at all (no key, program not found,
endpoint unreachable). A runner that started and failed is a failed task, never retried elsewhere. See
[docs/using-the-alpha.md](docs/using-the-alpha.md) to try it, and
[docs/workflow-format.md](docs/workflow-format.md#transports-and-fallback) for the rules.

The agent CLIs run in a pseudo-terminal when the optional `node-pty` package is available, and over
plain pipes otherwise, or when the pseudo-terminal could not carry an argument as written. `claude-code` (since `0.5.0-alpha.0`) and `antigravity` (since `0.6.0-alpha.0`) receive the prompt on standard input; the other agent CLIs get it as one argument. It is never composed into a shell string. On
Windows a CLI that is only a `.cmd` shim cannot be started; use a native executable.

## Extension

A runner, a guard type, an event listener or a log sink is added without editing Indaba: write a plugin that
default-exports `{ name, register(host) }` and load it with `--plugin`. The contracts live in
`@indaba/core`, and the built-ins register through the same host a plugin gets.

```bash
npx indaba@next run workflow.ai.yml --plugin ./plugins/demo.js
```

See [`docs/extending.md`](docs/extending.md) for a complete example.

## Versioning

Indaba follows [Semantic Versioning 2.0.0](https://semver.org/). The first
published version is `0.1.0-alpha.0`; prereleases go to the `next` dist-tag. While the major version is `0`, a breaking change bumps the minor version. The
public surface is the workflow file schema, the command line, the exported API of the published packages,
emitted events and span attribute names. See [`CHANGELOG.md`](CHANGELOG.md).

## Development

Node 22 and pnpm 9 on any OS; nothing else.

```bash
pnpm install
pnpm qa                                  # biome, tsc strict, vitest
pnpm build
node scripts/install-hooks.mjs           # once per clone
pnpm try:ui -- --demo                    # look at the web view after pnpm build
```

Read [`AGENTS.md`](AGENTS.md) and [`workflow.ai.yml`](workflow.ai.yml) first, pick a track, write a
spec under [`specs/`](specs), and pass the gates before committing. [`CONTRIBUTING.md`](CONTRIBUTING.md)
has the details. Run the CLI from a checkout with `node packages/cli/dist/bin.js <command>` after
`pnpm build`.

## Built by

Built by [APSW Labs](https://apswlabs.com) — creators of [Gridwright](https://github.com/yaotzin1/apsw-gridwright) (headless data grid).

## License

MIT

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

**Let your agents argue. Ship what they agree on.**

Run Claude, Codex, Gemini or local models together on the same task. They review each other's work until they agree, no
step passes until your tests or checks go green, and every token and dollar is logged. Indaba is open source, runs on
your own machine on Windows, macOS and Linux, and needs Node 22 or newer. The name is Zulu for a gathering convened to
settle a hard matter by reaching consensus.

```bash
npx indaba@next quick "Review src/ for bugs" --agent claude-code --agent claude-code
```

> **Status.** A preview: `0.10.0-alpha.0` is the newest version, under the `next` tag, and the API is not stable below
> 1.0. Upgrading from an older alpha? See [Upgrading and security](docs/upgrading.md) and the [CHANGELOG](CHANGELOG.md).
> To work on Indaba, run from a checkout (see [Development](#development)).

**[Documentation](https://yaotzin1.github.io/indaba/)** ·
**[Getting started](https://yaotzin1.github.io/indaba/getting-started.html)** ·
[Cookbook: idea to app](https://yaotzin1.github.io/indaba/cookbook-quick-start.html) ·
[What's new](https://yaotzin1.github.io/indaba/whats-new.html) ·
[Upgrading and security](https://yaotzin1.github.io/indaba/upgrading.html) ·
[CHANGELOG](CHANGELOG.md) ·
[Roadmap](docs/roadmap.md) ·
[Support on Ko-fi](https://ko-fi.com/yaotzin1)

The site is built from [`docs/`](docs/README.md).

- **Multi-agent debate.** Two or more agents review the same work and answer each other's points until they agree. A
  consensus arbiter, quorum rules and ping-pong detection keep the debate bounded, and a human rules when the agents
  cannot agree ([docs/agent-patterns.md](docs/agent-patterns.md)).
- **Deterministic gates and clean retries.** A workflow is a graph of steps behind quality gates, and the engine, not a
  model, decides what runs next. A failed step retries with only the last failure, and a step can run in an ephemeral
  git worktree ([docs/workflow-format.md](docs/workflow-format.md)).
- **Any runner, running locally.** Agent CLIs such as Claude Code, Codex and Cursor, ACP agents, OpenRouter or any
  OpenAI-compatible API, and plain shell commands all sit behind one contract. Indaba has no cloud, and an agent receives
  only a short list of environment variables ([docs/runners.md](docs/runners.md)).
- **A terminal app and a web view.** Bare `indaba` opens a full-screen home for your runs, and `indaba ui` follows a run live
  as a graph with the tokens and cost of every step. Every run is also written as OpenTelemetry GenAI traces under
  `.indaba/traces` ([docs/terminal.md](docs/terminal.md), [docs/web-view.md](docs/web-view.md)). Beside them, each agent
  call keeps its whole reply and the files its tool says it read ([docs/cli.md](docs/cli.md#records-of-agent-calls)).
- **Describe the change.** The assistant of `indaba ui` offers the models it finds on your computer and proposes edits to
  your workflow that you accept one by one ([how](docs/workflow-assistant.md)).
- **One line or one file.** `indaba quick` runs a goal with no file (`--plan` starts nothing, and `--save` keeps what ran
  as a workflow), and a versioned `workflow.ai.yml` holds the whole process
  ([docs/getting-started.md](docs/getting-started.md#fastest-start-one-goal-no-file)).

More, each in its own page:

| You want | Read |
| :--- | :--- |
| Notes that steps leave for each other on a run board | [docs/playbook.md](docs/playbook.md#reading-the-board) |
| To see which features changed which files (`indaba graph`) | [docs/work-graph.md](docs/work-graph.md) |
| To continue a failed run without running completed steps again (`indaba resume`) | [docs/cli.md](docs/cli.md#resume) |
| To know what a short workflow file means (`indaba plan --explain`) | [docs/workflow-format.md](docs/workflow-format.md#what-a-short-file-means-indaba-plan---explain) |
| A readiness report before a run | [docs/workflow-format.md](docs/workflow-format.md#what-a-run-needs-requires) |
| A workflow that asks for inputs | [docs/workflow-format.md](docs/workflow-format.md#what-a-run-asks-of-the-person-inputs) |
| Steps that run at the same time | [docs/parallel-steps.md](docs/parallel-steps.md) |
| To drive tools other than code, such as a media pipeline, through `shell` or an MCP server | [docs/workflow-format.md](docs/workflow-format.md) |

## When it makes sense

Indaba does not replace Claude Code or Cursor. It runs them together, with checks around them.

- **A second opinion before the merge.** Two different models review the same pull request and argue about their findings
  before you read any of them.
- **Fixes without a flooded context.** When a test fails, the agent gets only the last error, so a long session does not
  drown in its own history.
- **A repeatable process in the repo.** Instead of pasting the same prompts into a chat, the whole team runs the same
  `workflow.ai.yml`.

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
    <img src="docs/assets/web-view-run-light.png" width="760" alt="A run in the web view: four steps as a graph with the retry route from verify back to code, the selected step with its tries as tabs, its commands and output, and the list of steps and the cost beside it.">
  </picture>
</p>

<p align="center">
  <picture>
    <source srcset="docs/assets/web-view-runs-dark.png" media="(prefers-color-scheme: dark)">
    <img src="docs/assets/web-view-runs-light.png" width="760" alt="The Runs screen: a strip with active runs, runs that need attention, the success rate and the cost of the last seven days, state pills, a workflow dropdown and a search box above a table with the workflow, state and step, start time, duration, cost and run id of each run.">
  </picture>
</p>
<p align="center"><sub>The Runs screen with invented workflows, captured in headless Chrome; the row under the pointer shows its <b>Copy</b> and <b>Run again</b> buttons.</sub></p>

<p align="center">
  <picture>
    <source srcset="docs/assets/web-view-workflows-dark.png" media="(prefers-color-scheme: dark)">
    <img src="docs/assets/web-view-workflows-light.png" width="760" alt="The Workflows screen over a scratch project of invented files: a warning that the scan stopped at its limit, filters, and rows with the path of each file, tags, a state badge and Run, Edit and More buttons.">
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

![The work graph of this repository, with an arc for the files of each feature](docs/assets/work-graph-overview.png)

## Runners

**What each way can do.** An **API** call returns text and cannot read or change your files. A **CLI** agent and an
**ACP** agent can do both, and run commands; over ACP Indaba also answers the permissions the agent asks for, although an
agent can act without asking. None of this is a sandbox, so keep your tests as a `shell` step. The limitations of each
are in [API, CLI or ACP](docs/runners.md#api-cli-or-acp-what-each-can-do).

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

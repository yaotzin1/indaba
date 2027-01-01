# Getting started

Indaba runs a workflow file: a graph of steps executed by agent CLIs, an LLM API or plain commands, with quality
gates, retries and a trace of what happened. This page takes you from nothing to a first run in a few minutes, and the
first workflow needs no API key and no installed agent.

Indaba is in alpha (`0.9.0-alpha.0`). Use `npx indaba@next` for the latest release. If you are upgrading from an older
version, read [Upgrading and security](upgrading.md).

## Prerequisites

- Node 22 or newer, on Windows, macOS or Linux.
- git, which steps with `isolation: git_worktree` and the `git_diff_empty` guard use, so the project folder must be a
  git repository for those.
- For runs with agents, one agent CLI you already use (Claude Code, Codex and others) that is logged in, or an
  OpenRouter key. The first workflow below needs neither.

Nothing else is required: there is no container runtime, no WSL and no other language runtime.

## Fastest start: one goal, no file

You do not need a workflow file to use agents. Name the agents, say what you want, and look at what would run first:

```bash
npx indaba@next quick "Is plan.md ready to build? List what is missing." --agent claude-code --plan
```

`--plan` does a dry run and starts nothing. It prints the folder, which commit the agents read, the agents and their
models, the level they are held to (`read` unless you allow more) and the exact text that would be sent:

```text
Quick run quick_ecbaccab
  folder: /your/project
  reads:  no commit yet, with uncommitted changes: the agents read the files as they are now, not as committed
  agents: agent1 = claude-code (the runner's own model)
  level:  read
The goal, as it is sent:
  | Is plan.md ready to build? List what is missing.
```

Leave `--plan` out to run it. With one agent, what it writes is printed as it arrives. Name a second agent and the two
debate the goal instead, and you rule at the terminal when they do not agree:

```bash
npx indaba@next quick "Is plan.md ready to build?" --agent claude-code --agent claude-code
```

A debate ends by printing where its transcript is, and `--save review.workflow.ai.yml` keeps what ran as a workflow
file that you can edit and run again with `indaba run`. Every option, the permission levels and the exit codes are in
[the command line](cli.md#quick).

## Your first workflow

Make an empty folder, save [`examples/hello.workflow.ai.yml`](../examples/hello.workflow.ai.yml) in it, and run it:

```yaml
version: "1.0"
name: "hello-council"

steps:
  - id: "draft"
    runner: "shell"
    commands:
      - node -e "require('fs').writeFileSync('draft.txt', 'hello from indaba')"

  - id: "check"
    depends_on: ["draft"]
    runner: "shell"
    commands:
      - node -e "const fs=require('fs'); const again=fs.existsSync('.tried'); fs.writeFileSync('.tried', ''); if (!again) { console.error('first try fails on purpose'); process.exit(1) }"
    on_failure:
      action: "retry_step"
      target: "draft"
      max_retries: 2
```

```bash
npx indaba@next validate hello.workflow.ai.yml   # hello-council is valid (2 steps, 0 roles).
npx indaba@next plan hello.workflow.ai.yml       # 1. draft ... 2. check ... (after draft)
npx indaba@next run hello.workflow.ai.yml
```

`validate` lists every problem of a file at once, `plan` shows the order in which the steps will run, and neither starts an
agent. The run prints each step's state as it changes. The step `check` fails the first time, as it is written to, so its
`on_failure` sends the run back to `draft` with only that failure. The second time `check` passes and the task ends
`COMPLETED` with exit code 0. The commands are `node -e`, so the same file runs on Windows, macOS and Linux. What the run
left behind is under `.indaba/`, including the trace with the steps and the retry as OpenTelemetry spans (see
[What a run leaves behind](cli.md#what-a-run-leaves-behind)).

When a workflow uses OpenRouter, set the key in your shell before you run it:

```bash
export OPENROUTER_API_KEY="sk-or-..."          # macOS and Linux
```

```powershell
$env:OPENROUTER_API_KEY = "sk-or-..."          # Windows PowerShell
```

Never write a key into a workflow file. The other variables Indaba reads are in
[Runners and environment](runners.md#environment-variables).

If a run fails or escalates, fix the cause and run `indaba resume <run-id>`. The steps that completed are not run
again. The run id is the name of the trace file under `.indaba/traces/`, and [`indaba resume`](cli.md#resume) says what
may change in between.

## Where to go next

- [Review every commit and PR](cookbook-review.md): an agent reviews each change before it lands.
- [Idea to tested app](cookbook-quick-start.md): write a few sentences and let agents build a tested app from them.
- [Web view](web-view.md): follow, start and edit runs in a browser with `indaba ui`.
- [Command line](cli.md): every command and option, with the exit codes.
- [Runners and environment](runners.md): what each runner needs, permission levels and logging in to an ACP agent.

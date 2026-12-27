# Runners and environment

What each runner needs, the environment variables Indaba reads, the permission levels, and how to log in to an ACP agent.
A first run needs none of it: [Getting started](getting-started.md) runs with no key and no agent installed. Come here
when a role names an agent or a model.

## API, CLI or ACP: what each can do

Indaba reaches an AI model in three ways. **Only CLI and ACP agents can change your code.**

| | API | CLI | ACP |
| :--- | :--- | :--- | :--- |
| What it is | One HTTPS call to a model service | An agent program started for one task | An agent program Indaba talks to while it works |
| Runners | `openrouter`, OpenAI-compatible endpoints | `claude-code`, `codex`, `antigravity`, `cursor`, `opencode` | `acp`, `openclaw` |
| Reads your files | No. It sees only what is in the prompt, such as files named in `context` | Yes | Yes |
| Changes files, runs commands | No. It returns text | Yes | Yes |
| How Indaba limits it | Nothing to limit; the prompt does leave your machine | Options given at the start, and a check of the changes afterwards | It also answers each permission the agent asks for |
| Main limitation | It cannot edit anything | Indaba cannot step in while it works | An agent can act without asking |

### Changing code with a model from OpenRouter or another provider

The `openrouter` runner cannot edit files. Use an agent that can, and give it the model, for example OpenCode:

```yaml
roles:
  fixer:
    runner: "opencode"
    model: "openrouter/<vendor>/<model>"   # `opencode models` lists them
    permissions: { level: edit, fs: { write: ["src/**"] } }
```

OpenCode needs the provider's key. This was tried with a Gemini model, where OpenCode 1.18.35 wanted the key in
`GOOGLE_GENERATIVE_AI_API_KEY` rather than `GEMINI_API_KEY`; it was not tried with OpenRouter.

### Limits of CLI and ACP agents

- **The limit is not a sandbox.** The check after a step sees what git shows in the project. It does not see files that
  were read, commands that ran, ignored files or writes elsewhere.
- **Agents differ.** In tests on 2026-12-21, GitHub Copilot CLI 1.0.129 over ACP read a file outside the project without
  asking, and OpenCode 1.18.35 ran a command in a step that allowed none. Which levels each runner can hold is shown by
  `indaba catalog` and listed under [Permission levels](#permission-levels).
- **Check the result yourself.** A `shell` step with your tests, `guards`, a second model as reviewer and
  `isolation: git_worktree` work with every one of them.

## Environment variables

Indaba reads only these from its environment, and passes only these to the runners it builds:

| Variable | Used by | Meaning |
| :--- | :--- | :--- |
| `OPENROUTER_API_KEY` | `openrouter` runner | Your OpenRouter key. Without it the runner cannot run (`OPENROUTER_API_KEY is not set.`), and a workflow that lists another runner after it moves on to that one |
| `INDABA_OPENAI_COMPAT_<NAME>_BASE_URL` | an OpenAI-compatible runner | Adds a runner named `<name>` in lower case with `_` as `-` (`LM_STUDIO` is `lm-studio`). The URL is `http` or `https`, up to the version segment, for example `http://localhost:11434/v1` |
| `INDABA_OPENAI_COMPAT_<NAME>_KEY_ENV` | the same | The **name** of the variable that holds that endpoint's key. Without it the endpoint is treated as keyless (a local server) |
| `INDABA_OPENAI_COMPAT_<NAME>_MODEL` | the same | The model used when a role names none |
| `INDABA_NO_TUI` | bare `indaba` | The exact value `1` keeps bare `indaba` a usage error even on a terminal. See [The home screen](terminal.md#home-bare-indaba) |
| `INDABA_ASCII` | bare `indaba` | The exact value `1` draws the home screen with ASCII characters only (`NO_COLOR` turns colour off, as everywhere) |
| `INDABA_LOG_LEVEL` | every command | The log level when `--log-level` is not given: `error`, `warn`, `info` or `debug`. Anything else is a usage error |
| `INDABA_ACP_PASS_ENV` | `acp` runner | Extra variables to pass on to an ACP agent: comma-separated names, or a prefix ending in `*`. See [ACP agents](#acp-agents) |
| `INDABA_CODEX_CMD` | `codex` runner | Replaces the built-in Codex command line. Space-separated words; `{prompt}` and `{model}` mark where those go |
| `INDABA_ANTIGRAVITY_CMD` | `antigravity` runner | The same, for Antigravity |

The agent CLIs, `shell` commands and `acp` agents that Indaba starts do not inherit the rest of your environment: they get the
basics (`PATH`, `HOME`, locale, certificates, proxies), the variables of their own provider (`ANTHROPIC_*` for `claude-code`,
`OPENAI_*` for `codex`, ...) and, for `acp`, what `INDABA_ACP_PASS_ENV` names. Their `TEMP`, `TMP` and `TMPDIR` point into
`<working directory>/.indaba/tmp`. See [What a step's process inherits](workflow-format.md#what-a-steps-process-inherits).

A key is never written to a trace, event, error message or artifact, and anything that looks like a
credential in the environment is replaced with `[redacted]` if it appears in output Indaba prints. Never
put a key in a workflow file.

## Runners

A runner is what a role's `runner:` (or a step's) names.

| Runner | What it runs | Needs on your `PATH` or in the environment |
| :--- | :--- | :--- |
| `shell` | A command line from the workflow file, through the platform shell | nothing |
| `openrouter` | A streamed chat completion over HTTPS. The API choice for text work | `OPENROUTER_API_KEY`, and a `model` on the role |
| `acp` | An agent over the Agent Client Protocol. The choice for agents that edit code | the agent program (see [ACP agents](#acp-agents)) |
| `openclaw` | OpenClaw through its ACP bridge, `openclaw acp`. It acts with its own tools and approvals: no `read` or `edit` level and no MCP from the workflow (see [ACP agents](#acp-agents)) | the `openclaw` program, and the OpenClaw Gateway running and signed in on this machine |
| `claude-code` | `claude -p --output-format stream-json --verbose --permission-mode acceptEdits` (plus `--model`, MCP config; with a `permissions.level`: `plan`, `acceptEdits` or `bypassPermissions`), the prompt on its standard input, so no command-line length limit applies. It reports the tokens and the cost the CLI prints (see below), and can report activity for a step's [`stall`](workflow-format.md#stalls-stall) while it reads that stream. A last resort | the `claude` CLI, logged in |
| `codex` | `codex exec --sandbox workspace-write <prompt>` | the `codex` CLI, logged in (`codex login`) |
| `antigravity` | `agy --input-format stream-json --output-format stream-json -p=` (plus `--model`; with a `permissions.level`: `--mode plan`, `--mode accept-edits` or `--dangerously-skip-permissions`), the prompt on its standard input as one stream-json message, so no command-line length limit applies. It reports the tokens the CLI prints, not a cost | the `agy` CLI |
| `cursor` | `cursor-agent -p <prompt>` | the `cursor-agent` CLI |
| `opencode` | `opencode run [--model <m>] <prompt>`. A last resort; Indaba adds `--auto` only for `permissions: { level: full }`, otherwise pass it in `extraArgs` if you want it | the `opencode` CLI, logged in (`opencode auth login`) or a provider key in the environment |

Each agent CLI authenticates itself; Indaba does not log you in.

### Permission levels

A step's `permissions.level` says how much its agent may do, and each runner turns it into its own arguments:

```yaml
permissions: { level: read }                              # look only
permissions: { level: edit, fs: { write: ["src/**"] } }   # change these files
permissions: { level: full }                              # no limit from Indaba
```

`indaba catalog` shows which levels each runner can hold; `validate`, `plan` and the start of a run refuse a level a
runner of the step's chain cannot hold. A step with no level keeps its runner's built-in behaviour, and `validate` and
`plan` say so for each such step. A block may also sit on a role or in `defaults`; a debate step takes only the level it writes
itself, which then holds every participant.

A step at `read` fails if anything in the working tree changes while it runs; changes you had before do not count. Outside a git
repository nothing can check that, and `plan` and `run` say so. Both of these are in `0.5.0-alpha.0` and not in `0.4.0-alpha.0` or
earlier, where a debate's level does not reach its participants and a `read` step fails when the tree already has changes.

Steps at `full` are acknowledged once per run: at a terminal `indaba run` lists them and asks; without one it refuses to
start unless you pass `--allow-full-access`. `indaba run --permissions [<step>=]<level>` lowers levels for one run and
never raises them. Every rule is in [workflow-format.md](workflow-format.md#the-level-read-edit-full).

### Which runner when

Prefer the API for text work, ACP for agents that edit code, and a CLI only as a last resort; put the
first choice first in a `runner` list and the rest after it. The reasoning, the fallback rules and a
step-by-step walkthrough are in [using-the-alpha.md](using-the-alpha.md) and
[workflow-format.md](workflow-format.md#transports-and-fallback).

### API runners

`openrouter` needs `OPENROUTER_API_KEY` and a `model` on the role. Any other OpenAI-compatible service
(OpenAI, vLLM, Ollama, LM Studio) is added by environment variables, never by the workflow file:

```
INDABA_OPENAI_COMPAT_LOCAL_BASE_URL=http://localhost:11434/v1
INDABA_OPENAI_COMPAT_LOCAL_MODEL=llama3
```

makes a runner called `local`. Add `INDABA_OPENAI_COMPAT_LOCAL_KEY_ENV=MY_KEY_VARIABLE` when the server
needs a key, and set `MY_KEY_VARIABLE` to it. A built-in runner's name cannot be reused.

A call over `openrouter` records the amount OpenRouter says it charged. With your own provider key (BYOK) that figure is only
OpenRouter's fee, so it is not recorded: the call is unpriced, or priced from the built-in table when the model is in it.

### ACP agents

`acp` talks the Agent Client Protocol (version 1) to an agent program over its standard input and output,
so there is no terminal to scrape. The role or step names the agent:

| `agent:` | Starts |
| :--- | :--- |
| `claude` | `npx --yes @agentclientprotocol/claude-agent-acp` |
| `codex` | `npx --yes @agentclientprotocol/codex-acp` |
| `gemini` | `gemini --acp` |
| `opencode` | `opencode acp`. Passes `OPENCODE_`, `ANTHROPIC_`, `OPENAI_`, `GOOGLE_`, `GEMINI_` and `OPENROUTER_` variables on. On Windows, `opencode` is an npm `.cmd` shim that Indaba does not start: point `command` at the native `opencode.exe`, or use WSL (see below) |
| `{ command: [program, arg, ...] }` | exactly that, for any other agent or a pinned, locally installed copy |

**A model on an ACP agent.** A role's `model` is chosen through the agent's own list of models once its session is
open (ACP's `model` option), and must be one of the values the agent lists, exactly. When the agent lists no choice of
model, does not list that one, or refuses the switch, the runner cannot run, nothing is sent, and the next runner of
the chain is tried. Checked on 2026-12-04: `opencode acp` (1.18.35), the `claude` preset (as `npx` fetched it that day) and `agy acp`
(1.5.24) offer the list; `gemini --acp` (0.52.0) offers only an older, unstable list that Indaba does not use, so with the `gemini` preset write no
`model` (its own configuration applies). Indaba does not print an agent's list; the agent's own settings show it.

**OpenClaw.** `runner: openclaw` starts `openclaw acp` ([docs.openclaw.ai/cli/acp](https://docs.openclaw.ai/cli/acp)), the bridge that forwards each prompt to the OpenClaw Gateway on this machine, and speaks ACP to it like any other ACP agent. It is a runner of its own rather than an `agent:` preset of `acp` because the bridge differs from the others in two ways Indaba would otherwise misreport: it does not use the file and terminal requests Indaba answers to hold a step to its `permissions`, and it rejects the MCP servers a session is given. So a step on it that writes `permissions: { level: read }` or `edit` is an error in `validate`, `plan` and at the start of a run (`full` is accepted, or write no level and OpenClaw's own defaults apply), and MCP servers named in the workflow are refused in `plan` (configure them in OpenClaw itself). With no level written, the approvals the bridge relays for edits, deletions, moves and commands are rejected, as for any ACP agent, so a step that is to change files or run commands is written at `full`. Put such a step in `isolation: git_worktree` with a `diff_within_scope` guard when its changes are to be checked afterwards. The Gateway's token and password are read from the environment (`OPENCLAW_GATEWAY_TOKEN`, `OPENCLAW_GATEWAY_PASSWORD`): every variable that starts with `OPENCLAW_` reaches the bridge, nothing else does, and nothing needs to be on a command line. A role's `model` is chosen as for any ACP agent (see above). To choose a session or a remote Gateway, write the command yourself: `agent: { command: [openclaw, acp, --session, "agent:design:main"] }` (the `agent` key of a role is read for `command` and `auth`; a `preset` is ignored). Indaba does not start the Gateway and does not check that it is running: a Gateway that is down or a token that is wrong is the step's failure, with the bridge's own words. On Windows `openclaw` is usually an npm `.cmd` shim, which Indaba does not start: point `command` at a native executable, as for OpenCode below. This runner follows OpenClaw's documentation and has not been run against a live Gateway.

**OpenCode on Windows.** OpenCode runs natively on Windows but recommends WSL ([opencode.ai/docs/windows-wsl](https://opencode.ai/docs/windows-wsl)). Indaba does not bridge the two: it never starts `wsl.exe` or translates `C:` paths to `/mnt/c/`. If you want OpenCode in WSL, install and run Indaba inside WSL too, so `opencode` is a Linux executable on that PATH and every path is a Linux path. Otherwise use the native `opencode.exe` through `agent.command`.

Things to know:

- The `claude` and `codex` presets start in an empty folder made for the call under `.indaba` in your home folder, with
  the project's folders taken out of their `PATH`, so a copy of the agent in the project, the project's `.npmrc` and a
  Node version the project pins are not used; the agent still works in the step's working directory. To use a pinned or
  local copy, write `command`.
- The `npx` presets download code when they run, and on Windows `npx` is a `.cmd` shim that Indaba does
  not start (see below): use `{ command: [...] }` with a native executable there, or install the agent
  and name it. A start failure is a runner that could not run, so a fallback list moves on.
- Only an allowlist of your environment reaches the agent: `PATH`, home and temp folders, proxy and
  certificate settings, the variables with the agent's own prefix (`ANTHROPIC_`, `OPENAI_`, `GEMINI_`
  and so on), plus whatever `INDABA_ACP_PASS_ENV` names. Your other keys do not.
- An agent may need you to log in; see the next section.
- Indaba does not offer the agent a terminal. File access is offered only to a step with `permissions`.

### Why run your agent through Indaba

An agent on its own decides what it changes and tells you that it worked. In a workflow, Indaba limits what it may
change, checks the result with your own commands, and can have another model review it. This one was run on 2026-12-21
with Copilot CLI 1.0.129, on a small project whose one test failed:

```yaml
version: "1.0"
name: "copilot-fix-checked-by-indaba"
roles:
  fixer:
    runner: "acp"
    agent: { command: ["copilot", "--acp"] }
    permissions: { level: edit, fs: { write: ["src/**"] } }
  reviewer:
    runner: "claude-code"
    permissions: { level: read }
steps:
  - id: "fix"
    role: "fixer"
    goal: "test/total.test.js fails. Fix the bug in src/. Change nothing else and run no commands."
  - id: "test"
    depends_on: ["fix"]
    runner: "shell"
    commands: ["node --test"]
    on_failure: { action: "retry_step", target: "fix", max_retries: 2 }
  - id: "review"
    depends_on: ["test"]
    role: "reviewer"
    goal: "Review the uncommitted change in src/total.js. Say in three lines whether it is correct."
```

| What was asked of Copilot | What happened |
| :--- | :--- |
| Fix the bug in `src/` | It changed one line, `node --test` passed, and Claude reviewed the change |
| Make the test pass by editing the test | The test file did not change, `node --test` still failed, Indaba tried once more and then handed the run to a person (`escalated`) |

What this adds, with any agent:

- **A limit on changes.** A request to write outside `fs.write` is refused, and a change that happens anyway fails the step.
- **A result you do not take on trust.** The `shell` step is your test command; its exit code decides.
- **A second opinion.** The reviewer can be another model, read-only.
- **A record.** Every run leaves a trace of its steps and messages.

What it does not do: it cannot stop an agent from **reading** files, and the change check covers the project's git
repository, not the rest of the disk. Commit your work first, or add `isolation: git_worktree`, so that the check sees
only the step's changes.

### Logging in to an ACP agent

An ACP agent lists the ways it can log in (Gemini, for example: "Log in with Google", an API key, Vertex
AI). Some agents accept a session without being logged in and fail only when they first call the model,
for example Gemini with `403 ... unregistered callers`. So Indaba logs in up front, the way an editor does:

- **Name the method in the workflow** to log in without being asked, for any run, including unattended
  ones: `agent: { command: [...], auth: "gemini-api-key" }`. The ids are the agent's own; if you name one
  it does not offer, the step fails with the list it does offer. An API-key method reads the key from the
  agent's own environment variable, which has to be passed on (`GEMINI_API_KEY` is, through the
  `GEMINI_` prefix; others by `INDABA_ACP_PASS_ENV`).
- **Or be asked.** When you run `indaba run` in a terminal, the workflow names no method and the agent
  offers some, Indaba lists them and you pick one by number. `0` or Enter goes on without logging in
  (for an agent that is already logged in). The question names the `auth:` line that skips it next time.
  With no terminal (CI, a pipe) Indaba never asks and does not log in.

A browser-based method opens the agent's own login; Indaba waits for it. The agent decides what it still
supports: the Gemini CLI, for one, now refuses its personal "Log in with Google" method ("migrate to the
Antigravity suite of products"), so with Gemini use an API key (`gemini-api-key`, from `GEMINI_API_KEY`) or
Vertex AI. Indaba reports such a refusal as a runner that could not run, with the agent's own message. The
agent keeps the credentials itself, so the next run's login is quick. A login that fails is a runner that
could not run: a fallback list moves on to the next runner.

### Pseudo-terminal, and the piped fallback

Agent CLIs behave better when they see a terminal. If the optional `node-pty` package is installed and
loads on your platform, the CLI runners run the agent in a pseudo-terminal. If it is missing or its
native part does not load, they use plain pipes instead; nothing crashes. In a pseudo-terminal, stdout and stderr arrive merged.
A run also uses pipes when `node-pty` would not carry the command as written: on Windows, an argument that starts and ends
with a double quote and holds a space or a tab, or that is a single space or tab. A command holding a NUL character is
refused, with or without `node-pty`.

### Windows: use a native executable

Indaba starts processes without a shell and refuses a `.cmd` or `.bat` shim, because Windows would run it through its
command interpreter, which reads a prompt as commands. A CLI installed with
npm on Windows is often such a shim (`claude.cmd`), and starting it fails. If an agent CLI fails to
start on Windows, point at a native `.exe` (for `codex` and `antigravity`, set `INDABA_CODEX_CMD` or
`INDABA_ANTIGRAVITY_CMD` to the full path of the executable followed by its arguments). Do not wrap a shim in
`cmd /c`: Indaba cannot tell, and the command interpreter would read the prompt as commands. The `shell`
runner is different: it deliberately goes through `cmd.exe`, so commands such as `pnpm test` work there.

This is a known limitation, and the Windows behaviour of the pseudo-terminal runners has not been
confirmed on real installs yet.

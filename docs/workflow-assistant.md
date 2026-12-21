# The workflow assistant

The assistant of `indaba ui` helps you change the workflow you have open by talking about it. You describe what you
want in words, and it proposes changes to the draft that you can read, accept or discard. It is optional, it sends
nothing until you pick a model and confirm where your content goes, and it never saves a file, starts a run or changes
a file on its own.

## Pick a model

Open the panel and Indaba offers the models it finds on your computer. None is chosen for you.

| Offered | When | Model |
| :--- | :--- | :--- |
| Claude Code on this computer | the `claude` program is on your `PATH` | its default, or a name you type |
| Antigravity (`agy`) on this computer | the `agy` program is on your `PATH` | its default, or a name you type |
| OpenRouter | `OPENROUTER_API_KEY` is set | you name it |
| An OpenAI-compatible endpoint | `INDABA_OPENAI_COMPAT_<NAME>_BASE_URL` is set | its `_MODEL`, or a name you type |

Finding a model only looks for files and for whether a variable is set. It runs no program, calls no service and never
reads a key. A program inside the project you serve is not looked at. Agents that Indaba cannot show to work without
their own tools (`gemini`, `opencode` and `codex`) are listed as found and not offered, and so is a program that
is installed only as a `.cmd` file. The Antigravity IDE is not looked for: it gives no answer back to a caller.

## Start from a goal

Press **New workflow** on the Runs or the Workflows page, name it, and say what you want to achieve. The assistant is
open beside a draft that holds one placeholder step; choose a model, confirm where the content goes, and send your goal.
No file exists until you press **Save**, which writes `<name>.workflow.ai.yml` into the first served folder and never
writes over a file.

Changes to commands, runners and permissions start unticked, as always. In a new workflow that is most of them, so tick
the ones you agree to and then accept the chosen changes.

## Where the panel stands

On a wide screen the assistant stands beside the form, the graph and the source. In the graph view, **Expand the
canvas** gives the graph the whole window, beside the assistant where it is open; **Escape** brings the page back. While
a request runs the panel says so and counts the seconds, and a browser tab you have left is marked when the answer
arrives.

## Which to use

The assistant offers the recommended ones itself, in this order:

1. **A model service** such as OpenRouter or your own OpenAI-compatible endpoint: it has no tools.
2. **Claude Code:** called with its tools switched off.
3. **Antigravity (`agy`):** reading, writing and commands were refused in a test, but it can still search the web, and its
   URL and MCP tools were not checked.

An agent of your own over ACP, such as GitHub Copilot CLI, is possible. **It may act without asking: Indaba can only
refuse actions the agent asks permission for.** The setup command and the web view say so before you confirm. Codex is
not offered, as nothing shows that it can run without its own tools.

## An agent of your own

For an agent Indaba does not know, run `indaba settings assistant` and answer `a`. It asks for the program (a name on
`PATH` or a full path) and its arguments, and the agent must speak the Agent Client Protocol (ACP). For GitHub Copilot
CLI that is `copilot` with `--acp`; GitHub calls this a public preview, and it was tried with version 1.0.129. On Windows
the program must be an `.exe`, so an npm install of a CLI, which leaves a `.cmd` file, does not work (`winget install
GitHub.Copilot` gives an `.exe`). The saved agent also
appears in the web view.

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

### Before you use OpenCode

Its [permissions documentation](https://opencode.ai/docs/permissions/) says most actions are allowed by default, so it may
read, change files and run commands without asking. Indaba has not tried it with the assistant. Set its own permissions
first if you add it; Indaba does not change them.

### Before you use GitHub Copilot CLI

- **In a test with version 1.0.129 it read a file outside the project folder without asking.** Treat it as able to read
  what your account can. Writing a file and running a command were refused in the try with version 1.0.129; that is one try, not a guarantee.
- **Each request counts against your Copilot plan.** Indaba shows the cost as unknown; look at your usage on GitHub, or
  with `/usage` in Copilot CLI. What a request costs depends on your plan and the model.
- **Its ACP support is a public preview**, so a new version can behave differently.
- **A request it is refused can end its answer early**, with "Operation cancelled by user".

A workflow file that names Copilot CLI shows no such warning.

## Keep your choice

```bash
indaba settings assistant
```

The command lists what was found, asks which to turn on, asks for a model where one is needed, shows where your content
would go and writes your choice only after you answer `y`. It keeps what your file already holds. With `--plain`, or
without a terminal, it only prints.

## The assistant file

You can also describe a profile yourself, in `assistant.yml`, in the `indaba` folder of your user configuration
folder (the folder that `indaba ui` already uses for the folders you confirmed). The file lives outside every project,
so a project that arrives from somewhere else cannot carry a profile.

```yaml
profiles:
  - name: local-claude
    kind: agent
    runner: acp
    agent: claude
  - name: cheap-service
    kind: service
    runner: openrouter
    model: google/gemini-2.5-flash
```

- A profile of kind `agent` is an agent you already use, started through its runner. The `agent` key names a preset
  or gives a `command` list for the `acp` runner.
- A profile of kind `service` is a model on a service, started through its runner with the `model` you name. The key of
  the service comes from the environment as for every runner, and `assistant.yml` has no place for it. A key that looks
  like a credential (`token`, `password`, `api_key` and similar) is a problem, and the message names the key without
  repeating its value.
- The assistant offers only a runner that can call the model without tools: `acp`, `antigravity`, `claude-code`,
  `openrouter` and the other OpenAI-compatible services, and a plugin runner that declares `canRunWithoutTools`. A profile that names any
  other runner is listed as a problem.
- Names are letters, digits, `_` and `-`. A file with a problem turns the assistant off and the panel lists the
  problems. YAML aliases are not allowed in the file.

A profile of your file takes the place of the same model in the found list. An `assistant` section in a project's `indaba.config` is refused.

## Open the panel

Open a workflow in the editor and choose **Open the assistant**. The panel is available in the form, the graph and the
source view.

1. Choose a model. None is selected for you. Changing it, or its name, asks you to confirm again.
2. Choose whether to send the documentation pack: the workflow format, the catalog of runners and guards, the
   schema and two example workflows. **Show what the documentation pack holds** shows exactly that text.
3. Add documents if you want the assistant to read them: paste text with a name, or name a file by its path inside one
   of the folders that `indaba ui` serves (the folder you started it in, or the folders you gave with `--root`). A path
   that leaves those folders, a link that points outside them, a folder, a binary file and a file over 512 KiB are
   refused.
4. Read where the content goes and confirm it. The panel names the runner, the agent and the model, says that whatever
   service an agent talks to receives the content too, and lists your messages, the text of the draft, the pack and the
   documents. A local agent needs the confirmation too. Changing the profile, the pack or the documents asks again, and
   until you apply or undo a change of the pack or the documents, you can neither send a message nor answer a question.

## What the assistant answers

Each answer is one of four things.

- **A proposal.** A summary and a list of changes in plain words, each with the reason the assistant gives. The panel
  shows the draft as it would look, line by line, and lists any problem the result would have. A proposal that does
  not make a valid workflow cannot be accepted.
- **A question.** At most five per request, each with options, what each option leads to, a recommendation and what
  happens if you do not choose. You pick an option or answer in your own words.
- **An explanation.** Text only, nothing changes.
- **A refusal**, with the reason.

Every answer shows its tokens and cost when the tool reported them, and the word *unknown* when it did not.

## Accepting changes

You can accept all changes except the high-impact ones, accept the ones you ticked, or discard the proposal. The
accepted changes are applied to the draft through the same path as an edit in the form, so you can undo them and nothing
is saved until you save. One acceptance ends the proposal, and the panel says how many of its changes were left out, so
tick everything you want before you accept. If the draft changes while the acceptance is on its way, nothing is applied
and the panel says so.

A change is **high-impact** when it changes what an agent may do or reach: its permission level, an MCP server, a
command that will run, the runner of a step or of a debate participant, a guard that is removed or weakened, who decides
a debate, or how a step is isolated. Removing or replacing a step that had any of these protections counts too, and so
does turning a step into a debate, which stops it from inheriting permissions. High-impact changes are listed first, in
their own group, with the reason each counts and the value it writes. They are never part of accept all, and each one
starts unticked: you tick it by itself, once the panel has shown what the draft would look like, and accept it together
with your other ticked changes. A change to `full` access says in words that the step's agent can change anything and
run anything and nobody approves it. Where a proposal adds or changes a guard, the panel says what that guard checks and
what it does not.

## What stays private

- The assistant runs at the `read` level, in an empty temporary folder, and asks for a call without tools.
  - `claude-code` is started with `--tools ""`, `--strict-mcp-config` and `--no-chrome`, so it has no built-in tool and
    loads none of your MCP servers. It is started with `--permission-mode dontAsk` rather than plan mode, in which it
    would answer with a plan instead of a proposal. Your own Claude Code settings, hooks and memory files still apply.
  - `agy` is started with a `--settings` argument for that run only, which turns off access outside its folder and
    denies reading and writing files, commands, opening and driving pages, and MCP tools. Reading, writing and commands
    were seen to be refused; the rules for pages in a browser and for MCP were not exercised. Your saved settings are not changed.
    **It can still search the web**: no rule stopped that with `agy` 1.6.1, and the confirmation says so. A subagent it
    starts is under the same rules.
  - With `acp`, Indaba passes no MCP server and refuses every permission and file request. An agent that uses its own
    tools without asking Indaba is outside this gate.
  - A service receives the prompt with no tool definitions.
- The server keeps no draft. The page sends the text of the draft with every request, and an accepted proposal comes
  back as edits for the page to apply.
- Indaba does not store the conversation. **Forget this conversation** ends the session and removes its temporary folder.
- Calls can be cancelled. A cancelled or failed call leaves the draft untouched and the panel says why.
- Logs and spans hold counts and the kind of profile, never text of a message, a document or a draft.

## Limits

The context sent in one request is limited, and a request over the limit is refused before it is sent. The pack is cut
to fit by leaving out the examples and then the schema, and the panel says which parts were left out. A prompt carries
at most 50,000 characters of earlier conversation. A session works on one request at a time. At most eight sessions are
open at a time, a session that nobody has used for 30 minutes is closed, and stopping `indaba ui` closes all of them and
removes their temporary folders.

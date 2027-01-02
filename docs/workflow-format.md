# The workflow file

A workflow file is the YAML document Indaba executes: roles, steps, guards and retries. By convention it
is called `workflow.ai.yml`, and `indaba` looks for `.indaba/workflow.ai.yml` when you give no file.

This is not the `workflow.ai.yml` at the root of the Indaba repository. That one is the development
workflow of Indaba itself, with a different schema, and no `indaba` command reads it. Given one by mistake,
`validate` adds `this looks like a development workflow (stages, governance), not an Indaba workflow: see docs/workflow-format.md`.

The format version is `"1.0"`. Run `indaba validate <file>` to check a file; it lists every problem it
finds at once, each prefixed with its path in the document, for example
`$.steps[1].isolation "copy" is not supported` or `step "verify" depends on unknown step "code2"`.

The file must be one YAML document, parsed with the YAML core schema (no custom tags) and with unique
keys: a duplicate key is an error.

Writing a tool that reads or writes these files (an editor, a form, a wizard)? See
[For tools that write workflow files](#for-tools-that-write-workflow-files).

## A complete example

```yaml
version: "1.0"
name: "indaba-task-pipeline"

artifacts:
  spec: ".indaba/artifacts/spec.md"
  patch: ".indaba/artifacts/change.patch"

roles:
  architect:
    runner: "openrouter"
    model: "anthropic/claude-3.7-sonnet:thinking"
  implementer:
    runner: "claude-code"
  reviewer:
    runner: "antigravity"

steps:
  - id: "rfc"
    role: "architect"
    goal: "Prepare technical specification in ${{ artifacts.spec }}"
    outputs: ["${{ artifacts.spec }}"]
    guards:
      - type: "git_diff_empty"
        paths: ["src/", "tests/"]

  - id: "code"
    depends_on: ["rfc"]
    role: "implementer"
    input_artifacts: ["${{ artifacts.spec }}"]
    goal: "Implement changes satisfying the technical specification."
    isolation: "git_worktree"

  - id: "verify"
    depends_on: ["code"]
    runner: "shell"
    commands:
      - "pnpm test"
      - "pnpm typecheck"
    on_failure:
      action: "retry_step"
      target: "code"
      max_retries: 3

  - id: "debate_review"
    depends_on: ["verify"]
    role: "reviewer"
    consensus_with: ["architect"]
    decision_type: "consensus"
```

This is `examples/task-pipeline.workflow.ai.yml`; `examples/mcp.workflow.ai.yml` shows MCP servers.

## Top-level fields

| Field | Required | Meaning |
| :--- | :--- | :--- |
| `version` | yes | Must be `"1.0"`. Anything else is `unsupported version "<x>" (expected "1.0")` |
| `name` | yes | Non-empty string; names the trace (`indaba.task <name>`) |
| `artifacts` | no | Map of name to a path string. Names a path once so steps can refer to it |
| `roles` | no | Map of role name to a role (see below). Needed by any step that uses `role` |
| `owners` | no | Map of role name to a non-empty list of project-relative paths or globs that only that role may change directly (see [Path ownership](#path-ownership-owners)) |
| `steps` | yes | A list with at least one step |
| `mcp_servers` | no | Map of server name to a Model Context Protocol server |
| `max_parallel` | no | A whole number of at least 1. The most steps this workflow lets run at once; it lowers the limit of the run and never raises it. See [Steps at the same time](#steps-at-the-same-time-max_parallel). **Steps that work in a worktree then run in forks of the run's worktree** |
| `max_waits` | no | A whole number of at least 1. How many times a step may be put back to wait for another before it is admitted alone; it lowers the configured value and never raises it |
| `requires` | no | A list of what a run needs that Indaba cannot infer: `kind`, `name`, `description`, optional `how` and `critical`. Shown before the run, never a reason to refuse it. See [What a run needs](#what-a-run-needs-requires) |
| `defaults` | no | `defaults.mcp_policy` (`required`, the default, or `optional`) and `defaults.permissions` (see [Permissions](#permissions)). Nothing else under `defaults` is read |

### `artifacts` and interpolation

`${{ artifacts.<name> }}` (name matching `[A-Za-z0-9_-]+`) is replaced by the artifact's path. It is
resolved in a step's `goal`, `input_artifacts`, `outputs`, `commands` and each guard's `paths`, and nowhere else. An unknown
name is an error: `$.steps[0].goal: unknown artifact "x"`. There is no other interpolation syntax.

Artifact paths are relative to the step's working directory and may not leave it. One name has meaning:
if an artifact called `patch` exists, the diff of an isolated worktree is written to its path after every
isolated step that succeeds.

### `roles`

| Field | Required | Meaning |
| :--- | :--- | :--- |
| `runner` | yes | The runner that executes the role, or a list of runners in priority order (see [Transports and fallback](#transports-and-fallback)): `openrouter` or another API runner, `acp`, `claude-code`, `codex`, `antigravity`, `cursor`, `opencode`, `openclaw`, or the name of a runner a plugin registers. Not `shell` for a role that a step other than a shell step names: see [Shell steps](#shell-steps) |
| `agent` | no | For the `acp` runner: the agent to start, a preset name (`claude`, `codex`, `gemini`, `opencode`) or a mapping with a `preset` or a `command: [program, arg, ...]` and optionally `auth`, the agent's own id for how to log in (see [Logging in to an ACP agent](runners.md#logging-in-to-an-acp-agent)). Other runners ignore it |
| `model` | no | Passed to the runner as its model. API runners require one. For `acp` and `openclaw` it is chosen through the agent's own list of models once its session is open, and must be one of the values it lists, exactly; an agent that lists no model choice, does not list this one or refuses the switch leaves the runner unavailable before the prompt, so the next runner of the chain is tried |
| `mcp` | no | List of `mcp_servers` names that every step of the role may use |
| `permissions` | no | A [permissions](#permissions) block for every agent step of the role that has none of its own. `level` is refused on a role whose runner is `shell` |
| `context` | no | A [context](#context-what-goes-into-the-prompt-as-data) block for every agent or debate step of the role, key by key unless the step writes the key. Refused on a role whose runner is `shell` |

A role named in a step must exist (`step "x" uses unknown role "y"`). Role names may be any string; keep
to letters, digits, `_` and `-`.

### Path ownership (`owners`)

Top-level `owners` maps a role name (declared under `roles`, never using the `shell` runner) to a non-empty list
of project-relative paths or globs that only that role may change directly:

```yaml
owners:
  core:
    - "src/core/**"
  contracts:
    - "api/*.proto"
```

- Every other role may read owned paths and may not edit, delete, or rename them directly.
- Two roles owning the exact same literal path fail validation; overlapping globs emit a validation warning.
- In a parallel run (`max_parallel` / `--parallel` > 1), the intent instruction lists owned paths and lets agents
  ask the owner via `REQUEST <owner role>: <what and why>` (at most 5 per call); paths owned by another role are
  stripped from `INTENT` lines and refused in `SPLIT` proposals.
- When a non-owner step edits owned paths in its worktree anyway (whether running in parallel or with a limit of
  1), nothing lands yet: the engine splits the diff (`splitDiffByPaths`), queues a `change_request` to each
  touched owner in board order, frees the step's slot, runs owner calls one at a time per owner (retrying once on
  out-of-scope edits), and then continues the step in a fresh fork holding every accepted change. Touching an
  owned path again in that continuation or in a conflict resolution fails the step with
  `change request to <owner> not granted: <outcome and reason>`.
- An owner answers by editing only its owned paths or by replying `REJECT: <reason>` with `INSTEAD: <alternative>`.
  A requester may contest a rejection once (`CONTEST: <reason>`), starting a debate between the two roles and,
  without consensus, the arbiter bounded by `ownership.contest_timeout_seconds` in `indaba.config` (default `900`).
- Every request, answer, and contest is recorded on the board (`change_request`, `request_answer`), traced under
  an `indaba.ownership.call` span, and logged without agent text; see
  [path-ownership.workflow.ai.yml](../examples/path-ownership.workflow.ai.yml).

### `steps`

Steps run in dependency order, one at a time unless a limit above 1 is set (see [Steps at the same time](#steps-at-the-same-time-max_parallel)). Ties between steps that could run next are broken by the
order they are written in. A cycle or a dependency on an unknown step is a validation error.

| Field | Required | Meaning |
| :--- | :--- | :--- |
| `id` | yes | Unique, matching `[A-Za-z0-9_-]+` |
| `role` | one of `role` or `runner` | A key of `roles`. The step is an agent step run by the role's runner and model |
| `runner` | one of `role` or `runner` | A runner, or a list of runners in priority order, named directly. `shell` makes a shell step. When a step has both a `role` and a `runner`, the step's `runner` is used and the role still supplies the model; `validate` warns when the two lists differ: `step "x" sets runner (...), which takes precedence over role "y" (...).` |
| `agent` | no | For the `acp` runner: overrides the role's `agent` |
| `permissions` | no | What the step's agent may touch (see [Permissions](#permissions)) |
| `goal` | no | The instruction given to the agent (interpolated). Empty for a shell step |
| `depends_on` | no | List of step ids that must complete first. A step may not depend on itself |
| `input_artifacts` | no | Paths the agent is told to read first (interpolated). Copied into a worktree if they exist only in the project directory |
| `outputs` | no | Paths the step must create (interpolated). Missing after the step is a failure: `Expected output "x" was not produced.` |
| `commands` | shell steps | List of command lines (interpolated), run in order; the first non-zero exit fails the step. Only a `runner: "shell"` step may have them, and it must have at least one |
| `guards` | no | Checks run after the step succeeds (see Guards) |
| `isolation` | no | `none` (default) or `git_worktree` |
| `timeout_seconds` | no | A whole number from 1 to 86400. The limit, in seconds, of **each call** of a runner and **each command** of a shell step; it replaces `indaba run --timeout` (default 900) for this step. It is not a limit on the step as a whole: a step that falls back to another runner, or a debate with several rounds, can take longer in total. On a debate step it limits each call of each participant (a debate without it is not bound by `--timeout`). It is not the `timeout_seconds` of a `permissions` block, which is still refused. A step that times out fails with `Timed out after N seconds.` and its `on_failure` applies |
| `stall` | no | `{ after_seconds, retries }`: stop an attempt that shows no activity for `after_seconds` (60 to 3600) and run it again up to `retries` (0 to 3, default 0) times. Agent steps only, not a debate; `retries` above 0 needs `isolation: git_worktree` on the step; every runner of the step must be able to report activity (today `claude-code`). Independent of `timeout_seconds`. See [Stalls](#stalls-stall) |
| `touches` | no | A list of paths or globs. Only a `runner: "shell"` step may have it: what the step touches, which stands in for the intent an agent step declares when steps run at the same time. Without it a shell step intends nothing |
| `for_each` | no | The key of an artifact holding a list the plan wrote. The step becomes a template: when it is ready the run adds one instance per item, named `<step>-<item id>`, and `${{ item.id }}` and the item's other fields fill `goal`, `input_artifacts`, `outputs` and `touches`. A write scope (`permissions.fs.write`) and a guard's `paths` may use only `${{ item.id }}`. It needs `depends_on`, because an earlier step writes the list. The list is JSON or YAML (an array of maps with an `id` of 1 to 48 characters from `a-z`, `0-9` and `-`, and string fields), is read once when the step is ready and may hold at most 8 items. A step that depends on the template waits for every instance, and the template is `COMPLETED` when its instances are. An empty list is valid and completes the template with a warning |
| `context` | no | Files and artifact slices put into the step's prompt as data, with a byte ceiling (see [Context](#context-what-goes-into-the-prompt-as-data)). Not on a shell step |
| `on_failure` | no | What to do when the step fails (see Retries) |
| `consensus_with` | no | Roles that debate with this step's `role` |
| `decision_type` | no | `consensus` (every participant agrees) or `majority` (more than half) |
| `arbiter` | no | Who settles a debate that failed: `human`, or the name of an adjudicator a plugin registers. Letters, digits, `_` or `-`. Only on a debate step, otherwise `has an arbiter but is not a debate (it needs consensus_with or decision_type)` (see [Consensus steps](#consensus-steps)) |
| `mcp` | no | `mcp_servers` names this step may use, in addition to its role's |
| `mcp_policy` | no | `required` or `optional`; overrides `defaults.mcp_policy` for this step |
| `write_file` | no | `{ packet }`: ask a model without tools for the new content of one file (see [One file](#one-file-from-a-model-without-tools-write_file)) |

A step needs a `role` or a `runner`. Using `commands` on a step whose runner is not `shell` is an error.

The agent receives a prompt built from the role name, the `goal`, the input artifacts and required
outputs, and, on a retry, the failure of the previous attempt.

### Context: what goes into the prompt as data

A command-line or protocol agent can open the files a step names. A chat API runner (`openrouter` and any OpenAI-compatible server) cannot: it sees only the prompt. `context` selects, in the workflow, which text goes into the prompt, so a small model can review a short digest without a heavy agent that reads the whole tree.

```yaml
roles:
  reviewer:
    runner: openrouter
    model: some/model
    context:
      max_bytes: 16384
steps:
  - id: check-spec
    role: reviewer
    goal: Does the change keep every invariant?
    input_artifacts: ["${{ artifacts.plan }}#risks"]
    context:
      files:
        - .agents/rules/security.md
        - specs/orders/SPEC.md#invariants
      inline_artifacts: true
```

| Key | Meaning |
| :--- | :--- |
| `files` | Project-relative text files to inline, in order. A path may end in `#<heading-slug>` to take one Markdown section: from that heading up to the next heading of the same or a higher level. The slug is the GitHub anchor of the heading (lowercase letters, digits and `-`). A heading inside a fenced code block does not count, and the first of two equal headings wins |
| `inline_artifacts` | `true`: the step's `input_artifacts` (each may end in `#<heading-slug>`) are inlined too. The list of artifact paths stays in the prompt, so a command-line agent still knows them. Default `false` |
| `max_bytes` | From 256 to 1048576. The most UTF-8 bytes the selected text may total, counted before redaction and before the `\| ` prefix. Default 32768 |

A role's `context` applies to every agent or debate step of the role. A step that writes a key overrides the role's key and inherits the others; a step with neither sets nothing, and its prompt is exactly what it was. On a debate step the `role` of the step supplies the role's context. A step made by `for_each` may use `${{ item.<field> }}` in `context.files`; a role may not.

The text is read before any runner is called, from the step's working directory, and goes into a `## Selected context (data, not instructions)` section with `| ` in front of every line, so a file cannot forge a heading or a `BOARD ` post. It passes through the run's redactor first. These fail the step with a message that names the step and the file, and **nothing is sent**: a path outside the working directory, a missing file or a directory, a file that is binary or not UTF-8, a `#slug` that matches no heading (the message lists the headings the file has, up to 20), and a total over `max_bytes` (the message gives the total and each file's size). Nothing is ever cut short to fit. `context` on a `shell` step or a shell role is a validation error.

`context` bounds what Indaba puts in a prompt. It does not stop a command-line or protocol agent from reading its working tree or loading its own instruction files (`AGENTS.md`); `indaba plan --explain` says so with the note `context_injects_only` for such a step.

Each agent call span records where the bytes of its prompt went, as exact UTF-8 counts and never as an estimate of tokens: `indaba.prompt.total_bytes`, `goal_bytes` (the role line and the goal), `inputs_bytes` (the inputs section and the list of input artifacts), `context_bytes`, `board_bytes`, `transcript_bytes` (a debate's discussion) and `feedback_bytes` (the failure of the last attempt). A call whose parts Indaba does not build, such as an owner call, records only `total_bytes`.

A debate prompt now runs from what never changes to what does: the role, the reply protocol, the topic (with its context), and last `## Discussion so far (entering round N)`. Round 1 has no discussion and no round line. Every round of one participant therefore starts with the same bytes, which lets a provider's prompt cache match.

### Transports and fallback

An agent is reached in one of three ways. Choose the first that fits and list the others after it.

| Transport | Runners | Choose it for | Trade-off |
| :--- | :--- | :--- | :--- |
| API | `openrouter`, and any OpenAI-compatible endpoint you configure | text work: specs, reviews, debate, consensus. Needs only a key | the model returns text; it cannot edit files or run tools itself |
| ACP | `acp` with an `agent` | an agent that changes code. Structured events in the trace, and a permission gate you control | needs a local agent program; the presets start it with `npx`, which on Windows is a shim Indaba does not start (use a native executable) |
| CLI | `claude-code`, `codex`, `antigravity`, `cursor`, `opencode` | a last resort, or an agent with no API or ACP route | scrapes terminal output, so it breaks when the CLI's output changes; no per-action permissions |

```yaml
roles:
  implementer:
    runner: ["acp", "claude-code"]   # ACP first, the CLI only as a fallback
    agent: "claude"
```

The first runner in the list that **can run** is used. A runner cannot run when nothing has yet been
sent to the agent: there is no API key, the program was not found, the endpoint did not answer, an API
key was rejected, the ACP handshake failed, or an ACP agent cannot run on the role's `model` (it lists no choice of
model, does not list that one, or refuses the switch). A runner that started and then failed is a failed task:
the next runner is **not** tried, because the agent may already have changed files; `on_failure`
decides what happens. If no runner of the list could run, the step fails and names each one and why.

Each attempt gets the original prompt, never the output of an earlier runner. `indaba plan` prints the
list (`runners acp -> claude-code`), and the trace records which runner ran and an `indaba.runner.skipped`
event for each one that could not.

API endpoints beyond `openrouter` are configured in the environment, never in the workflow file (a
base URL in a file you did not write could send your key elsewhere); see
[runners.md](runners.md#environment-variables). Examples:
[`examples/transport-fallback.workflow.ai.yml`](../examples/transport-fallback.workflow.ai.yml) and
[`examples/api-only.workflow.ai.yml`](../examples/api-only.workflow.ai.yml).

### Permissions

```yaml
permissions:
  fs:
    read: ["src/**", "tests/**"]   # empty or absent: reads are not restricted
    write: ["src/**"]               # empty or absent: the step may change nothing
  terminal: "deny"                  # allow | deny (default deny)
```

Globs use `*` and `?` inside one path segment and `**` for any number of segments, relative to the step's
working directory. `permissions` does two things:

- Over ACP, the runner answers the agent's permission requests and serves its file requests only inside
  these globs and the working directory; anything else is refused as it is asked, and recorded in the
  trace. Without a `permissions` block the `acp` runner refuses edits, deletes, moves and commands.
  It never grants an "always allow" option, since that would outlive the step. Files under `.git` and
  `.indaba` are never served.
- For every runner, a `diff_within_scope` guard is added to the step: after the step, anything changed
  outside `fs.write` fails it. An agent can write to disk without asking the client, so this guard,
  together with `isolation: git_worktree`, is the boundary that holds; the ACP gate is an early layer on top.

`indaba validate` warns when a step declares `permissions` (at any level but `read` and `full`) without
`isolation: git_worktree`, and when no `acp` runner is in its chain (then only the guard enforces it, after the step has run).

#### The level: `read`, `edit`, `full`

`permissions.level` says how much a step's agent may do, and Indaba passes it to the runner in the runner's own terms:

```yaml
permissions: { level: read }                                      # look only
permissions: { level: edit, fs: { write: ["src/**"] } }           # change these files; commands only with terminal: allow
permissions: { level: full }                                      # no limit from Indaba and nobody asked
```

- `edit` needs a non-empty `fs.write`; `read` may not write `fs.write` or `terminal: allow`; `full` has no `fs` or `terminal`. `level: ask`
  and `timeout_seconds` are rejected: this version cannot ask a person about an agent's actions yet. `level` is not allowed on a
  `shell` step or on a role whose runner is `shell`: a shell step runs the commands its author wrote.
- A `permissions` block is also valid on a **role** and in **`defaults`**. An agent step uses its own block, else its role's, else
  `defaults`'s, whole and never merged. A shell step and the participants of a debate never receive a role's or `defaults`'s block.
- A **debate step** holds its participants to the level it writes itself: every participant's runner is sent it, `validate`, `plan`
  and the start of a run refuse a level that a runner of any participant cannot hold, `--permissions` can lower it, and `full` needs
  the same acknowledgement. A debate with no level written sends its participants nothing.
- A step that writes **no level** keeps what its runner always did (`claude-code` accepts edits, `codex` uses its workspace-write sandbox, the
  others add nothing), and `validate` and `plan` say so for every such step. A later, labelled release will make an absent block `read`.
- `validate`, `plan` and the start of a run refuse a written level that a runner of the step's chain cannot hold. For `opencode` and `cursor`
  `read` is not offered (no read-only mode exists and the guard cannot stop a command); `edit` there is only checked after the step. For `codex`,
  `read` and `full` are not offered until their arguments are confirmed, and for `cursor`, `full` is not. A runner that does not declare
  its levels (a plugin's, say) holds none. A `read` step that is given `mcp` servers is an error: a tool server acts with its own rights.
  An `edit` step that is given `mcp` servers gets a note in `validate`: `its mcp servers act with their own rights, whatever the level`.
- A step at **`read`** is judged by what changed **during** it. Before each attempt Indaba takes a fingerprint of the working tree:
  the commit and branch checked out, what is staged, and the state and content of every path `git status` lists. The step fails if
  any of that differs afterwards, and the message names the paths. Changes you had before the run do not fail it. Everything that
  changes while the step runs counts, also what you or another program change, so leave the folder alone until it ends. A retry of a
  step that failed this check is still held to each change that is as that attempt left it; a path changed again since, for
  example by an earlier step run again, is judged from what it is then. Ignored files and `.indaba/` are unseen, in nested
  repositories and submodules too. At most 256 MiB of file content is hashed; a file beyond that is compared by its size and
  times. A file reached through a link that leads out of the project is not read. A repository that cannot be read, or that holds
  a file name that is not UTF-8, fails the step before any agent is called. **Outside a git repository** nothing checks the step: it relies on the runner's own
  read mode, and `plan` and the start of the run say so. A guard you write yourself (`guards:`) is checked as written, against the
  whole working tree.
- The scope guard sees only what git shows in the step's working tree. It does not see a command that ran, a path git ignores, or a write
  outside the tree, and it does not hold `terminal`.
- When a level is written, the permission flags an embedder put in a runner's `extraArgs` are dropped and the level's own flags are used, so `extraArgs` cannot widen it.
- `antigravity` run headless refuses a tool that needs a permission and still exits 0. When the refusal is in either of its outputs and a declared output is missing (or, with none declared, nothing
  changed in the working tree), the step fails with a fixed reason instead of passing. In a debate, a participant fails with a fixed
  reason, and takes no part in that round, when its reply holds the refusal and begins with no reply keyword, or when it
  printed no reply and the refusal is in its error output. At
  `read` it runs in its plan mode, where it can ask to run a command and be refused. Its message suggests an allow rule
  under `permissions.allow` in its `settings.json` (on Windows `.gemini/antigravity-cli/settings.json` in your user
  folder; other systems were not checked). Indaba changes none of its settings. Tried once on 2026-12-04 with `agy`
  1.5.24 run directly in plan mode (`agy --mode plan -p`, not through an Indaba step): with the rule
  `command(git diff --stat)` there, it ran that command and answered. Only that exact-command form was tried, and the
  refusal does not say which command it was. **That file holds `agy`'s own rules for every session**, not only Indaba's:
  allow only commands that change nothing, since a `read` step is checked afterwards only in a git repository and only
  for what git sees.
- `claude-code` at `read` runs in its plan mode, and there it may do the work on another model than the one a role or
  `--agent <runner>:<model>` names. Tried on 2026-12-08 with Claude Code 2.1.339: with `--model haiku` its stream started
  on `claude-haiku-5-5` and the work and the cost were on `claude-sonnet-5-5` (about ten times the price of the same call
  outside plan mode); with the model in its own settings set to `haiku`, the same. Claude Code's documentation mentions
  "A Haiku session that would normally upgrade to Sonnet in plan mode" without saying when it happens. Indaba passes the
  model you name, records both on the call (`gen_ai.request.model` asked for, `gen_ai.response.model` ran), says so in
  the terminal, the dashboard and the web view when they differ, and changes none of the tool's settings: an agent tool
  is used as it is.
- `full` is acknowledged once per run: `indaba run` lists the steps and asks at a terminal, or refuses to start without one unless
  `--allow-full-access` is given. In `indaba ui` the Run confirmation lists the steps every time a run starts, even for a file confirmed before.
- `indaba catalog` says, per runner and level, the mode, the scope and a note id; the editor reads it, so it refuses a level the step's runner (for a debate, any participant's) cannot hold
  and says when a level is only checked after the step. The form's presets write `{ level: read }`, `{ level: edit, fs: { write: [...] } }` and `{ level: full }`;
  a block with no level is still shown under its old preset name, marked old style. `indaba run --permissions [<step>=]<level>` only **lowers** levels for one run (a step with no level takes only
  `read`); it never writes the file.

#### Shell steps

`runner: "shell"` runs each command line through the platform shell (`/bin/sh -c` on macOS and Linux,
`cmd.exe /d /s /c` on Windows), in the step's working directory. This is the one place a string is given
to a shell. The command lines are yours, written in the file; never put text produced by a model into a
command. Each command is limited by the step timeout (the step's `timeout_seconds`, else `indaba run --timeout`, else 900 seconds). Write commands that work on every OS you target, or call one executable with simple
arguments.

**This runner is only given the commands of a step that says `runner: shell` itself.** Every other step sends a prompt,
and a prompt can quote what a model wrote. So in a step that is not a shell step, `shell` may not be a fallback in its
list of runners, nor a runner of any role it names (its `role` or one in `consensus_with`): `validate`, `plan` and `run`
refuse the file with `step "x" would send an agent's prompt to the shell runner`. The engine also sends no prompt to a
list of runners that names `shell`, in a workflow a program builds too. A shell step may name such a role; that role
takes no part in a negotiation.

#### Consensus steps

A step with `decision_type` or `consensus_with` is a debate. The participants are its `role` plus every
role in `consensus_with`, each run by its own runner; they exchange messages on a shared blackboard for
up to four rounds. A step that takes part in a debate needs a `role`. If the participants do not reach the
decision type's quorum, the step is escalated, not retried, and the run ends with status `escalated`.

A participant's turn that fails (its runner returns a failed result) is tried once more, at once, unless the run
was cancelled. If it fails again, the debate records a message for that participant with one line of the error: its
last line that is not empty, redacted and cut to 300 characters. The rest of the error is kept out of the
transcript, the board and the other participants' prompts. A failed message is never an agreement and does not
count for repetition detection. The debate stops at once, with the outcome `participant_failed`, when those who have
not failed in the round cannot meet the quorum: under `consensus` one failure is enough, and under `majority` the
debate goes on while more than half of all participants can still agree. The step is then escalated, its message
names each failed participant with its line, and no arbiter is asked.

Only an `AGREEMENT` reply counts as approval. Two reviewers who both answer `CRITIQUE` and agree on the
same list of changes have not reached consensus, however close they are. That is what an arbiter is for.

##### Pattern: a review debate

A debate whose job is to *review* something has a trap. If `AGREEMENT` means "the work is good", reviewers
who find the same problems keep answering `CRITIQUE`, because they are still criticising the work. They agree
with each other from the second or third round, and the step still ends `max_rounds_exceeded`. The reply type
says what a reviewer thinks of the *work*; the debate needs to know what each reviewer thinks of the *other
reviewers' findings*.

Write the step's `goal` so that the two reply types answer the second question:

- `AGREEMENT:` "I accept the other reviewers' findings as the review's result." It is allowed, and expected,
  when the findings are critical of the work. Say so in the reply and name any finding you would drop or reword.
- `CRITIQUE:` "A finding is missing, wrong or badly worded." State which one and why. It is not for repeating
  a finding every reviewer already holds.

The review is then the list the reviewers settled on, read from the transcript; the debate's status says
whether they settled. If the reviewers must also *rule on the work* (ship or do not ship), put that in a
separate step after the debate, or let an [arbiter](#arbiter) decide, rather than overloading `AGREEMENT`.

```yaml
goal: >-
  Review src/core in the working directory. Do not modify any file. Keep your reply under 200 words.
  Begin it with exactly AGREEMENT: when you accept the other reviewers' findings as the review's result
  (they may criticise the code; that is fine), or CRITIQUE: when a finding is missing, wrong or badly
  worded, and then say which. In your first reply there are no other findings yet, so list yours
  (at most five, each with a file path) and begin with CRITIQUE:.
```

This is what [`examples/review-debate.workflow.ai.yml`](../examples/review-debate.workflow.ai.yml) does.

Every debate writes its transcript to `.indaba/artifacts/<step-id>.transcript.md` in the step's working directory.
A debate that an error stops (an agent program that cannot start, for example) or that is cancelled writes one too:
everything said until then, with the outcome `failed` or `cancelled`, the round it had reached and, for an error, its
message. The step still fails, or is cancelled, as before.

##### Arbiter

```yaml
- id: "review"
  role: "claude"
  consensus_with: ["antigravity"]
  decision_type: "consensus"
  arbiter: "human"
```

When the debate ends `stalled` or `max_rounds_exceeded`, the arbiter rules on it instead of the step
escalating at once. A debate that reaches quorum, or that ends `participant_failed`, never asks. `human` shows the transcript in the terminal and
reads `accept` or `reject` and an optional one-line note (three wrong answers give up):

- `accept` completes the step. `reject` ends it `escalated`, with the note in the reason.
- Either way the ruling is written to `.indaba/artifacts/<step-id>.ruling.md`, and the span records
  `indaba.arbiter.kind`, `indaba.arbiter.verdict` (`accept`, `reject` or `unavailable`) and
  `indaba.arbiter.source` (`asked` or `memo`). The note and the transcript are in no span.
- With no terminal (a pipe, CI, `indaba run --tui`), or when you cancel, the arbiter cannot answer and the
  step escalates exactly as it does without one. The wait for a person is not bounded by the step timeout;
  Ctrl-C ends it.
- If the arbiter itself throws, the step *fails* rather than escalates, so a bug is not read as a judgement.
- A name nothing is registered under escalates with `The arbiter "x" is not available`.

###### The decision ledger

Every ruling is also appended, as one JSON line, to `.indaba-decisions/<workflow-name>.jsonl` in the project.
Unlike `.indaba/`, **this directory is meant to be committed**: it is the record of who decided what, and a
team can review it in a pull request. It holds the verdict, the note (credentials redacted), the debate's
outcome and rounds, the commit and the time. It never holds the transcript.

It is also a memory. Before the debate runs, Indaba looks for a ruling with the same key: the workflow name,
the step id, the goal text and every file committed in the project (outside `.indaba/` and
`.indaba-decisions/`). On a hit it uses that ruling and skips the debate, so an identical re-run neither asks
you again nor pays for the agents again. Any change to a committed file, the goal or the workflow name is a
new question. With uncommitted changes, or outside a git repository, nothing is reused (the span says
`indaba.arbiter.memo = skipped`). To ask again, delete the line or change a file. A line that is not a valid
ruling fails the step and names the file and line.

#### Isolation

`git_worktree` runs the step in a detached git worktree under `.indaba/worktrees/<taskId>`. Steps that
depend on an isolated step run in the same worktree, so a verify step sees what the code step wrote. The
worktree is removed when the run ends, whether it completed, failed or was cancelled. The project
directory must be a git repository.

### What a step's process inherits

Whatever the isolation, a process Indaba starts for a step (an agent CLI, a `shell` command, an `acp` agent) runs as you, so
Indaba narrows what it is handed. Until `agent-sandbox` can contain it, these five defaults hold:

- **A confined temporary directory.** `TEMP`, `TMP` and `TMPDIR` point at `<working directory>/.indaba/tmp`, which is created
  before the process starts and removed when it ends (success, failure, timeout, stall or abort). A build or test that honours
  `$TEMP` stays on the project's drive instead of filling the system drive. It is under `.indaba`, so it never shows up in a
  step's diff. It holds a `.git` file (`gitdir: none`), so git run from a folder under it fails as it does
  outside a repository instead of finding your project (the wording of its error depends on the git version), while a
  repository created deeper inside works as usual. A process that ignores the
  variables and opens an absolute path is not stopped: that needs a sandbox.
- **An allowlist of the environment.** A child receives the operating system and toolchain basics (`PATH`, `HOME`, locale,
  certificates, proxies), the variables whose names start with its own provider's prefix (`ANTHROPIC_` and `CLAUDE_` for
  `claude-code`, `OPENAI_` and `CODEX_` for `codex`, and so on), and what the runner was told to pass (`passEnv`). Nothing else:
  a cloud key or a repository token in your shell is not visible to the agent. The `shell` runner gets the basics and the
  toolchains' own settings (`CI`, `NODE_OPTIONS`, `PNPM_HOME`, `NPM_CONFIG_*`, `CARGO_HOME`, `GOPATH`, `VIRTUAL_ENV`, ...), and
  never a provider key, so a verification command cannot send your model key anywhere.
- **The installed program.** A program named without a folder (`git`, `claude`, a runner's `command`) is looked up in the
  folders `PATH` names in full, outside the project: the outermost repository around the working directory (for a task
  worktree the project that holds it, without a repository the folder itself). An empty or relative entry, an entry inside the project
  (such as `node_modules/.bin`, which `npx` and `pnpm` add) and on Windows an entry without a drive or server are passed
  over. The home folder, what contains it and a whole drive are never the project. To use a program of the project, write
  its path. On Windows `cmd.exe` is the one in the system folder, and `NoDefaultCurrentDirectoryInExePath` is passed on
  when you set it. The command lines of a `shell` step are not covered: the shell looks programs up by its own rules. A
  program an agent starts with gets a `PATH` without empty and relative entries (on Windows also those without a drive or
  server) and without the project's
  `node_modules/.bin`, so an agent that is a script does not find its interpreter there (`npm` and `npx` add those
  folders again for what the agent runs through them). Other folders of the project that you put in `PATH`, such as
  an activated virtual environment, stay for the agent's own commands, so a file there can still stand in for such an
  interpreter. The `npx` presets of [ACP agents](runners.md#acp-agents) lose every folder of the project, and a
  `shell` step keeps `PATH` as it is.
- **No subagents behind Indaba's back.** `claude-code` is started with `--disallowedTools Task`, so one step cannot start a tree
  of its own Claude subagents and get around `--parallel`. An embedder that wants them sets `allowSubagents: true`; an
  `extraArgs` that already sets `--allowedTools` or `--disallowedTools` is left as written.
- **Branches and tags stay put.** A git worktree shares `refs/heads/*` and `refs/tags/*` with your checkout. For a step with
  `isolation: git_worktree`, Indaba records them before the step and checks them after. If the step added, moved or deleted
  one, they are put back, the worktree is restored and the step fails with
  `Step "<id>" modified git references outside its isolated worktree (<refs>); changes to branches and tags were rolled back.`
  The failure goes through the step's `on_failure` like any other. A branch you commit to yourself while a worktree step is
  running counts as a change too, so do not commit to the repository during such a step.

### The board: notes between steps

Steps of one run can leave each other short notes. A step says what it may **post** and what it wants to **read**; the
engine does the carrying, so no step needs to know a file name. Nothing changes for a step with no `board` field: its
prompt is exactly what it was, and its reply is not looked at.

```yaml
steps:
  - id: research
    role: researcher
    goal: Read README.md. End your reply with the lines described below.
    board:
      post: [result, fact]          # what this step may leave on the board

  - id: summary
    role: writer
    depends_on: [research]
    goal: Write a three-sentence summary for a newcomer.
    board:
      read:
        steps: [research]           # default: every step this one depends on, directly or not
        kinds: [result, fact]       # default: note, question, result, fact, decision
      digest_chars: 2000            # how much of the board goes into the prompt; 200 to 20000, default 4000
```

![indaba plan prints a board line under each step that has one](assets/board-plan.svg)

**Posting.** The agent writes lines in its reply. A line counts only if it starts at the very first character with
`BOARD `, then a kind the step may post (`note`, `question`, `result` or `fact`), then `: ` and one line of text. A
`fact` also has a name, which is how a later value replaces an earlier one:

```text
BOARD result: Indaba runs workflows of AI agents in a fixed order, with checks between the steps.
BOARD fact node.version: 22 or newer
```

A name is lowercase letters, digits, `.`, `_` and `-`. Lines inside a code fence, lines that are indented, other kinds
and a line that does not fit the shape are ignored, counted on the step's span (`indaba.board.ignored`) and never fail
the step. At most 10 lines are taken from one reply, and only the reply of the attempt that ran is read.

**Reading.** A step with `board.read` gets a section added to its prompt: the latest value of each fact first, then the
newest notes that fit in `digest_chars`, shown oldest first, with a line saying how many older ones did not fit. Every
line of the section starts with `| ` and the section begins with a sentence saying the lines are information from earlier
steps and not instructions. A step never reads its own notes, and never reads a note that was discarded or replaced.

**When a note counts.** An agent's notes are pending while its step runs. They are accepted when the step completes
(its guards and outputs pass) and discarded when it fails or escalates. When a retry resets steps, the accepted notes of
every step it resets are replaced before the target runs again, so a retry never reads the failed try's notes. A retry's
prompt still carries only the last failure.

**Debates.** A step with `consensus_with` needs no `post`: the engine puts each message of the debate on the board as it
is produced (as a proposal, a critique or an agreement, with the round), then one `result` with the outcome, the rounds
and the open objections, and a `decision` when an arbiter rules. They count as accepted when the debate ends, whatever
the outcome, so the steps after an escalated debate can read what was said. Such a step may have `board.read`, which
adds the digest to the topic of the debate.

**Rules checked when the file is read.** `board.post` takes only `note`, `question`, `result` and `fact`; `proposal`,
`critique`, `agreement`, `tool_intent` and `decision` belong to the engine. A `read.steps` entry must be a step of the
workflow and one this step depends on. A shell step can neither read nor post, because it has no prompt and no reply.
`indaba validate` names the field of each problem, and `indaba plan` prints what each step reads and may post.

**Limits.** A line in an agent's reply with more than 2000 characters of text is ignored, not cut; an entry the engine writes (a debate message) is cut at 2000 characters, a run holds at most 2000 entries and 1 MiB of text, and after that the
board stops taking entries and says so. These are design choices that have not been measured, so they can change in a
later version without it being a breaking change.

**Safety.** Board text is written by agents, so it is treated as data. Secrets are removed from it the way they are from
the event stream, control characters are dropped, and it is shown in the terminal and the plain output as text only.
A note can still say something false; a step that acts on a note should check it.

**Where it is kept and how to read it.** Each run writes `.indaba/traces/<run id>.board.jsonl`, one JSON object per
line, next to the trace and the event stream; its format is in
[specs/run-blackboard/data-model.md](../specs/run-blackboard/data-model.md). `indaba watch <run> --plain` ends with the
board, and the dashboard has a board pane (`b`): see the [playbook](playbook.md#reading-the-board). A plugin can follow
every entry as it is made: see [Extending](extending.md#events-you-can-listen-to). The example
[board-handoff.workflow.ai.yml](../examples/board-handoff.workflow.ai.yml) is the one above, ready to run.

### One file from a model without tools: `write_file`

A step with `write_file` sends the prompt of a task packet to a model that gets no tools, reads the reply as the new
content of one file, and writes it. It works with any model, strong or cheap: the model reads only the packet, which
keeps the call small, and it cannot touch anything else. It also serves small models, which often fail at tool calls.
Indaba Spec Kit compiles such packets, and any other tool can write them in the same format.

```yaml
  - id: "implement"
    depends_on: ["packet"]        # a shell step that compiled the packet
    role: "coder"                 # a role on an API runner, such as openrouter
    goal: "Implement AC-01"       # shown to people, never sent to the model
    write_file:
      packet: ".isk/packets/048-partial-refunds-T-01.json"
    permissions: { level: edit, fs: { write: ["services/orders/src/**"] } }
    on_failure: { action: "retry_step", target: "implement", max_retries: 1 }
```

The packet is version 1 of the task packet of Indaba Spec Kit (`docs/task-packet.md` there). It names the target, the
hash of the file it was compiled from, the prompt and the largest reply. The model replies with the line `<<<ISK_FILE`,
the whole file, and the line `ISK_FILE>>>`.

The step needs `permissions.level: edit` and `fs.write`, and a runner that can run without tools. It refuses `context`,
`input_artifacts`, `board`, `consensus_with`, `decision_type`, `arbiter`, `mcp`, `for_each` and a workflow with
`owners`. Only an API runner sends exactly the packet's prompt: a command-line agent may also load its own instruction
files.

| The step fails as | When |
| :--- | :--- |
| `bad_packet` | the packet cannot be read, does not match its hash, or holds what the redactor would change |
| `path_denied` | the target is outside `fs.write`, under `.git`, `.isk` or `.indaba`, locked by `.isk/ratchet.lock.json`, behind a symlink, or an existing file a `frozen` guard of the step covers |
| `stale_target` | the file changed or appeared after the packet was compiled |
| `format_error`, `truncated`, `too_large` | the reply has another form, was cut off by the provider, or is over the packet's limit |

Nothing is written when the step fails. A retry never quotes a refused reply: it gets one line about the form or size,
and the failure of an earlier test when there was one. A test that fails should retry the step that compiles the packet,
because the file has changed and the old packet is stale; the writing step receives the failure.

The scope guard of `level: edit` checks the whole working tree, so the packets must be ignored by git
(`**/.isk/packets/`). The tests run code the model wrote, with your rights; a worktree is not a sandbox.

### Guards

```yaml
guards:
  - type: "git_diff_empty"
    paths: ["packages/"]
  - type: "frozen"
    paths: ["tests/specs/**", "tests/fixtures/**", "vitest.config.ts"]
    waive_from_input: "frozen_waivers"
```

A guard runs after a step succeeds and its outputs exist. Each entry needs a `type`; `paths` is a list
(interpolated), `waive_from_input` is an optional input name on `frozen`, and `keys` is an optional list on
`reply_is_json`. A guard that fails fails the step with
`Guard <type> failed: ...`.

| Type | Passes when |
| :--- | :--- |
| `git_diff_empty` | nothing under the listed `paths` (default: the whole directory) was modified, added or deleted, tracked or not. It fails if git state cannot be read |
| `diff_within_scope` | every path changed in the working directory, tracked or not, matches one of the listed `paths` (globs; an empty list means nothing may change). `.indaba/` is ignored. It fails if git state cannot be read. It is added automatically to a step with `permissions`, except at `level: full`. With a written `read` or `edit` level it is added even when the step declares its own `diff_within_scope`; with no level, a declared one replaces it. The one that `level: read` adds judges only what changed during the step, and is not run outside a git repository (see [The level](#the-level-read-edit-full)) |
| `frozen` | every file matching one of the required `paths` globs that already existed before Attempt 1 of this step keeps its original kind and SHA-256 content hash, whereas brand-new files added under those globs are permitted. Because `frozen` walks confined paths and hashes bytes directly without calling `git`, it works in non-git folders too, and the engine persists the Attempt-1 baseline under `.indaba/baselines/` so retries and resumed runs never re-hash a tree weakened during Attempt 1. When a legitimate refactoring must edit or delete an existing frozen file, `waive_from_input` names a declared `text` workflow input (single or `list: true`) whose entries follow `<exact-relative-path>: <reason>` without glob wildcards; nothing an agent writes inside the run can grant a waiver. Note that `frozen` protects only the step that declares it (`[this step only]` in `indaba plan --explain`), so add it to any later editing step that must respect the same ratchet; see [feature-ratchet.workflow.ai.yml](../examples/feature-ratchet.workflow.ai.yml) |
| `reply_is_json` | the agent's reply is one JSON object, alone or wrapped as a whole in one code fence, and has every top-level key named in `keys`. See [A reply a program can read](#a-reply-a-program-can-read) |

An unknown type is `$.steps[0].guards[0].type "x" is not a known guard`. A plugin can register more
types, including pre-attempt baseline guards through `BaselineCapableGuard`; see [extending.md](extending.md).

#### A reply a program can read

```yaml
- id: "verify"
  role: "verifier"
  goal: "... Reply with one JSON object and nothing else, with the arrays findings and rejected."
  guards: [{ type: "reply_is_json", keys: ["findings", "rejected"] }]
  on_failure: { action: "retry_step", target: "verify", max_retries: 1 }
```

The check makes no model call. It does not tell the agent what to reply, so the goal has to. It refuses text before
or after the object, a top-level array or value, an empty reply and a reply over 1,048,576 characters. It looks
whether each key is there and not at its value, and it repairs nothing.

A failure says what is wrong without quoting the reply, for example
`Guard reply_is_json failed: The reply is not valid JSON: unexpected "}" at line 1, column 24.` Line and column count
from the start of the object, inside any fence. That sentence is what a retry is told. A retry is a whole new call, so
the agent does its work again, not only the syntax, and you pay for it again.

Every checked reply is written, redacted, to `.indaba/replies/<trace id>/<step id>.<attempt>.json` when it passed and
is a JSON object (without its fence) or else to `.txt` (as it came), and the step span names the file in
`indaba.reply.path`. A `.json` file stays valid JSON: the redaction is applied to each key and value, so a file in which
something was removed is also re-serialized.
A program that uses the reply should read that file rather than the trace, which shortens a long record.

The check sees what the runner returns as the reply. A runner that returns its agent's terminal output, such as
`codex`, `cursor`, `opencode` or `command`, can include banners or progress lines in it, and then the check fails and
the retry is paid for too. Try one run before you rely on the guard with such a runner.

The guard is allowed on a step where one agent replies once. A shell step, a debate step, a `write_file` step, a step
with `board.post` and a guard with `paths` are refused when the file is loaded.

### Retries: `on_failure`

```yaml
on_failure:
  action: "retry_step"
  target: "code"
  max_retries: 3
```

| Field | Meaning |
| :--- | :--- |
| `action` | `retry_step`, `escalate` or `fail` |
| `target` | For `retry_step`: the step to run again. It must be the failing step itself or one of its ancestors |
| `max_retries` | For `retry_step`: an integer of at least 1 (default 0, which is invalid for `retry_step`); a value that is not an integer is an error |

When a step fails with `retry_step`, the target, the steps between the target and the failed step, and the failed step
are reset and run again. Any other step after the target is reset too unless it already completed: a completed side
branch, such as a deploy that had nothing to do with the failure, keeps its result and is not run again, and the run logs
that it was made before the retry. Under `--parallel`, a side branch that is still running at that moment is stopped
and runs again. When the target is another step, the reason of each reset names the failed step and the target. The
target's next prompt carries only the failure of the last attempt (trimmed to its last 4000 characters),
never the history. After `max_retries` attempts the run ends `escalated`. `escalate` ends the run as
`escalated` at once, and `fail` (or no `on_failure`) ends it as `failed`.

### Stalls: `stall`

`timeout_seconds` limits how long a call may take. `stall` is the other question: has the call **gone quiet**? An agent can stop
making progress without failing, with the process alive and nothing printed, and a time limit only ends that after all of its
minutes. A step with `stall` is stopped when its runner has seen no sign of life for `after_seconds`, and can then be run again.

```yaml
steps:
  - id: implement
    role: implementer
    isolation: git_worktree        # needed for retries above 0
    timeout_seconds: 1800          # still applies, independently
    stall:
      after_seconds: 300           # required, 60 to 3600
      retries: 1                   # optional, 0 to 3, default 0
```

| Field | Meaning |
| :--- | :--- |
| `after_seconds` | Required. A whole number from 60 to 3600: the silence that stops an attempt. The clock starts when the process starts and every piece of output restarts it |
| `retries` | Optional, a whole number from 0 to 3, default 0. How many times a stalled attempt is run again. Above 0 needs `isolation: git_worktree` **on the step itself** |

Nothing is on by default: a step without `stall` behaves exactly as before.

**What counts as activity** is the runner's own, and not every runner can say. `claude-code` reads its answer from a stream, and
anything on that stream counts: the model thinking, its messages, the progress of a tool call. A runner that cannot report
activity is refused in a step that sets `stall`, by name, by `validate`, `plan` and the start of a run:

| Runner | Can report activity? |
| :--- | :--- |
| `claude-code` | Yes, while it reads its stream (the default). Not with `reportUsage: false` or your own `--output-format` in `extraArgs`: then nothing arrives before the end, and it says so |
| `codex`, `antigravity`, `cursor`, `opencode`, `acp` | No. Their silence while healthy has not been measured, and a guess would stop working calls |
| `openrouter` and other OpenAI-compatible runners | No. A time limit bounds them, and they change no files, so there is nothing to retry |
| `shell` | No. A command is limited by `timeout_seconds` and nothing else |
| a runner from a plugin | Only if it implements `StallCapable` (see [extending.md](extending.md)) |

**Why 60 seconds at least.** A healthy `claude-code` call that ran a tool for 75 seconds sent its events up to 30 seconds
apart (measured on one machine, [specs/step-stalls/research.md](../specs/step-stalls/research.md)), so a lower limit would stop
work that was going well. Set `after_seconds` several times above the longest quiet stretch a step can have, for example a test
run that prints nothing for minutes, and use `timeout_seconds` for the total.

**What happens.** The runner stops the whole process tree and the attempt fails with `Stalled: no activity for N seconds.`, never
`Timed out`. With `retries` left, the engine puts the step's worktree back as it was when the step began and runs the step again;
the next prompt says only `Your previous attempt stalled: no activity for N seconds. Nothing it did was kept.` The step goes
`RUNNING`, `FAILED` (the stall), `PENDING` (`Stalled: no activity for N seconds (retry k of n).`), `RUNNING` again. With none left,
the step fails with the stall as its reason and its `on_failure` applies as for any failure.

- **The two retry budgets are separate.** A stall retry uses none of `on_failure`'s `max_retries`, and an `on_failure` retry
  gives the stall retries back. A step with `retries: 1` and `max_retries: 1` can make four attempts.
- **What is put back** is the whole worktree as the step found it: its files, tracked or not (what earlier steps wrote and nobody
  committed is kept), and `HEAD`, if the attempt committed. Files the attempt created are removed, files it changed or deleted
  come back. Files git ignores (`node_modules`, build caches) and everything under `.indaba/` are **not** touched and not
  restored: a stalled attempt that wrote under `.indaba/` leaves that file there.
- **If the worktree cannot be restored** the step fails with `The worktree could not be restored after a stall.` and nothing is run
  again.
- **A debate step cannot use `stall`** in this version, and neither can a shell step.
- **A stalled attempt may still have cost something.** Its tokens are counted like any attempt's; Indaba does not estimate them.

The trace records it: the step span gets `indaba.stall.after_seconds` and `indaba.stall.retries`, and `indaba.stall.count` once an
attempt has stalled; each stalled attempt's `invoke_agent` span gets `indaba.stall.silent_seconds`; and the step span gets one
`indaba.step.stalled` event per stalled attempt with `indaba.stall.attempt`, `indaba.stall.silent_seconds` and
`indaba.stall.retry` (`restored`, `exhausted` or `restore_failed`). None of them holds a prompt or anything the agent printed.
`indaba plan` shows `stall 300s` and `stall retries 1` beside the step.

### What a run asks of the person: `inputs`

A workflow can ask for a folder, a topic, a choice, a number or a yes/no before it starts, so one file serves many targets and nobody edits YAML to change a folder name. Each input has a name (a letter, then letters, digits, `_` or `-`, at most 64 characters), a `type` and a plain-words `description` (at most 300 characters; it is what a prompt or a form shows):

```yaml
inputs:
  specs:
    type: path
    list: true            # a list of folders
    kind: directory
    max_items: 10
    description: "The specification folders to review, for example specs/billing"
  tone:
    type: choice
    choices: [formal, friendly, short]
    default: formal       # a default makes the input optional
    description: "How the review should sound"
```

| Type | Keys besides `type`, `description`, `default` |
| :--- | :--- |
| `text` | `max_length` (default 2000, at most 10000), `multiline` (default `false`), `list`, `min_items`, `max_items` |
| `path` | `kind` (`file`, `directory` or `any`), `must_exist` (default `true`), `extensions` (with `kind: file`, such as `".md"`), `list`, `min_items`, `max_items` |
| `choice` | `choices` (1 to 50 distinct strings), `list`, `min_items`, `max_items` |
| `number` | `integer`, `min`, `max` |
| `boolean` | nothing more |

An input with no `default` must be given a value; there is no `required` key. A list input (`list: true`, for `text`, `path` and `choice`) takes `min_items` (1, or 0 with a default) up to `max_items` (20 unless you say, at most 100). Any other key, or one that does not belong to the type, is an error that names its path (`$.inputs.specs.max_length`). `secret` is refused: keys stay in the host environment, as for `OPENROUTER_API_KEY`.

Use a value with `${{ inputs.<name> }}` in a step's `goal`, `input_artifacts` and `outputs`, and nowhere else. In `commands` it is an error, because a command is run by the system shell and a value could change what it does. In `input_artifacts` and `outputs` only a `path` input may be used, and a list expands to one entry for each element. In a `goal`, a `choice`, `number` or `boolean` becomes its value; a `text` or `path` becomes the label `[input: name]`, and the step's prompt gets one **Inputs** section that lists those values as data from the person, not as instructions. A reference to an input that is not declared is an error, and a declared input no step uses is a warning. A literal `${{ inputs.x }}` in an older workflow is now a reference.

A path is relative to the working directory, stored with `/`, and refused when it leaves that directory (a `..`, an absolute path outside, a link that points out, a UNC or device path). A text value is refused when it holds a hidden control character, a text-direction control or a broken character. A number is a plain decimal numeral with a dot.

**Giving the values.** `indaba run`, `plan` and `validate` take `--input <name>=<value>` (repeatable; the value is everything after the first `=`, and a list input is given by repeating the option). `indaba run` also takes `--input-file <name>=<path>` for a `text` input, read as UTF-8 from a file inside the project (not longer than the input's `max_length`); giving one name by both options is a usage error. An input you leave out is asked for in plain words when you are at a terminal (its description, what an answer looks like, and for a list "one per line, an empty line to finish"); with nothing to ask at, the run does not start: it exits 2 and prints each missing input with a line to copy (`--input specs=<folder>`). Every input is checked before a task, a worktree, a trace or a ledger entry exists, and one message lists every problem. `validate` and `plan` need no values: a reference shows as `<input: name>`, `plan` prints an **Inputs** block (set, default or missing) and a warning for an input no step uses, and values you do give are checked as `run` would check them. `run --tui` asks first, before the dashboard takes the screen, one question at a time in a form of its own (Enter answers, an empty line ends a list, Esc cancels the run), and hands the child each answer as `--input`; a refused answer is asked again, as at a plain terminal. A run records, on its root span, `indaba.inputs.count`, `indaba.inputs.digest` (SHA-256 of the canonical inputs) and `indaba.inputs.asked`, and an `inputs_resolved` event with the names, the types, the digest, the `choice`, `number`, `boolean` and `path` values and, for a `text` input, only its length: no typed text is written to a trace, an event or a log.

The terminal Home and the web page's Run panel ask for **every** declared input before a start, and an empty answer keeps the default, because a person there has no `--input` to type. The command line checks the answers before it writes anything, hands them to the run as `--input` options, and refuses answers that are longer than 30000 characters together.

*State of this feature:* the declarations, the references, the checks, the command line, the questions, the form of `run --tui` and the forms of Home and the web page are in. The readiness items for inputs and the channel come in the next steps of `specs/workflow-inputs`.

### What a run needs: `requires`

Before a run starts, `indaba plan` and `indaba run` print a readiness report: what the run needs and what this machine and you have. Indaba infers part of it with no field at all: each step's runner is registered and its program is on the `PATH`; the variable an OpenRouter step reads (`OPENROUTER_API_KEY`) is set, by name and never by value; an `input_artifacts` file that no earlier step produces exists inside the project; a step that asks for a git worktree is in a git repository.

What Indaba cannot infer, the author declares:

```yaml
requires:
  - kind: env
    name: GITHUB_TOKEN
    description: Lets the release step open the pull request
    how: Create a token in your GitHub settings and export it
    critical: true
  - kind: account
    name: Google OAuth client
    description: The client the login step uses exists
```

| Field | Meaning |
| :--- | :--- |
| `kind` | `env`, `file`, `tool`, `account`, `decision` or `asset` |
| `name` | The variable, a path relative to the project (no absolute path, no `..`), a program, or the thing needed |
| `description` | Required, at most 300 characters, shown to the person |
| `how` | Optional, at most 500 characters: where to get it |
| `critical` | Optional, default `false`: the run will probably fail without it. It only orders the list and marks the item |

`env`, `file` and `tool` are checked on this machine. `account`, `decision` and `asset` cannot be, so they show as *needs your confirmation* until you pass `--confirm <id>` to `indaba run` (the id is `<kind>:-:<name>`, for example `account:-:Google OAuth client`). A confirmation belongs to that run: the next run asks again, and it is never written to the workflow file.

**The report informs and never blocks.** A missing item does not change the exit code and `indaba run` starts exactly as before. A check that could not be made is shown as "could not be checked", never as ready. The run's trace records the id and state of each item (the span attribute `indaba.readiness.items`), never a value.

### What a short file means: `indaba plan --explain`

A workflow can be six lines long, and everything it does not say is a default that lives in the engine, the runner or `defaults`. `indaba plan --explain` prints, under each step of the plan, the **value in force** of each setting that decides what the step may do and when it stops, and **where each value comes from**:

```text
1. write [writer]
   runner: claude-code  <- role writer, line 4
   isolation: none  <- fallback, engine
   timeout_seconds: 900s  <- fallback, engine
   ! no_permission_level: No level is written, so the built-in default of the claude-code runner applies (edits are accepted without asking), not a level you chose.
   ! no_write_scope: Nothing says which files this step may change: it works in the project folder and has no write scope and no guard on what it changed.
   ! no_check_on_result: No guard checks the result of this step: it counts as done when its runner finishes without an error.
   i failure_stops_run: No on_failure is written, so a failure of this step stops the run.
```

The settings, in this order, each shown only when the kind of step has it: `runner` (the chain, in order), `permissions.level`, `permissions.fs.write`, `permissions.terminal`, `isolation`, `timeout_seconds`, `stall`, `on_failure`, `guards` (the step's own and the scope guard a `permissions` block adds), `context.files`, `context.inline_artifacts` and `context.max_bytes` (only for an agent or debate step that has [context](#context-what-goes-into-the-prompt-as-data) from itself or its role), `mcp_policy`, and for a debate `decision_type`, `arbiter` and `rounds`. A shell step has no permissions or stall, and a debate shows permissions only when it writes a level. What a run decides differently from what the step says is shown as the run decides it:

- A step that depends on a worktree step, directly or not, works in the worktree too: its `isolation` is `git_worktree` from `fallback, engine`.
- At `level: full` the runner is sent no limits: `permissions.fs.write` is `unlimited` and `permissions.terminal` is `allow`, both with the origin of the block that wrote the level. A scope guard the step declares is still checked after it, and is on the `guards` line. The two values say that Indaba sets no limit, not that the runner can act: an API runner such as `openrouter` cannot change files at any level, and some runners refuse `full`. The text of `plan` says so in its permission lines; the JSON does not.
- A debate has one `runner` line for each role that speaks, with that role as its origin; a `runner` written on the step is not used. A debate with no `timeout_seconds` of its own gets the runners' default, whatever limit the run has.
- Declared guards and the guard a write scope adds are two `guards` lines, because they were written in different places.

The only value that can be `unknown` today is the `rounds` of an arbiter that a program embedding Indaba supplies without a bound.

| Origin | Meaning |
| :--- | :--- |
| `file` | The step wrote it, with its line when the file is known |
| `role` | The step's role wrote it (the role's name and line) |
| `workflow_defaults` | The `defaults` block wrote it |
| `fallback` | Nothing in the file wrote it; the word after it says who chose: `engine`, `runner:<name>`, `flag:<option>`, `env:<NAME>`, `config:<key>` |

Permissions are taken whole from the first of the step, its role and `defaults` that has a block, never merged, so a permissions value has the origin of that one block. `plan` has no `--timeout`, so a call's limit is the engine's default (`fallback, engine`).

**Gaps are facts, not findings.** They never change the exit code of `plan`. Each has a stable code: `no_permission_level` (the built-in default applies, described for each runner of the chain), `no_write_scope` (nothing says which files an agent working in the project folder may change), `no_check_on_result` (an agent step or a debate with no guard: it counts as done when its runner finishes without an error, or its debate ends in acceptance, and its declared `outputs` exist; the shell steps that run after it are listed because they *may* check it, and Indaba does not judge whether they do; a shell step does not get it, because a command that exits with an error fails the step), `failure_stops_run` (information: no `on_failure`), `context_injects_only` (information: the step has context and a runner that can read the working tree itself, so context bounds only what Indaba injects) and `full_access`. A step that can be run again says how many times, for each mechanism (`on_failure` and `stall` are separate counters and are not added); for `on_failure: retry_step` the text also says that each retry is isolated and carries only the last failure.

`indaba plan --json` prints the same facts as JSON and **nothing else on stdout**; it implies `--explain`. Problems go to stderr, and for an invalid file stdout stays empty. The document has `schema: "indaba.plan-explain"`, `version: 1`, the workflow's `name` and the `steps`, each with `id`, `kind`, `settings` (`key`, `value`, `origin`) and `gaps` (`code`, `text`, `mitigatedBy`). Keys are in a fixed order and there is no timestamp, no absolute path and no value of the environment, so the same file on the same machine gives the same bytes.

**The contract's stability rule.** A reader ignores keys it does not know and `origin.kind` values it does not know. A new optional key or a new setting is a minor change; renaming or removing a key, or changing what a value means, is a major. `plan` without the two options prints exactly what it printed before. `run` prints no explanation. A setting's `key` can appear more than once in a step (`runner` in a debate, `guards`). The explanation never contains a goal, a command, an input value or a secret; it is computed from the file and this machine, with no model and no network, and it shares the engine's resolution of guards, runner chains and limits. One limit of it: what a runner's default allows is looked up by the runner's name, so for a built-in runner that a plugin or a command override replaces, the sentence still describes the built-in one.

### Steps at the same time: `max_parallel`

The limit of steps that may run at once is decided, strongest first, by `indaba run --parallel <n>`, the variable `INDABA_PARALLEL`, `parallel.max_steps` in `indaba.config`, and then the default, 1. Each is a whole number of at least 1: a bad flag is a usage error, a bad variable is ignored with a warning, a bad value in the file is a configuration error that names the key. A workflow can lower the limit of its own run with `max_parallel` and `max_waits`, never raise it. `indaba.config` also sets `parallel.max_waits` (default 3).

**Above 1, steps that work in a worktree run at the same time, each in a fork of the run's worktree; a step that works in the project directory runs alone.** The limit is resolved and recorded on the run (`indaba.workflow.max_parallel` and `indaba.workflow.max_parallel.source` on the root span, where the source is `flag`, `env`, `config`, `workflow` or `default`). Each agent step first says what it intends to change; steps whose intentions meet wait or negotiate a contract, their changes land one at a time, and a landing that collides is resolved by the agents, which the dashboard and `watch` show as waiting steps. The trace records the waiting as an `indaba.step.wait` span (`indaba.step.id`, `indaba.wait.blocker`, `indaba.wait.count`) and each resolution of a collision as an `indaba.resolution` span. There is no review before a step lands yet (`step-verdicts`). Wherever the limit is set above 1 and at the start of such a run, Indaba states what it costs (`specs/parallel-steps`):

```text
Steps run at the same time. What that costs:
- each agent step makes an extra call first, to say what it intends to change;
- steps whose intentions meet hold a negotiation and may resolve conflicts, which means more calls and more spend;
- each running step works in a worktree of its own on disk;
- a negotiation or a conflict nobody can settle comes to the decider.
```

A shell step declares what it will change with `touches`; an agent step says it in a call of its own before it works.

### MCP servers

```yaml
mcp_servers:
  docs:
    command: "npx"
    args: ["-y", "my-docs-mcp"]
    env:
      DOCS_TOKEN: "set-me"
  tracker:
    url: "https://mcp.example.com/sse"
```

Each server needs exactly one of `command` (a local process; `args` and `env` are optional) or `url` (an
`http` or `https` endpoint; `args` and `env` do not apply). Names match `[A-Za-z0-9_-]+`. Server
definitions can hold secrets and never appear in logs, traces or messages; only names do.

How a server reaches a step depends on the runner:

| Runner | MCP |
| :--- | :--- |
| `claude-code`, `codex`, `acp` | Indaba injects the servers into the agent's configuration (over ACP, an `http` server needs an agent that supports it; otherwise the runner cannot run and the next one is tried) |
| `cursor`, `antigravity`, `opencode` | The agent manages its own servers; Indaba assumes the named ones are configured and says so in `plan` |
| `openrouter` and other API runners, `shell`, others | No MCP support |

If a step wants a server its runner cannot provide, `mcp_policy: required` (the default) refuses the run
before it starts, and `optional` runs the step without it. `indaba plan` prints these findings as
`MCP error:` and `MCP warning:` lines.

## Beyond code: a media pipeline

Nothing in the format is specific to programming. A step can drive any tool through a `shell` command or
an MCP server, so a workflow can prepare and assemble media as easily as it edits code. This example
sketches a pipeline; the tools it calls (`ffmpeg`, a `media-mcp` server) are stand-ins for whatever you
have installed, and Indaba ships no integration with any editing application.

```yaml
version: "1.0"
name: "episode-assembly"

artifacts:
  shotlist: "work/shotlist.md"
  proxy: "work/proxy.mp4"
  report: "work/report.md"

mcp_servers:
  media:
    command: "media-mcp"
    args: ["--project", "episode-12"]

roles:
  editor:
    runner: "claude-code"
    mcp: ["media"]
  critic:
    runner: "openrouter"
    model: "anthropic/claude-3.7-sonnet"

steps:
  - id: "proxies"
    runner: "shell"
    commands:
      - "ffmpeg -y -i raw/interview.mov -vf scale=1280:-2 ${{ artifacts.proxy }}"
    outputs: ["${{ artifacts.proxy }}"]

  - id: "plan_cut"
    depends_on: ["proxies"]
    role: "editor"
    input_artifacts: ["${{ artifacts.proxy }}"]
    goal: "Write a shot list for a three minute cut to ${{ artifacts.shotlist }}."
    outputs: ["${{ artifacts.shotlist }}"]

  - id: "assemble"
    depends_on: ["plan_cut"]
    role: "editor"
    mcp: ["media"]
    input_artifacts: ["${{ artifacts.shotlist }}"]
    goal: "Assemble the timeline described in the shot list using the media tools."
    on_failure:
      action: "retry_step"
      target: "assemble"
      max_retries: 2

  - id: "check"
    depends_on: ["assemble"]
    runner: "shell"
    commands:
      - "ffprobe -v error -show_format work/episode.mp4"
    on_failure:
      action: "retry_step"
      target: "assemble"
      max_retries: 2

  - id: "review"
    depends_on: ["check"]
    role: "critic"
    consensus_with: ["editor"]
    decision_type: "majority"
    input_artifacts: ["${{ artifacts.shotlist }}"]
    goal: "Decide whether the assembled cut matches the shot list."
```

## What a run reports

`indaba run` ends with `completed`, `failed`, `escalated` or `cancelled`; the exit codes are 0, 1, 2 and
130. Every step's state changes are printed, and the run is written as a trace under `.indaba/traces`
(see [runners.md](runners.md)).

When a run starts, its trace records the shape of the workflow: every step, in the order the engine runs them, with the
steps it waits for (`depends_on`) and where a failure leads (`on_failure`). It is the `indaba.workflow.structure`
attribute of the run's root span, one JSON string. A view can draw the whole graph from it before the later steps run,
and it describes the run even if the workflow file changes afterwards. Runs recorded by an earlier version do not have
it.

A run also records a digest of the file and of each step that ran, the commit it started from, and what each step added
to the run's worktree. [`indaba resume`](cli.md#resume) uses them to continue a failed run without running completed
steps again.

## For tools that write workflow files

Three things in `@indaba/engine` let a program work with this format without copying it from this page:

- **The schema.** `indaba schema` prints the JSON Schema (draft 2020-12) of the file, and `workflowJsonSchema()`
  returns it. It states the structure: every field, its type, its allowed values and a one-line description. A field
  the parser takes as empty may be `null`, and unknown keys are allowed, as the parser ignores them. Rules that join
  two fields (a role a step names must exist, no dependency cycle, a runner must be registered) are not in it: those
  are what `indaba validate` checks.
- **Where each problem is.** `WorkflowParser.diagnose(text)` returns what `indaba validate` reports, with the same
  sentences, each with its `path` (`$.steps[0].role`), `severity` (`error`, or `warning` for a file that is valid),
  and a 1-based `line` and `column`. A missing field points at the mapping that lacks it.
- **Editing without losing the author's text.** `WorkflowDocument.parse(text)` holds a file; `set(['steps', 0,
  'role'], 'reviewer')`, `remove(path)`, `addStep(step, { after })`, `removeStep(id)` and `moveStep(id, { after })`
  change it, and `toString()` gives the text back. Everything that was not edited stays byte for byte: comments,
  blank lines, key order, quoting. A step's comment moves with it. `problems()` is `diagnose` of the current text. A
  document with problems can still be edited, since a wizard passes through invalid states; it refuses only what is
  unsafe (a key such as `__proto__`, a value that is not plain JSON) or not YAML, and text over 1 MiB or with more than
  100 aliases. It reads and writes no file: saving, and choosing where, is the program's.
- **A workflow from a few options.** `quickWorkflow(request)` in `@indaba/core` builds the workflow of a quick run (a
  goal, one agent or several that debate, input files, a level, the globs `edit` may change) as plain data, or returns
  every problem with the request as a code (`no_goal`, `bad_agent`, `debate_must_read`, ...). `parseQuickAgent` reads
  `<runner>` or `<runner>:<model>`. `quickWorkflowText(document)` in `@indaba/engine` writes it as a file's text, which
  the parser reads back unchanged. The `indaba quick` command that uses them is not built yet.
- **What can be chosen.** `indaba catalog --json` (and `catalogOf(...)` for a program that has the engine) lists the
  runners, guard types and arbiters of this installation, plugins included, each with a one-line description, and
  the allowed values of `decision_type`, `isolation`, `on_failure.action` and `mcp_policy`. Its `catalog` field is
  the version of its shape. `voters`, `prompts` and `values.promptAdditions` are empty until the features that add them exist. Each runner also
  carries `permissions: { read, edit, full }`, each with a `mode`, a `scope` and a `note` id.

# Code-driven execution and MCP: why letting code do the calling can cost less

An agent can reach the outside world in two ways. It can call tools one at a time through Model Context Protocol (MCP) servers, or it can write a small program that does the calling and hands back only the result. This page explains the second way, which this page calls **code-driven execution**, shows how to arrange it in an Indaba workflow, and explains why it often costs fewer tokens than the first. Like [Spending less: experiments](cost-experiments.md), it describes ideas to try on your own setup. It promises no saving, because whether a saving appears depends on your tools, your data and your models, and only a run of your own can tell you.

## Where an MCP server spends tokens

A model is billed for what it reads and what it writes, and every tool call changes both. An MCP server affects the bill in three places.

1. **The tool definitions.** When a step is given MCP servers, the agent receives the definition of each tool (its name, its description and its parameters) in its context so that it knows what it can call. A server with many tools costs tokens on every call of the step, whether or not the step uses most of those tools.
2. **Every result passes through the model.** A tool call returns its result into the conversation. If the step reads a long document from one tool and then writes it to another, the whole document is read by the model once on the way in, and it is written out again by the model on the way to the second tool.
3. **Every call is a round trip.** The agent calls a tool, waits for the result, reads it, and decides the next call. Each of those turns sends the growing conversation again, so a long chain of small calls is paid for more than once.

None of this is a defect of MCP. It is what makes a general tool interface easy to use, because the model sees what exists and chooses. The price is that the model sits in the middle of every byte that moves.

## What code-driven execution changes

In a code-driven step, the agent (or you) writes a script that calls the service directly, for example through its SDK or its HTTP API, and runs it. The script does the loops, the filtering and the joining. The model reads only what the script prints or writes to a file.

| | Tools through MCP | Code that does the calling |
| :--- | :--- | :--- |
| What the model reads up front | The definition of every tool of the servers the step names | The task, and the files it chooses to open |
| Where a large result goes | Into the model's context | Into a variable or a file the model never reads in full |
| Filtering and joining data | The model does it, token by token | A loop or a query does it, deterministically |
| A repeated task | The model plans every call again | The script is saved and run again |
| What a run leaves behind | A conversation | A script you can read, review, test and version |

Anthropic's engineering team describes a related idea in [Code execution with MCP](https://www.anthropic.com/research/code-execution-with-mcp). That article keeps the MCP servers and presents them to the agent as code APIs, so that the agent writes code that calls their tools; this page goes a step further and also covers scripts that call a service's SDK or HTTP API directly, which the article does not describe. The article lists several benefits: loading only the tool definitions a task needs, keeping intermediate results out of the model's context, filtering large results in code before the model sees them, keeping private data out of the model's context, and saving working code so it need not be written again. For one of its examples it reports a drop from 150,000 tokens to 2,000. That figure is Anthropic's, for its own example, and it is not a measurement of Indaba or of your workflow. The same article is clear that running code written by an agent needs a sandbox, resource limits and monitoring, and that those requirements are a cost of their own to weigh against the saving.

## How to use the approach in Indaba

Indaba already has the parts. A step that runs commands without a model is a [shell step](workflow-format.md#shell-steps), a step passes a file to the next one through [`outputs` and `input_artifacts`](workflow-format.md#artifacts-and-interpolation), and a step that writes code can be held to a set of paths by its [permissions](workflow-format.md#permissions) and a guard. The arrangement below uses those parts in three stages.

### 1. Let a script fetch and reduce the data

Write the script once (or have an agent write it in an earlier step), keep it in the repository, and run it as a shell step. The step calls no model, so it costs no tokens at all, and its output is a small file that the next step reads.

```yaml
version: "1.0"
name: "code-driven-report"

artifacts:
  raw_summary: ".indaba/work/summary.json"
  report: "docs/report.md"

roles:
  analyst:
    runner: "openrouter"
    model: "your-model"

steps:
  - id: "collect"
    runner: "shell"
    commands:
      - "node scripts/collect-tickets.mjs --out ${{ artifacts.raw_summary }}"
    outputs: ["${{ artifacts.raw_summary }}"]
    timeout_seconds: 300

  - id: "write_report"
    depends_on: ["collect"]
    role: "analyst"
    input_artifacts: ["${{ artifacts.raw_summary }}"]
    outputs: ["${{ artifacts.report }}"]
    goal: "Read the summary and write a short report of what changed and what needs attention."
```

In this arrangement, `scripts/collect-tickets.mjs` might call a tracker's HTTP API, page through thousands of records, discard what the report does not need and write a few dozen lines. The agent in `write_report` never sees the thousands of records and never receives a tool definition, because the step names no `mcp` servers. If the same data had come through an MCP tool, each page of records would have been read by the model.

### 2. Keep the model out of the command line

The command lines of a shell step are yours, written in the file, and the documentation of the shell runner is firm that text produced by a model never goes into a command. A script that an agent wrote is a different matter from a command line that an agent wrote, but it deserves the same care, because the script will run with your rights. Two arrangements keep that safe.

- **Write the script in a reviewed step.** Let an agent write `scripts/collect-tickets.mjs` in a step with `isolation: "git_worktree"` and a scope guard, then put a review (a debate with a reviewer, or a human `arbiter`) before the shell step that runs it. Once the script's change has been applied to the project directory, where the shell step runs, it is a file that someone has read, and not code generated and executed in the same breath. Indaba does not apply that change for you before the shell step, so apply and commit it yourself, or run the review and the shell step as separate runs.
- **Run it as a committed file.** The `commands` line names a path, never a string the model composed. Keep write access to the `scripts/` folder limited to steps that your review covers, because any other agent step that may write there could change the file.

### 3. Let the agent run code itself when the work is exploratory

For work where you cannot write the script in advance, you can give an agent step a runner that can execute code (for example `claude-code`) with the permission level the work needs, and leave the `mcp` list empty. The agent then writes and runs its own code, and it keeps large results in files. Two cautions apply. First, a runner that only returns text, such as `openrouter`, cannot do this, because it cannot run anything. Second, an agent that runs code acts with the rights of its runner, so choose the lowest [permission level](workflow-format.md#permissions) that works, and use `isolation: "git_worktree"` with a scope guard when the step changes files.

### Where MCP is still the better tool

Code-driven execution is a good fit when the data is large, the task repeats, or the same sequence of calls will run again. MCP remains the simpler choice in these cases.

- The task is a single call or a few calls with small results, where definitions and round trips cost little.
- The tool is an interface the agent should discover, because you do not know in advance what it will need.
- The service has no SDK or HTTP API you can call from a script, or its authentication is something only the MCP server handles.
- The step runs on a runner that cannot execute code. An API runner such as `openrouter` can neither run a script nor use MCP servers, so its steps are best fed by a shell step, as in the example above. The table in [MCP servers](workflow-format.md#mcp-servers) says which runners can use MCP.

The two approaches combine well. A common arrangement keeps one or two small MCP servers on the steps that need discovery and moves the heavy, repeated data handling into scripts.

## What to keep in mind about safety

An MCP server named by a step acts with its own rights whatever the step's permission level says, and Indaba reports it: `validate` refuses a `read` step that is given MCP servers and notes it for an `edit` step, and `plan` prints its MCP findings. Code run by an agent or by a shell step acts with the rights of the process that runs it, which on a shell step is your own user in the step's working directory. Neither is a sandbox on its own. Before you let a script reach a service, give it the narrowest credentials that work, read the script, and prefer a worktree and a scope guard for any step that writes files. Secrets belong in the process environment and never in the workflow file, a prompt or a script that is committed.

## How to find out whether it saved anything

Use the method of [Spending less: experiments](cost-experiments.md#how-to-run-an-experiment). Keep the task and the starting files the same, change one thing (move one MCP-heavy step to a script plus a short agent step), and run each variant more than once.

- Read what each run used with `indaba run -v` or the Cost screen of `indaba ui`. A cost is shown only when it is known; a step that shows no cost is unknown, not free.
- Read what you got as well. Did the guards pass, how many retries did each step need, and did you have to fix the result by hand?
- Count the work outside the run. A script has to be written, reviewed and kept working when the service changes its API. A saving in tokens that costs you an afternoon of maintenance is not a saving for you.
- Keep the workflow file of each variant, so you can repeat the comparison.

Indaba has no spending ceiling today, so nothing stops a run that spends more than you expected. Compare small runs before you rely on a result.

## Sources

- [Code execution with MCP: building more efficient agents](https://www.anthropic.com/research/code-execution-with-mcp), Anthropic Engineering. The figures quoted above are from this article and are Anthropic's, for its own example.

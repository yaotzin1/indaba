# What Indaba is for

A short statement of what Indaba is, who it is for, what it deliberately is not, and which parts exist today.
It is written to decide what to build next: a feature that does not fit here needs a reason.

## In one paragraph

Indaba runs work that several AI agents and a person do together, in loops, and keeps a record of who decided
what. The engine, not a model, decides what runs next. The agents can examine each other's work, the person can
talk to them and answer their questions at any time, and the person chooses who makes the decisions: themselves,
a group of agents, or one agent they promote, such as an architect or a manager. Nothing is hidden: every step,
cost and decision is in a trace you can read afterwards.

The picture at the top of the [README](../README.md) is this: a council of agents that examine each other's work,
and an engine that conducts it, deciding what runs next. The conductor is the engine, not a model and not a boss
agent; who makes each decision is still the person's choice.

## Who it is for

- **People who repeat work that is worth reviewing**: a change to a codebase, a document that needs drafting and
  checking, a media edit, a report. The work goes round a loop (do it, review it, revise it) until someone
  approves, with a limit on the loop.
- **Developers and people who are not.** A folder does not have to be a git repository, and the interface should
  not assume a terminal. Today you still need Node. You write the workflow file by hand or edit it in the web
  view (`indaba ui`) as a form, a graph or text.
- **Teams that want a review on every change.** An agent can review each commit in a git hook and each pull request
  in CI, as a one-goal `indaba quick` run: see [Cookbook: review every change](cookbook-review.md). That is one use of
  Indaba, not what it is.
- **People who want to stay in charge without sitting watching.** You can take part in every decision, leave the
  agents to decide, or hand decisions to an agent you chose, and change your mind during the run.

## What makes it different

1. **A conversation, not a black box.** You can send a message to the models and they can ask you questions.
2. **You decide who decides.** Indaba never chooses on its own to involve a person or to leave a decision to a
   model. It carries out your choice and records who made each decision. Answers from models are never recorded
   as human rulings.
3. **Deterministic and auditable.** The same workflow runs the same way. Runs leave traces with token and cost
   figures, and a decision ledger can be committed with your project.
4. **Safe by default.** Paths are confined, text from agents and from other people is treated as data and never
   run, secrets stay out of traces, and untrusted content is fenced when it goes into a prompt.
5. **Honest numbers.** Costs and limits are metered where a source reports them; unknown is shown as unknown,
   never as zero.
6. **Open to extension.** Runners, guards, arbiters and listeners are added through plugins; the built-in ones get
   no access a plugin lacks.

## What it is not

- **Not a pool of agents that never talk to each other.** Agents in a run work at the same time on the parts of a
  project that do not depend on each other, each in its own isolated copy, and they share what they learn: they
  debate, post notes and findings to the run's board, and their changes are combined for the steps that review or
  integrate them. Running many unrelated tasks side by side, with nothing passing between them, is not what Indaba
  is for.
- **Not an editor or an IDE**, and not an agent itself: it drives agents and models you already have.
- **Not a hosted service.** It runs on your machine, with your keys and your logins.
- **Not a scheduler or a trigger platform** (run every morning, run when a file arrives). This is not in the current
  plan and will be reconsidered if asked for. Inside a run, a step can be repeated once per item a plan produces
  (one agent per module), specified in `step-fanout`; a run started for each item of a list is not.
- **Not an automatic merger.** Changes leave a run as a patch for a person or a named decider to apply. Inside a run,
  Indaba combines the changes of parallel steps in its own worktree; it never applies them to your checkout.

## Where each part stands

| Part | State |
| :--- | :--- |
| Workflow files: steps in a graph, quality gates, guards, retries, artifacts | Works (alpha) |
| Runners: API (OpenRouter and compatible), ACP agents, agent command lines (Claude Code, Codex, Cursor, Antigravity, OpenCode) with fallback between them | Works (alpha) |
| The OpenClaw runner (`openclaw`) | Built from the documentation of its ACP bridge, not yet run against a live Gateway |
| Debate between roles to consensus, a human arbiter, a committed decision ledger | Works (alpha) |
| Isolation in a git worktree, traces with cost, a live event stream, `watch`, and a terminal dashboard | Works (alpha) |
| Logs of every command, `indaba settings` and `indaba report` | Works (alpha) |
| Permission levels for an agent (`read`, `edit`, `full`) mapped to each runner, lowered for one run with `--permissions` | Works (alpha) |
| Independent steps running at the same time, each in its own worktree, agreeing what they will change before they start and settling collisions between themselves | Works (alpha); not yet reviewed before landing (`step-verdicts`), and not run against a real agent in this repository |
| A role that owns part of the project (a core, a shared model); other agents ask it for changes instead of making them | Specified: `path-ownership` |
| One step template run once per item the plan produces (one agent per module); plugins that add steps to a run | Specified: `step-fanout` |
| Budgets and currencies, resume after a stop | Specified: `step-budgets` |
| Shared run notes (the run board) | Works (alpha) |
| Review loops with a verdict | Specified: `step-verdicts` |
| Folders that are not git repositories | Specified: `workspace-without-git` |
| Workflow inputs, given on the command line, asked for at a terminal or in the `run --tui` form | Works (alpha); not yet asked for on the home screen or in the web view |
| A readiness report before a run, and `indaba plan --explain` | Works (alpha); the report does not yet list missing inputs |
| Talk to the models, choose who decides, shared skills and prompts | Specified: `agent-conversation` |
| Editing a workflow file without losing its text, `indaba schema` and `indaba catalog` | Works (alpha) |
| Ruling channel for other front ends | Specified: `ruling-channel` |
| The workflow registry: `indaba workflows` and the Workflows screen of the web view | Works (alpha) |
| Local web view (`indaba ui`): the runs, one run live as a graph with each step's details, tries, output and cost; Run and Stop; editing a workflow as a form, a graph or text; logging settings | Works (alpha); install `@indaba/server` next to `indaba`, or `pnpm try:ui` in a checkout for a demo ([web-view.md](web-view.md)) |
| The rest of the web view: health, the inspector, running one step, answering an agent, applying or discarding a run's changes | Specified: `web-app`, `single-step-run` |
| Running agents in a container, set up by Indaba itself | Specified: `agent-sandbox` |
| Running agents in a virtual machine | Not part of this repository: a plugin on the `agent-sandbox` contract |
| A hosted service that works on a connected repository | Not planned; what it would need is in [hosted-service.md](hosted-service.md). There is no desktop application |

"Specified" means a written specification exists and nothing is built. The alpha has no stability promise.

## Using this page

When someone proposes a feature, ask: does it serve a repeatable, reviewable loop of agents and people? Does the
person stay in charge of who decides? Does it work without git and without a terminal? If a feature needs the
answer "no" to any of these, say why it is worth it.

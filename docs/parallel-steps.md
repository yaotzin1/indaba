# Parallel steps

By default Indaba runs one step at a time. Above a limit of 1, steps that work in a worktree run **at the same time**, each
in a fork of the run's worktree, so two agents can build two parts of a project without waiting for each other. This page
says when that helps, how to turn it on, what happens, and what it costs. The field reference is
[Steps at the same time](workflow-format.md#steps-at-the-same-time-max_parallel).

## When it helps

Use it when the parts really do not share files: two modules, two services, a feature and its documentation. Do not use it
for steps that edit the same files; they will only spend calls on waiting and on resolving collisions. A step that works in
the project directory (not in a worktree) always runs alone.

## Turn it on

The limit is decided by the first of these that is set:

1. `indaba run --parallel <n>`
2. the variable `INDABA_PARALLEL`
3. `parallel.max_steps` in `indaba.config`
4. the default, `1`

A workflow can **lower** the limit of its own run with `max_parallel` (and `max_waits`), never raise it. Each is a whole
number of at least 1. Steps that should run together work in a worktree (`isolation: "git_worktree"`) and do not depend on each other.

```bash
npx indaba@next run examples/parallel-modules.workflow.ai.yml --parallel 2
```

[`examples/parallel-modules.workflow.ai.yml`](../examples/parallel-modules.workflow.ai.yml) is a planner, two builders in
separate worktrees that may only write in their own directories, and a check that depends on both.

## What happens

1. **An intent.** Each agent step first answers, in one short call to its own runner, what it will change, provide and need.
   A shell step declares what it will change with `touches` instead. The answer is posted to the board.
2. **Wait or admit.** A step whose intent meets a step that is already working waits until that step is completed (at most
   `max_waits` times, default 3, then it is admitted alone).
3. **A contract.** Steps admitted together whose intents meet hold a debate of their own and agree a contract, which is
   posted to the board and carried in each step's work prompt. If they cannot agree and the arbiter does not settle it, the
   decider chosen by a plugin decides (one after another, an order, or stop), or it comes to you.
4. **Work in a fork.** Each step works in its own fork of the run's worktree.
5. **Landing, one at a time.** A finished step's change lands in the run's worktree by a three-way apply, in the order steps
   finish, after its guards pass.
6. **A collision is resolved by agents.** If a change conflicts with one that landed earlier, the step's agent makes the
   combined change, the engine checks that no conflict marker is left and runs the guards, and the agent of the step it met
   examines the result. Accepted, it lands. Otherwise the step fails, with the files named and nothing of it applied. This
   does not count against `max_retries`.

## What it costs

Indaba says it plainly where the limit is above 1 and at the start of such a run:

- each agent step makes an extra call first, to say what it intends to change;
- steps whose intentions meet hold a negotiation and may resolve conflicts, which means more calls and more spend;
- each running step works in a worktree of its own on disk;
- a negotiation or a conflict nobody can settle comes to the decider.

## What you see

- The header of `watch --plain`, the [terminal dashboard](terminal.md) and the web run screen says `N running` when more
  than one step is under way, and a step that waits says `waiting for <step>` (or `waiting for owner:<role>` when waiting on a path owner).
- The dashboard's board pane shows intents, contracts, change requests and request answers; `watch --plain`, the dashboard detail pane and the web run screen show open and settled path-ownership requests on the requesting step and by owner.
- The trace has an `indaba.step.wait` span for each wait (`indaba.step.id`, `indaba.wait.blocker`, `indaba.wait.count`), an `indaba.resolution` span for each resolution of a collision, and an `indaba.ownership.call` span for each owner call (`indaba.ownership.owner`, `indaba.ownership.request`, `indaba.ownership.outcome`). The root span records the limit and where it came from
  (`indaba.workflow.max_parallel.source`: `flag`, `env`, `config`, `workflow` or `default`).

## What is not there yet

- **No review before a step lands.** It waits for `step-verdicts` (AC-21 of `specs/parallel-steps`).
- **The guards do not yet run on the combined result** when another step landed in the meantime (AC-22a, specified
  2026-11-24). Run a check step that depends on all the parallel steps, as the example does.
- **One step template run once per item of a plan** is `for_each` (see [How many instances a `for_each` step may add](#how-many-instances-a-for_each-step-may-add)); the instances run as parallel steps under the rules of this page.

Patterns for arranging agents, with which work today, are in [agent-patterns.md](agent-patterns.md).

## How many instances a `for_each` step may add

A step with `for_each` becomes one step per item of a list the plan wrote (see `docs/workflow-format.md`). The most items one
such step may take is decided by the first of these that is set, and a workflow cannot raise it:

1. `indaba run --max-fan-out <n>`
2. the variable `INDABA_MAX_FAN_OUT`
3. `parallel.max_fan_out` in `indaba.config`
4. the default, `8`

A list longer than the cap fails the step and nothing is added. The instances then run under the limit above like any other
steps. `indaba plan` names every step that will expand.

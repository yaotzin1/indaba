# Documentation

The repository's main README is the tour; these are the parts that need more room. The same pages are the
documentation site, [yaotzin1.github.io/indaba](https://yaotzin1.github.io/indaba/), built by `pnpm site`
(`scripts/build-site.mjs`) and published from `main`; a new page here is added to its navigation there.

## Using Indaba

| Page | Read it when |
| :--- | :--- |
| [positioning.md](positioning.md) | You want to know what Indaba is for, who it is for, what it is not, and which parts exist today |
| [roadmap.md](roadmap.md) | You want the order in which the parts are built, and what "done" means for each phase |
| [hosted-service.md](hosted-service.md) | You want to know what a hosted Indaba would need and which seams the local work keeps for it |
| [using-the-alpha.md](using-the-alpha.md) | You want to try this alpha: which transport (API, ACP or CLI) to choose when, a first run, and what to expect to break |
| [getting-started.md](getting-started.md) | You want a first run in a few minutes: prerequisites, one goal without a file, and a first workflow that needs no key |
| [runners.md](runners.md) | You want to know what an API, CLI or ACP connection can and cannot do, and what each runner needs: environment variables, permission levels, API and ACP agents, logging in, Windows notes |
| [playbook.md](playbook.md) | You want a recipe for one way of working: check, plan, run, watch, read the board, run a debate, find out why a run failed, script it |
| [playbook.md#choose-a-way-of-working](playbook.md#choose-a-way-of-working) | You are choosing a cookbook: the suggested way (you write the specs, agents review them) and what the others show |
| [cost-experiments.md](cost-experiments.md) | You want to try spending differently (a stronger model for planning and review, a smaller or local one elsewhere, shell steps for rules) and compare the runs yourself; ideas to experiment with, no prices and no promised savings |
| [code-driven-execution.md](code-driven-execution.md) | You want to cut the token cost of tool-heavy steps: letting a script fetch and reduce data (a shell step, or code an agent writes) instead of passing every result through MCP tools; why it can cost less, how to set it up in a workflow, the safety care it needs, and when MCP is still the better tool |
| [security-audit.md](security-audit.md) | You want to audit many repositories and an infrastructure for security weaknesses with agents that only read: a method two agents debated, one workflow per repository, a script that starts it for each, what was proven on a real repository and what was not |
| [agent-patterns.md](agent-patterns.md) | You are arranging agents in a workflow: in order, at once then joined, in debate, self-healing retry, with a person deciding; which of these work today and which are only specified, with the workflow field for each |
| [sdd-patterns.md](sdd-patterns.md) | You are weighing spec-driven development frameworks: the four pattern families, what has been measured, a choice matrix by kind of change (bug fix, brownfield feature, cross-component, new app), and how Indaba supports each |
| [cookbook-quick-start.md](cookbook-quick-start.md) | You have an idea for an application and want to see what Indaba does with it: you write a few sentences, agents debate them and build a tested app with its spec, skills and `AGENTS.md` |
| [cookbook-crud.md](cookbook-crud.md) | You want every stage of building an application with agents explained: spec-kit, `AGENTS.md`, a project skill, tests first, a test gate, an acceptance test, mutation testing and review debates |
| [cookbook-stages.md](cookbook-stages.md) | You want to know what files each stage of a run produces, with real excerpts, where your code is while and after it runs, and how to watch the run |
| [cookbook-spec-first.md](cookbook-spec-first.md) | You want to write the specifications yourself (spec-driven development) and have agents review each spec and its code, then keep that process as a `workflow.ai.yml` |
| [cookbook-review.md](cookbook-review.md) | You want agents to review a change: a real team review of a large pull request posted as inline comments, a git hook for each commit, and GitHub Actions for each pull request |
| [review-benchmark.md](review-benchmark.md) | You want measured numbers comparing one reviewer against homogeneous, mixed-vendor, debate, and mechanically sharded multi-agent setups across five real pull requests of this repository |
| [cookbook-spec-first-tutorial.md](cookbook-spec-first-tutorial.md) | You want every document of that cookbook word for word: the constitution, `AGENTS.md` and the specs of a login window, a list window, a contact window and an export, with the commands between them |
| [cookbook-tutorial.md](cookbook-tutorial.md) | You are new and want a guided tutorial for the best result: what to write in your idea, constitution, `AGENTS.md`, specs and skills, how to check them, and how to fix a bad result |
| [ai-playbook.md](ai-playbook.md) | You are an AI agent that uses Indaba: the loop, the exit codes, the files to read, the board line grammar, failures and what to do. The site also serves it as `llms.txt` and `llms-full.txt` |
| [cli.md](cli.md) | You want every command and option of `indaba` in one place, with the exit codes |
| [workflow-format.md](workflow-format.md) | You are writing a workflow file: every field, guards, retries, MCP servers, with examples |
| [work-graph.md](work-graph.md) | You want to see which features changed which files of a repository |
| [web-view.md](web-view.md) | You want to use `indaba ui`: follow runs, start and stop them, list your workflows, edit a workflow as a form, a graph or text, change the logging settings, and how it keeps your work private |
| [workflow-assistant.md](workflow-assistant.md) | You want to change a workflow by describing it: the profile file, what is sent where, proposals, questions, and why high-impact changes are accepted one by one |
| [logging.md](logging.md) | You want to find what went wrong, change where logs go (`indaba.config`, `indaba settings`, Graylog, a collector), or report an issue with `indaba report` |
| [extending.md](extending.md) | You want to add a runner, a guard type, an event listener or a log sink with a plugin |
| [vision.md](vision.md) | You want the founding requirement: mission, modules, the runtime workflow contract, as built in TypeScript |

## Two kinds of `workflow.ai.yml`

| File | Is | Read by |
| :--- | :--- | :--- |
| `workflow.ai.yml` at the repository root | the *development* workflow: the tracks, stages, gates and rules for people and agents changing Indaba | Node scripts (`scripts/check-workflow.mjs` and friends), through `scripts/lib/workflow-yaml.mjs` |
| a workflow file a user writes ([workflow-format.md](workflow-format.md)) | what *Indaba executes*: roles, steps, guards, retries | the parser in `@indaba/engine` |

They share a file name and a family resemblance, and have different schemas. The development one is explained in
[development-workflow.md](development-workflow.md). Running the
development workflow with Indaba itself is a possible future, not a current feature.

## For people changing Indaba

| Page | Read it when |
| :--- | :--- |
| [../CONTRIBUTING.md](../CONTRIBUTING.md) | You are setting up, or about to make your first change |
| [development-workflow.md](development-workflow.md) | You want to understand the root `workflow.ai.yml`: its sections, what is enforced and what is guidance, the tracks, the gates, and how to change it |
| [../AGENTS.md](../AGENTS.md) | You are an AI agent working in this repository |
| [web-view-development.md](web-view-development.md) | You are changing the web view: its packages, the rules it keeps, theming, `apsw-gridwright` and React Flow, adding something it shows, tests |
| [../specs/DEPENDENCY_MAP.md](../specs/DEPENDENCY_MAP.md) | You want to know which package depends on which |
| [../specs/](../specs/) | You want to know why a feature is shaped as it is, and what it promises |
| [../specs/typescript-port/](../specs/typescript-port/) | You want the contract of the packages as they are now |

Documentation moves with the change: a page here is updated in the same change as any workflow field,
guard, runner option, CLI option or default it describes.

# Roadmap

The order in which to build the parts of Indaba, written on 2026-10-11 and updated after 0.9.0-alpha.0 (2026-12-24).
It is a plan, not a promise: the order is the part that matters, and a phase may change after we use what the one
before it built. What Indaba is for, and which parts exist today, is in [positioning.md](positioning.md).

## How the order was chosen

1. **A terminal dashboard people can use comes first.** The web view came after it, and shows what the dashboard shows.
2. **Each phase gives the next one something to show.** The dashboard cannot show a debate before the debate is
   recorded, and cannot be a conversation before there is something to answer.
3. **Nothing is built before it has been used.** Each phase ends with a real task run through Indaba with the
   dashboard open, and a short list of what was wrong. That list decides the next fix.
4. **Every feature still follows the repository's own process**: a specification in `specs/`, then the plan,
   tasks, tests first, `pnpm qa`, and a pull request.

## The phases

| Phase | Goal | Built from | Done when |
| :--- | :--- | :--- | :--- |
| 0 | A dashboard you can use today | `specs/tui` (already built), small fixes | A real run, started with `indaba run --tui` on Windows Terminal, can be followed to its end. The header shows tokens and cost (a figure that is unknown is shown as unknown, never as zero). A failed or escalated step says why. With several runs, you can choose one. Every item on the friction list is fixed or written down. **Done** (0.1.0-alpha.3) |
| 1 | See the debate | `specs/run-blackboard` | A debate run writes `<traceId>.board.jsonl`; the dashboard has a board pane with filters and a detail view; `watch --plain` prints a board section; a retried step never sees its failed attempt's posts. **Done** (0.1.0-alpha.5) |
| 2 | Talk and answer | smallest slice of `specs/agent-conversation` and `specs/ruling-channel` | A `BOARD question:` line from a step shows up in the dashboard; you answer, or a decider you named answers, and the step continues; the answer records who gave it; with nothing configured the question goes to the person (a test pins it) |
| 3 | Safe to leave running | `specs/step-budgets`, `specs/step-verdicts` | A cap stops a step and asks whether to resume; costs show in their own currency and a chosen one; a review loop stops after its limit and ends `escalated` |
| 4 | Not only code | `specs/workspace-without-git`, `specs/workflow-inputs` | A workflow runs on a folder that is not a git repository with `isolation: copy`; the result is applied only after you see the change list; `--input` and the prompt for missing inputs work |
| 5 | Safe on the machine | `specs/agent-sandbox` | `sandbox: container` runs a step in a container that Indaba set up itself (image, agent, cleanup); a step never falls back to the host; `indaba sandbox doctor` says what to do when it cannot; tried on the maintainer's Windows machine |
| 6 | The web view | `specs/web-app`, `specs/workflow-registry`, `specs/web-app-actions`, `specs/web-app-editing-core`, `specs/web-app-editing-forms`, `specs/web-app-editing-graph`, `specs/web-app-registry`, `specs/workflow-editor`; later `specs/single-step-run` | `indaba ui` serves a page on the local machine, with a token. **Built** (0.1.0-alpha.3), installable from npm since 0.1.0-alpha.4: Runs, Run (live graph, step panel, cost, a debate's discussion), Run and Stop, Workflows (the registry), editing as Form, Graph and Source, and Settings. **Not built**: health, run one step, answers, resume, apply or discard a change list |

Phase 1 is built (`specs/run-blackboard`, 0.1.0-alpha.5). Of phase 4, workflow inputs are partly built (0.3.0-alpha.0: the command
line, the terminal questions and the `run --tui` form); `workspace-without-git` is not. Phases 2, 3 and 5 are
specified and not built.

## What shipped, release by release

All previews are on npm under the `next` tag. The CHANGELOG has the detail and the semver class of every change; [What's new](whats-new.md) tells the same story release by release, and [Upgrading and security](upgrading.md) says what to change.

| Release | Date | What it delivered |
| :--- | :--- | :--- |
| `0.1.0-alpha.0` to `0.1.0-alpha.4` | October 2026 (`alpha.4`: 2026-10-28) | The engine, mesh, runners, git worktrees and traces; the terminal dashboard; logging; permission levels; the debate arbiter and decision ledger; the OpenCode runner; the web view with Runs, Run, Workflows, Settings, Run and Stop, and the editor as a form, a graph and text; the workflow registry; a README for every package |
| `0.1.0-alpha.5` | 2026-10-31 | The run board: notes between steps, a board pane, `watch --plain`, the playbooks for people and agents, `llms.txt` |
| `0.2.0-alpha.0` | 2026-11-18 | Parallel steps (forks, intents, contracts, landing one at a time, conflicts resolved by agents); host processes contained; bare `indaba` opens Home, with run control, a pane for each running step and the reasoning view; `timeout_seconds` and `stall` on a step; tokens and cost from the `claude-code` runner; the dashboard installed with `indaba` |
| `0.3.0-alpha.0` | 2026-11-28 | Workflow inputs (`--input`, `--input-file`, terminal questions, the `run --tui` form); the readiness report; `indaba plan --explain` and `--json`; the OpenClaw runner; two security fixes: a prompt no longer reaches the shell runner, and a `.cmd` or `.bat` file is never started on Windows |
| `0.4.0-alpha.0` | 2026-11-30 | Programs are looked up outside the project (a file in the project could run in place of git or an agent); a narrower `PATH` for agents; the pseudo-terminal keeps a command as written; `@indaba/server` carries the licence |
| `0.5.0-alpha.0` | 2026-12-09 | `indaba quick`, one goal run by one agent or a debate without a workflow file; a debate's output shown one call at a time; a notice when an agent tool ran another model than asked; a role's `model` passed to ACP agents; a debate step's permission level held by every participant; a `read` step judged by what changed during it; a prompt sent on standard input to Claude Code; a script and a workflow that prepare a release. Five breaking entries |
| `0.6.0-alpha.0` | 2026-12-14 | `indaba quick` with one agent prints its reply (the one breaking entry); streamed output is redacted before it is printed; `w` on Home manages the workflow list; the `antigravity` runner takes its prompt on standard input; a Markdown reader in `@indaba/core` that nothing draws yet; a page of every command and a cookbook for reviewing every change |
| `0.7.0-alpha.0` | 2026-12-17 | A credential split across streamed chunks is redacted; the dashboard and the web view draw the Markdown of an agent's reply; build tools with advisories upgraded |
| `0.8.0-alpha.0` | 2026-12-18 | The work graph: `indaba graph` and the Graph screen show which features changed which files, grouped as you choose and sorted by hand where needed; two fixes to isolated steps and their temporary folders |
| `0.9.0-alpha.0` | 2026-12-24 | Redesigned Runs, run, Workflows and Graph screens; a workflow started from a goal with the assistant beside it; step fan-out, path ownership, per-step context selection and the `frozen` guard; a debate stops when a participant cannot run. Breaking entries: the debate change and the assistant offering the models it finds |

**Built outside the phases** (0.1.0-alpha.3): logging, `indaba report` and `settings` (`specs/logging`); permission
levels for agents (`specs/agent-permissions`); a debate arbiter and the decision ledger (`specs/debate-arbiter`); the
OpenCode runner (`specs/opencode`). Built later, also outside the phases: parallel steps, the terminal application
(`specs/tui-epic`: Home, run control, a pane for each running step), step stalls, host process containment, program
lookup, run readiness, `plan --explain`, `indaba quick`, the model notice, the OpenClaw runner, the `frozen` guard (`specs/frozen-guard`), path ownership (`specs/path-ownership`), and step fan-out (`specs/step-fanout`); the release table above
says when each shipped.

**Specified, not built**: `spec-ratchet-epic` (`context-selection`; `frozen-guard`, `path-ownership` and `step-fanout` are built), `review-gate`, `question-contract`, `debate-findings`,
`workflow-supervisor` (an advisory
model for a workflow), `run-handover`, `landing-recheck`, `landing-bisection`, `resource-scopes`, `arbiter-send-back`, `limit-handoff`, `diff-comments`,
`tracker-triggers`, `run-preview`, `run-integration`, `agent-cli-runners`, `runner-env-passthrough`,
the spec digests (`H-5`) of `harness-epic`, `telemetry-epic` (`telemetry-model`, `telemetry-tui`, `telemetry-web`, `telemetry-history`; stages 1 to 5 done, first
slice `telemetry-model`), `tui-questions`, `tui-editing`, and slices 3 and 4 of `message-rendering` (slice 1, a debate's replies as
blocks under a header, shipped in `0.5.0-alpha.0`; Markdown drawn in the dashboard and the web view shipped in `0.7.0-alpha.0`; next are the whole board
and Mermaid diagrams in the web view). The order in which
they depend on each other is in [specs/DEPENDENCY_MAP.md](../specs/DEPENDENCY_MAP.md).

Later and only if asked for: the debate prompt library, the asset helper for downloading skills and prompts, and downloading agents (`specs/acp-agent-install`).

## Implementation plan: phases 5 and 6

Each line is one pull request (feature track: spec accepted, plan, tasks, tests first, `pnpm qa`, review). The order
inside a phase is the order of dependencies; a line does not start before the one above it is merged. Sizes are guesses
and are replaced by what the first pull request actually took.

**Phase 5, safe on the machine** (`specs/agent-sandbox`)

Phase 5 is not started.

1. Core contracts: `SandboxSpec`, `SandboxBackend`, `PreparedLaunch`, `SandboxPolicy`, `registerSandbox`, the optional
   `Runner.execution` and `RunRequest.sandbox`. Pure, with tests and the layers test. No behaviour yet.
2. Workflow field and policy: parse and validate `sandbox`, resolve per step, fail closed when no backend is registered.
   Fake backend in tests proves a sandboxed step never reaches the host spawner.
3. Runners call `prepare`: the process runners wrap their launch; `ShellRunner` and the ACP runner first. A runner without
   `supportsSandbox` is refused.
4. Container backend: Docker and Podman through argument vectors, naming, labels, limits, kill by name, cleanup and sweep.
   Tested against a fake engine; one test that needs a real engine is skipped when none exists and says so.
5. Image builder and agent install: the generated definition, digest pinning, the cache, agent installation under the
   `acp-agent-install` consent rules.
6. `indaba sandbox doctor | setup | clean`, then network `agent_api` with the egress proxy (its own pull request).
7. Exit test on the maintainer's Windows machine: a real step in a container, a cancel, a crash and a sweep. Write down
   the measured start-up and image cost; documentation quotes only that.

**Phase 6, the web view** (`specs/workflow-registry`, `specs/single-step-run`, `specs/web-app`, `specs/workflow-editor`)

1. `WorkflowRegistry` contract and `FileWorkflowRegistry` with `indaba workflows list | scan | add | annotate | remove |
   copy`. Usable from the terminal before any page exists. **Built** (`specs/workflow-registry`): slice 1 for the terminal, slice 2 for `indaba ui`.
2. Single-step run: `StepState.Skipped`, `RunOptions.only`, the input resolution and `--plan`, then the CLI options.
   *Not started* (`specs/single-step-run` is a draft).
3. `@indaba/server`: token, header checks, `GET` endpoints for workflows, runs, board and health, the event stream over the
   trace files. No page yet; tested over HTTP. **Built** (0.1.0-alpha.3), installable from npm since 0.1.0-alpha.4.
4. `@indaba/web` read-only: three sketches reviewed first, then the workflows table (`apsw-gridwright`), the graph
   and inspector, and the live run view. `indaba ui`. **Built** (0.1.0-alpha.3): the Runs and Run screens, the server,
   the run structure in the trace, `indaba ui`, the page packaged inside `@indaba/server`, and the Workflows table
   (`specs/web-app-registry`). Health is not built (it needs `specs/agent-sandbox`).
5. Actions: **built**: run and stop (`specs/web-app-actions`). Not built: resume, run one step, answers and messages,
   apply or discard a change list.
6. Editing: **built**: the workflow as text, as a form and as a graph (`specs/web-app-editing-core`, `-forms`, `-graph`,
   on `specs/workflow-editor`), and copy to another folder from the Workflows screen.

Not scheduled until asked for: sign-in and a hosted service ([hosted-service.md](hosted-service.md)). A VM sandbox
backend is not part of this repository: it is a plugin on the contract of Phase 5.

## Phase 0: done

The runs and the friction list below closed it; the fixes shipped in 0.1.0-alpha.3.

## Friction list from the first runs (2026-10-12)

Three real runs with `indaba run <file> --tui` on Windows Terminal: the demo workflow, a four-step build check of a
sibling project, and a two-step run with one real model call (the `claude-code` runner) and one step that fails on
purpose. The exit points of Phase 0 passed except "choose among several runs", which was not tried. This list is the
checklist for the next phase; a fix is its own small pull request.

| # | What was seen | Kind | Status |
| :--- | :--- | :--- | :--- |
| 1 | **A secret in a command or its error output reaches the trace.** With `OPENROUTER_API_KEY` set, a failing shell step whose command line or stderr contains that value is redacted on screen but stored in plain text in `<traceId>.jsonl` and `<traceId>.events.jsonl` (the span's `status_message`, the `indaba.label` attribute, the state-change reason) and printed unredacted in the plain `run` output's status line. The rule is that secrets are in no trace, event or exception. Reproduced with a built CLI; the existing secrets test does not put the value in the command or its output | **Fix first** (security) | Done (#35) |
| 2 | A run with no model call shows `cost none`; it should say "no model calls", and "unknown" only when a call was made and could not be priced | Fix | Done (0.1.0-alpha.3) |
| 3 | `runners: shell ok 0s -> shell ok 2s` on a step with two commands reads like a fallback chain; it lists the commands | Fix | Done (0.1.0-alpha.3) |
| 4 | Long agent output lines are cut with `…` in the output pane instead of wrapped or openable | Fix | Done (0.1.0-alpha.3) |
| 5 | The runner line (`claude-code ok 27s`) says nothing about tokens or cost; when unknown it should say so | Fix | Done (0.1.0-alpha.3) |
| 6 | An agent's own retries are not visible in the dashboard | Feature | Done (0.1.0-alpha.3, `specs/attempt-history`): the engine's retries, one line per attempt. An agent CLI's own internal retries are not recorded and stay open |
| 7 | A failure reason repeats the stderr text as `reason:` and again under `output` | Fix (small) | Done (0.1.0-alpha.3) |
| 8 | A step with no output shows an empty pane with no "no output" or exit code | Fix (small) | Done (0.1.0-alpha.3) |
| 9 | `indaba` is not a command in a clone; the documentation should say `pnpm build` then `pnpm indaba ...` | Docs | Done |
| 10 | `install-hooks` leaves the two hook files staged with an executable-bit change on Windows | Fix (small) | Done |
| 11 | Not tried: choosing one run among several (`indaba watch`) | Check | Checked: `latest`, a whole id and a prefix that fits one run work, a prefix that fits several lists them, and a name that is not hexadecimal is refused |
| 12 | `indaba watch` lists runs by id, status and time only, so with several runs there is no telling which is which without opening each. The workflow name belongs in the list. It is an additive field on `RunSummary`, so a minor change and a specification first | Feature | Done (0.1.0-alpha.3) |

## How we work

- One real task per phase, run through Indaba, with notes. The review-specs helper is the first such task: it
  reviews our own specifications, and its first results (six findings each on `run-blackboard` and
  `workspace-without-git`) were never recorded as applied or dropped (not verified either way; the maintainer should check).
- Keep the change small, the gates green, and the specification honest about what is built.
- Prefer showing to two or three real people over adding another specification.

## The web view: what it must be

- **The same data as the dashboard.** The page reads the files a run writes. It is a second view, not a second
  engine, and nothing in the file formats is dashboard-shaped.
- **The screens.** Runs: your runs and their cost. Run: the live steps, the cost and a debate's discussion; the board,
  the conversation and a "needs you" list come with `specs/agent-conversation` (`specs/run-blackboard` is built, in the dashboard only; the web view has no board yet). Workflows:
  the registry. Workflow: the editor as a form, a graph or text. Settings: logging.
- **Plain words first.** The default view says what is happening, what needs you, what it costs and the result. The
  technical view (steps, spans, kinds of board entry) is one click away.
- **For everyone.** Complete with the keyboard, not dependent on colour, usable on a phone for the questions that need
  an answer, and text from agents is shown as text and never as markup.
- **Local, with a hosted version as a separate idea.** There is no desktop application; a hosted service is described in
  [hosted-service.md](hosted-service.md) and is not planned. It listens on the local machine only, requires a token, checks the `Host` header, and never
  sends a secret to the page.
- **Designs before code.** Sketches of the screens are reviewed before the page is built.

## Decisions waiting for the maintainer

These are open in the specifications and block the phases named.

| Decision | Blocks |
| :--- | :--- |
| Metering as a required obligation of every runner and plugin: the strict form (a major under the repository's rule) or a grace period (a minor) | Phase 3 |
| Keep `max_cost_usd` as well as `max_cost` plus `currency`, or only the second | Phase 3 |
| Whether the new `Isolation` value `copy` ships as a major in practice | Phase 4 |
| Whether `StepState.SKIPPED` ships as a major in practice (single-step runs) | Phase 6 |
| Whether to host at all, or to offer a self-hosted package | the hosted-service note |
| Whether Phase 2's first decider scope is only "questions" | Phase 2 |

Decided 2026-10-25: Docker and Podman are the sandbox engines of this repository.

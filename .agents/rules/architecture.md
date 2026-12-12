---
trigger: model_decision
description: "Package layers, the pure core, where behaviour belongs, engine invariants. Read before moving code across packages."
---

# Architecture Rules

## 1. The boundary

The **pure domain** is `packages/core/src`. That is what lets `@indaba/core` run in a browser as well
as in Node, and what lets a desktop app, a web app and a CLI share one engine vocabulary. No
exception is granted: the change belongs in infrastructure, behind an interface the domain owns.

<!-- rule:core-pure -->
- `core-pure` (both): Nothing in packages/core/src imports a node: module, a third-party package or another Indaba package; the architecture and layers tests fail the build. Enforcer: `packages/core/test/architecture.test.ts`, review.
<!-- /rule:core-pure -->

## 2. Layers, one direction

```
packages/core/src
  errors/          IndabaError, subclasses
  workflow/        the model types, DagBuilder (topological order, cycle detection, ties by
                   declaration order), StepState and the legal transitions
  mesh/            AgentMessage, Blackboard, ConsensusArbiter, PingPongDetector, RunnerParticipant
  runner/          the Runner contract, RunRequest, RunResult
  extension/       Guard, GuardResult, Plugin, PluginHost, the MCP capability contracts
  observability/   Tracer, Span, TokenUsage, PricingTable, SpanStarted and SpanEnded
  support/         Clock, IdGenerator, EventDispatcher, SimpleEventDispatcher
                   ----- everything above is pure domain -----
packages/engine/src
  parser/          parseWorkflow (yaml in, model out), the validator, the interpolator, ErrorBag
  guard/           GuardRegistry, GitDiffEmptyGuard
  engine/          WorkflowEngine, StepExecutor, PromptBuilder, McpPlanner
  workspace/       Git, GitWorktreeManager, PatchService
  observability/   JsonlSpanExporter, SystemClock, RandomIdGenerator
packages/runners/src   ShellRunner, OpenRouterRunner, SseParser, the agent CLI runners, RunnerRegistry
packages/cli/src       indaba: run, plan, validate, plugin loading, the composition root
```

Imports point one way, toward core: `cli` imports `runners`, `engine` and `core`; `runners` and
`engine` import `core` and never each other; `core` imports nothing. `packages/engine/test/layers.test.ts`
and `packages/runners/test/layers.test.ts` hold engine and runners to it. Only the CLI (the
composition root) names a concrete runner.

## 3. Where a behaviour belongs

1. A rule about what is legal (a transition, a quorum, a cycle) is domain.
2. Anything that touches the outside world (a process, a socket, git, a file, the clock, the
   environment) is infrastructure, reached through an interface the domain or the engine owns.
3. Presentation (tables, colours, argument parsing, exit codes) is `packages/cli`.
4. A contract a third party implements (`Runner`, `Guard`, `Plugin`) is defined in core.

## 4. Engine invariants

- **A step has one state at a time**, and only the transitions in `workflow/state.ts` are legal. An
  illegal transition throws `InvalidTransitionError`; it is never coerced.
- **The DAG is validated before anything runs.** Unknown `depends_on`, a cycle, a missing role or
  runner are `WorkflowValidationError`s at parse time, not failures at step nine.
- **A guard decides, it does not act.** It returns a `GuardResult`; the engine changes state.
- **Cancellation is cooperative.** A runner honours the `AbortSignal` and the deadline and stops its child.
- **The engine owns teardown.** Whatever a run created (worktrees, processes) is removed in a
  `finally`, on completion, failure and cancellation alike.

## 5. The clock, randomness and the environment are injected

<!-- rule:engine-deterministic -->
- `engine-deterministic` (both): Decision logic gets the clock, ids and configuration injected and reads no Date.now(), Math.random() or process.env; DAG ties break by declaration order. Enforcer: `scripts/security-audit.mjs`, review.
<!-- /rule:engine-deterministic -->

The engine's edge files that own those things (`git.ts`, `system.ts`, `jsonl-span-exporter.ts`) are
the only exceptions and are named in the audit.

## 6. Failure is a value where the caller must decide, an exception where it cannot

A runner that ran and failed returns a `RunResult` with a non-zero exit code: data the engine's
`on_failure` consumes. A runner that could not run (binary missing, connection refused) throws
`RunnerError`. Exceptions are not expected control flow, and a result is not for a programming
error.

## 7. Dependencies

<!-- rule:runtime-dependencies -->
- `runtime-dependencies` (enforced): A runtime dependency is a recorded decision: project lists match every package.json, pnpm audit is clean, a new one needs a decision in its spec. Enforcer: `scripts/check-workflow.mjs`.
<!-- /rule:runtime-dependencies -->

The runtime lists are `yaml` and, optionally, `node-pty`; `@indaba/core` has none. The supply-chain
checks are in `.agents/skills/security_guard/SKILL.md`.

# AGENTS.md: Indaba

The operating rules for every agent working in this repository. `workflow.ai.yml` outranks this
file; the cycle section below is generated from it.

## 1. What this project is

Indaba is a deterministic orchestration, debate and observability engine for multi-agent AI
workflows, in TypeScript for Node 22+, MIT licensed. The founding requirement is `docs/vision.md`.
It provides: a workflow DAG with quality gates, a mesh where agents cross-examine each other to consensus, unified runners
(agent CLIs, OpenRouter SSE, shell), git-worktree isolation, and OpenTelemetry GenAI traces with
token and cost accounting. It is distributed as the npm packages `indaba` (the CLI), `@indaba/core`,
`@indaba/engine`, `@indaba/runners`, `@indaba/tui` (installed with the CLI) and the optional `@indaba/server`.

**Two different `workflow.ai.yml`s.** The one at the root of this repository is the *development*
workflow: how agents and people change Indaba. It is not the file format Indaba executes (that
contract is in `docs/workflow-format.md`). They share a name and nothing else. Running this
repository's own stages with Indaba is a future goal and a non-goal today.

## 2. Repository map

| Path | Holds |
| :--- | :--- |
| `packages/core/` | `@indaba/core`: the pure domain, no dependencies, no `node:` import. Workflow model, DAG, step state, mesh, `Runner` and `Guard` contracts, `Plugin` and `PluginHost`, tracer and value types |
| `packages/engine/` | `@indaba/engine`: parser and validator, guards, `WorkflowEngine`, git worktrees, JSONL span exporter, the workflow registry's file store |
| `packages/runners/` | `@indaba/runners`: `ShellRunner`, `OpenRouterRunner`, the agent CLI runners, `RunnerRegistry`, `SseParser` |
| `packages/tui/` | `@indaba/tui`: the Ink dashboard of a run, installed with the CLI (the only package that imports `ink` and `react`) |
| `packages/server/` | `@indaba/server`: the optional local server of `indaba ui`: a token-protected HTTP and SSE view of the runs; runs start and stop via the CLI (no UI package). Its tarball carries the built page in `page/` |
| `packages/web/` | `@indaba/web`: the page of `indaba ui`, React in `.ts` files built by Vite into static files the server serves. Private and never published; its libraries are bundled at build time and ship inside `@indaba/server` |
| `packages/cli/` | `indaba`: the commands, plugin loading, the composition root; `bin: indaba` |
| `packages/*/test/` | Vitest tests; `core/test/architecture.test.ts` and `*/test/layers.test.ts` guard the boundaries |
| `scripts/` | Node gates: validation, doc sync, workflow and security checks, hooks, the packed-install smoke test |
| `specs/` | one directory per feature (spec, API surface, review, extras); a few specs are private: see `specs/PRIVATE.md` |
| `docs/` | `vision.md`, and the user documentation (index: `docs/README.md`) |
| `.agents/` | canonical skills and rules |
| `.indaba/` | Indaba's own runtime state (worktrees, traces, artifacts), gitignored |

## 3. Commands

Node 22 and pnpm 9 on any OS (Windows included); nothing else is needed on the host:

```bash
pnpm install
pnpm qa                                  # biome, tsc strict, vitest with the 85% coverage floor
pnpm e2e                                 # build, then run the built CLI end to end
pnpm mutation                            # StrykerJS, tens of minutes; weekly in CI
pnpm test                                # one gate; also lint, typecheck, lint:fix, build
pnpm vitest run packages/core -t "name"  # a single test
pnpm smoke                               # the packed install (after pnpm build)

node scripts/install-hooks.mjs           # once per clone
node scripts/check-workflow.mjs          # the node gates
```

`pnpm qa` plus the node gates is the definition of done. Report their actual output.

## 4. Branches and commits

Every architectural rule, with its id and what enforces it, is indexed in section 6 and written in full in
`workflow.ai.yml`. These two do not belong to an architectural rule: they come from `enforcement` and `ci` there.

**Every feature has `specs/<name>/`**, and every commit declares `Track: feature|fix|chore|release`,
checked by `scripts/check-track.mjs`. A commit touching the workflow, its checks, the hooks, CI or
the compiler and linter configuration also carries `Workflow-Change: <why>`.

**GitHub flow, `main` is protected.** Never commit or push to `main`. Branch (`feat/`, `fix/`, `chore/`,
`docs/`, `release/`), open a pull request, and squash-merge when every check in `ci.required_checks`
is green. No direct pushes for anyone, administrators included; see `.agents/skills/branching`.

## 5. Agent skills

Canonical text lives in `.agents/skills/<name>/SKILL.md`. Claude Code reads the generated pointers
in `.claude/skills/`, where underscores become hyphens (`api_surface` is `/api-surface`). After
editing anything under `.agents/skills/`, run `node scripts/sync-claude-skills.mjs`.

## 6. Operating cycle

<!-- BEGIN GENERATED: ai-workflow-cycle (scripts/sync-agent-docs.mjs) -->

> Generated from `workflow.ai.yml`. Do not edit by hand: run `node scripts/sync-agent-docs.mjs`.
> Each track's deliverables, the stage table and the skill table are in `.agents/rules/workflow_cycle.md`; the text of every rule is in `workflow.ai.yml`.

### Precedence

**This file is the supreme instruction source for every agent working in this repository. Where any other document disagrees with it, this file wins, and the other document is a defect to be fixed rather than a rule to be followed.**

1. workflow.ai.yml (this file) - supreme. Tracks, stages, the skill registry, quality gates and architectural rules are defined here and nowhere else.
2. .agents/rules/** and .agents/skills/** - binding detail, procedures included (spec_driven_development, verification, branching, release, create_runner, create_guard). They elaborate this file and may not contradict it.
3. AGENTS.md - loaded automatically by AGENTS.md-aware agents. Its cycle section is generated from this file; never hand-edit the generated block.
4. GEMINI.md - generated, and it carries no rule of its own. Google documents no order between it and AGENTS.md, so neither may hold a rule the other lacks; it imports AGENTS.md and the order is then harmless.
5. CLAUDE.md - Claude Code entry point. Imports AGENTS.md and may add tool-specific notes, never overrides.
6. specs/<feature-name>/** - binding for one feature only, subordinate to everything above.
7. docs/vision.md - the founding requirement, retargeted to TypeScript (the PHP original is in git history). Everything above outranks it where they differ.

On conflict: Stop. Correct the subordinate document, re-run the sync scripts, then continue. Never settle a conflict by following the subordinate text.

### Enforced or guidance

Every statement in this cycle is **enforced** (a hook, a CI job, a lint rule, a test or
`scripts/check-workflow.mjs` fails when it is broken) or **guidance** (nothing fails when you do not).
The gates, the required checks, the spec directory rule and every rule with a named enforcer are
enforced. The tracks, the stages and every rule marked "review" are guidance, and exactly as strong
as your honesty about following them.

### Tracks: pick one before starting

When the work turns out bigger than its track, move up to the larger track and do the stages it
adds. Never move down to skip them. The stages, and which skill leads each, are in `.agents/rules/workflow_cycle.md`.

| Track | When | Stages |
| :--- | :--- | :--- |
| `feature` | Anything a consumer would notice: a new or changed public class, method, interface, CLI command or option, workflow field, guard type, runner, default, emitted event or trace attribute, or a change to how a run behaves. | 1. Specify<br>2. Clarify<br>3. Plan<br>4. Tasks<br>5. Analyze<br>6. Implement<br>7. Verify<br>8. Review and ship |
| `fix` | Restores behaviour that is already documented or specified. No new surface. A fix that has to change a public signature or a default is a feature. | 6. Implement<br>7. Verify<br>8. Review and ship |
| `chore` | Documentation, agent instructions, tests, CI, tooling or dev dependencies, with nothing a consumer installs changing. | 7. Verify<br>8. Review and ship |
| `release` | Cutting a version: moving Unreleased under a number and tagging. | 7. Verify<br>8. Review and ship |

### Blocking gates before a commit

A real git hook: run `node scripts/install-hooks.mjs` once per clone. The pure-Node gates and the toolchain gate (`pnpm qa`)
all run on the host, on any OS; a missing `node_modules` fails the hook instead of skipping the gate, and CI enforces all of them.

- **Skills Syntax & Security Validation** — `node scripts/validate-skills.mjs`
- **Claude Code Skill Pointer Sync** — `node scripts/sync-claude-skills.mjs --check`
- **Operating Cycle Mirrored Into AGENTS.md** — `node scripts/sync-agent-docs.mjs --check`
- **Workflow Claims Match the Repository** — `node scripts/check-workflow.mjs`
- **Security Audit (banned constructs, secrets, manifests, tsconfig, biome.json)** — `node scripts/security-audit.mjs --source`
- **Every Page of docs/ Is on the Documentation Site** — `node scripts/build-site.mjs --check`
- **Script Self-Tests** — `node --test scripts/*.test.mjs`
- **Quality Gate (Biome, tsc strict, Vitest)** — `pnpm qa`
- **Commit Declares Its Track and Matches It** — `node scripts/check-track.mjs`

### Architectural rules

One line each: the id, the binding (`enforced`, `review` or `both`), the rule and what enforces it. The full text and the reason are in `workflow.ai.yml`, under `architectural_rules`, by id.

- `core-pure` (both): The core is framework-agnostic and platform-agnostic. Nothing under packages/core/src may import a node: module, a third-party package or another I... Enforced by `packages/core/test/architecture.test.ts`, review.
- `typescript-strict` (enforced): TypeScript runs strict with no escape hatch. tsconfig.base.json keeps strict, noUncheckedIndexedAccess, exactOptionalPropertyTypes and verbatimModu... Enforced by `scripts/security-audit.mjs`.
- `engine-deterministic` (both): The engine is deterministic. Given the same workflow, the same runner outputs and the same injected Clock and IdGenerator, a run takes the same ste... Enforced by `scripts/security-audit.mjs`, review.
- `retry-isolation` (review): Retry-loop isolation. When a step fails and on_failure retries a target, the next prompt receives only the isolated failure of the last attempt (th... Enforced by review.
- `one-runner-contract` (both): One runner contract. Every way of running an agent or a command implements the Runner interface from @indaba/core and returns a RunResult; the engi... Enforced by `packages/engine/test/layers.test.ts`, review.
- `tools-as-they-are` (review): Agent tools are used as they are. Indaba invokes a tool with its documented flags for what the workflow declares (such as prompt, model, permission... Enforced by review.
- `secrets-never-logged` (both): Secrets are never logged. API keys and tokens reach a runner through the environment of its own process or its own Authorization header and nowhere... Enforced by `scripts/security-audit.mjs`, review.
- `logging-required` (both): Logging is a must for the whole project. A package that starts a process, reads or writes a file, calls HTTP, loads a plugin, parses a workflow or ... Enforced by `packages/core/test/architecture.test.ts`, review.
- `no-shell-interpolation` (both): No shell string interpolation of untrusted data. Processes are started with spawn or execFile and an argument array, with shell: false. Enforced by `scripts/security-audit.mjs`, review.
- `paths-confined` (review): Paths are confined. A path taken from a workflow file, a model, a guard or an artifact name is resolved against its root and rejected if it leaves ... Enforced by review.
- `otel-genai` (review): Observability follows the OpenTelemetry GenAI semantic conventions. Enforced by review.
- `spec-directory` (enforced): Every feature has a specs/&lt;feature-name&gt;/ directory containing spec.md, api-surface.md and review.md. Enforced by `scripts/check-workflow.mjs`.
- `runtime-dependencies` (enforced): Runtime dependencies are a recorded decision. The dependencies and optionalDependencies of the packages, apart from links between them, are exactly... Enforced by `scripts/check-workflow.mjs`.
- `api-surface-classified` (review): Public API changes are classified before they are written. Adding an export, an optional parameter or option with a default, or a method is a minor... Enforced by review.
- `extension-contracts` (both): Extension contracts live in @indaba/core, and built-ins get no privileged access. Enforced by `packages/cli/test/plugins.test.ts`, review.
- `one-command-any-os` (enforced): One command, any OS. `pnpm qa` (Biome, tsc strict, Vitest) plus the node gates is the definition of done, and it runs natively on Windows, macOS an... Enforced by `scripts/check-workflow.mjs`.
- `no-publish-without-ask` (review): Nothing is published or tagged unless the maintainer asks. A pushed v* tag runs the release workflow, which publishes the packages to npm with prov... Enforced by review.
- `docs-move-with-change` (both): Documentation moves with the change, and the docs site is a must. Enforced by `scripts/build-site.mjs`, review.
- `tested-coverage` (both): Everything is tested, and coverage is at least 85% on statements, branches, functions and lines, measured by Vitest with the v8 provider over packa... Enforced by `scripts/check-workflow.mjs`, review.
- `no-invented-numbers` (review): No invented numbers. A token count, a cost or a duration that Indaba reports was measured or received from the provider, or is labelled an estimate... Enforced by review.

<!-- END GENERATED: ai-workflow-cycle -->

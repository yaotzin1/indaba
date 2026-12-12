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

**Two different `workflow.ai.yml`s.** The root one is the *development* workflow: how agents and
people change Indaba. It is not the format Indaba executes (see `docs/workflow-format.md`); they
share a name and nothing else. Running these stages with Indaba is a future goal, a non-goal today.

## 2. Repository map

| Path | Holds |
| :--- | :--- |
| `packages/core/` | `@indaba/core`: the pure domain, no dependencies, no `node:` import. Workflow model, DAG, step state, mesh, `Runner` and `Guard` contracts, `Plugin` and `PluginHost`, tracer and value types |
| `packages/engine/` | `@indaba/engine`: parser and validator, guards, `WorkflowEngine`, git worktrees, JSONL span exporter, the workflow registry's file store |
| `packages/runners/` | `@indaba/runners`: `ShellRunner`, `OpenRouterRunner`, the agent CLI runners, `RunnerRegistry`, `SseParser` |
| `packages/tui/` | `@indaba/tui`: the Ink dashboard of a run, installed with the CLI (the only package that imports `ink` and `react`) |
| `packages/server/` | `@indaba/server`: the optional local server of `indaba ui`: a token-protected HTTP and SSE view of the runs (runs start and stop via the CLI). Its tarball carries the built page in `page/` |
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

Both come from `enforcement` and `ci` in `workflow.ai.yml`; the rules are indexed in section 6.

**Every commit declares `Track: feature|fix|chore|release`**, checked by `scripts/check-track.mjs`. A commit touching the
workflow, its checks, the hooks, CI or the compiler and linter configuration also carries `Workflow-Change: <why>`.

**GitHub flow, `main` is protected.** Never commit or push to `main`. Branch (`feat/`, `fix/`, `chore/`,
`docs/`, `release/`), open a pull request, and squash-merge when every check in `ci.required_checks`
is green. No direct pushes, administrators included; see `.agents/skills/branching`.

## 5. Agent skills

Canonical text lives in `.agents/skills/<name>/SKILL.md`. Claude Code reads the generated pointers
in `.claude/skills/`, where underscores become hyphens (`api_surface` is `/api-surface`). After
editing anything under `.agents/skills/`, run `node scripts/sync-claude-skills.mjs`.

## Prose & Communication Style
- **Complete grammatical sentences only:** Every sentence in prose must contain a subject and a finite verb. Never use verbless fragments, telegraphic summaries, or staccato headline phrasing.
- **No contrastive negation openers:** Do not open responses or sections with "[Thing], no [omission]" or "Not X, but Y" constructions.
- **Connect related clauses:** Join scope and constraints with standard conjunctions ("without", "rather than", "although") instead of separating them with commas or periods for punchiness.
- **Example:**
  - *Bad:* "Two draft specifications, no code."
  - *Good:* "I have drafted two specifications without implementation code."

## 6. Operating cycle

<!-- BEGIN GENERATED: ai-workflow-cycle (scripts/sync-agent-docs.mjs) -->

> Generated from `workflow.ai.yml`. Do not edit by hand: run `node scripts/sync-agent-docs.mjs`.
> The stages are in `.agents/rules/workflow_cycle.md`, the skill table in `.agents/rules/workflow_skills.md`, each track's deliverables and the required checks in `.agents/rules/workflow_delivery.md`; the text of every rule is in `workflow.ai.yml`.

### Precedence

**This file is the supreme instruction source for every agent working in this repository. Where any other document disagrees with it, this file wins, and the other document is a defect to be fixed rather than a rule to be followed.**

1. workflow.ai.yml (this file) - supreme. Tracks, stages, the skill registry, quality gates and architectural rules are defined here and nowhere else.
2. .agents/rules/** and .agents/skills/** - binding detail, procedures included. They elaborate this file and may not contradict it.
3. AGENTS.md - loaded automatically by agents that read it; its cycle section is generated from this file, never hand-edited.
4. GEMINI.md - generated, no rule of its own: Google documents no order between it and AGENTS.md, so it imports AGENTS.md and the order does not matter.
5. CLAUDE.md - Claude Code entry point. Imports AGENTS.md and may add tool-specific notes, never overrides.
6. specs/<feature-name>/** - binding for one feature only, subordinate to everything above.
7. docs/vision.md - the founding requirement, retargeted to TypeScript (the PHP original is in git history). Everything above outranks it where they differ.

On conflict: Stop. Correct the subordinate document, re-run the sync scripts, then continue. Never settle a conflict by following the subordinate text.

### Enforced or guidance

Every statement in this cycle is **enforced** (a hook, a CI job, a lint rule, a test or
`scripts/check-workflow.mjs` fails when it is broken) or **guidance** (nothing fails when you do not).
The gates and the required checks are enforced. The tracks, the stages and every rule marked "review"
are guidance, and exactly as strong as your honesty about following them.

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

A real git hook: run `node scripts/install-hooks.mjs` once per clone. Every gate runs on the host, on any OS;
a missing `node_modules` fails the hook instead of skipping the gate, and CI enforces all of them.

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

Id, binding (`enforced`, `review`, `both`), summary, enforcer, topic (a file in `.agents/rules/`, read for the detail). The full text is in `workflow.ai.yml`, by id.

- `core-pure` (both): Nothing in packages/core/src imports a node: module, a third-party package or another Indaba package; the architecture and layers tests fail the build. Enforcer: `packages/core/test/architecture.test.ts`, review. Topic: architecture.
- `typescript-strict` (enforced): Strict TypeScript, no escape hatch: no any, no ! non-null assertion, no @ts-ignore, @ts-expect-error, biome-ignore or eslint-disable. Fix the type. Enforcer: `scripts/security-audit.mjs`. Topic: security.
- `engine-deterministic` (both): Decision logic gets the clock, ids and configuration injected and reads no Date.now(), Math.random() or process.env; DAG ties break by declaration order. Enforcer: `scripts/security-audit.mjs`, review. Topic: architecture.
- `retry-isolation` (review): Retries are isolated and bounded by max_retries: the next prompt carries only the last attempt's failure, never the accumulated history. Enforcer: review.
- `one-runner-contract` (both): Every runner implements Runner and returns a RunResult; the engine depends on the interface and registry; a runner honours timeout and AbortSignal. Enforcer: `packages/engine/test/layers.test.ts`, review.
- `tools-as-they-are` (review): Use an agent tool with its documented flags and report what it did, mismatches included; add no workaround flags, switch no modes, edit no tool config. Enforcer: review.
- `secrets-never-logged` (both): Secrets reach a runner only through its own process environment or Authorization header; never in a trace, event, exception, artifact, prompt or log. Enforcer: `scripts/security-audit.mjs`, review. Topic: security.
- `logging-required` (both): Log through the injected Logger, never console.* or a direct stdout or stderr write; fixed sentences, untrusted text in fields, redaction before any sink. Enforcer: `packages/core/test/architecture.test.ts`, review.
- `no-shell-interpolation` (both): spawn or execFile with an argument array, shell: false; eval, new Function, vm, exec, execSync and shell: true are banned; the security audit blocks it. Enforcer: `scripts/security-audit.mjs`, review. Topic: security.
- `paths-confined` (review): A path from a workflow, model, guard or artifact name is resolved against its root and rejected if it leaves it, before any read, write or git call. Enforcer: review. Topic: security.
- `otel-genai` (review): OpenTelemetry GenAI conventions: a task is a trace, a step a span, a call a child span, gen_ai.* attribute names, cost a separate attribute. Enforcer: review.
- `spec-directory` (enforced): Every feature has specs/&lt;feature-name&gt;/ with spec.md, api-surface.md and review.md; any other artifact is written or named under Artifacts not written. Enforcer: `scripts/check-workflow.mjs`. Topic: spec_pipeline.
- `runtime-dependencies` (enforced): A runtime dependency is a recorded decision: project lists match every package.json, pnpm audit is clean, a new one needs a decision in its spec. Enforcer: `scripts/check-workflow.mjs`. Topic: architecture.
- `api-surface-classified` (review): Classify semver before coding: an export, optional option or method is a minor; a changed signature, default, union member, workflow field, CLI option, event or span attribute is a major. Enforcer: review. Topic: api_surface.
- `extension-contracts` (both): Runner, Guard, Plugin and PluginHost live in @indaba/core; built-ins register through the same PluginHost as a third party; extending never edits core, engine or runners. Enforcer: `packages/cli/test/plugins.test.ts`, review. Topic: api_surface.
- `one-command-any-os` (enforced): pnpm qa plus the node gates is the definition of done, natively on Windows, macOS and Linux (Node 22, pnpm 9); a stale node_modules is no evidence. Enforcer: `scripts/check-workflow.mjs`.
- `no-publish-without-ask` (review): Never push a v* tag (it publishes to npm, irreversibly) or run npm publish; say what a tag would start first. See the release skill. Enforcer: review.
- `docs-move-with-change` (both): AGENTS.md, README.md, CHANGELOG.md, DEPENDENCY_MAP.md and docs/ change with the public surface, architecture and releases; every CLI option is in docs/cli.md (a test fails otherwise); the docs site is a must. Enforcer: `scripts/build-site.mjs`, review.
- `tested-coverage` (both): Everything is tested: 85% or more on statements, branches, functions and lines; tests assert behaviour; the threshold is never lowered. Enforcer: `scripts/check-workflow.mjs`, review. Topic: testing.
- `no-invented-numbers` (review): A reported token count, cost or duration was measured or received from the provider, or is labelled an estimate with its source; unknown is unknown, never zero. Enforcer: review. Topic: review.

<!-- END GENERATED: ai-workflow-cycle -->

# Specification: Iterative feature ratchet and bounded-context architecture (`spec-ratchet-epic`)

> **Status**: Draft, specification only: nothing here is implemented and this change adds no code.
> **Stage entry**: 1 (the decisions in section 8 come from the two-agent debate of 2026-12-18 and are recommendations for the maintainer to confirm)
> **Semver impact**: minor (provisional; each feature confirms its own in its `api-surface.md`; below 1.0)
> **Builds on**: [`agent-permissions`](../agent-permissions/spec.md), [`parallel-steps`](../parallel-steps/spec.md), [`run-blackboard`](../run-blackboard/spec.md), [`workflow-inputs`](../workflow-inputs/spec.md), [`plan-explain`](../plan-explain/spec.md) (all implemented or in progress), plus [`path-ownership`](../path-ownership/spec.md), [`step-fanout`](../step-fanout/spec.md), [`harness-epic`](../harness-epic/spec.md), [`workspace-without-git`](../workspace-without-git/spec.md) and [`ruling-channel`](../ruling-channel/spec.md).
> **Origin**: the two-agent Indaba debate of 2026-12-18 (`indaba quick`, step `quick_e0f23ce3`, trace `13fe57ec9e1b4c5d75f748d730e8d9d4`: `claude-code` and `antigravity`, agreed in 3 rounds).
> **Features**: `SR-1` baseline cookbook and head-to-head measurement (documentation only), `SR-2` [`frozen-guard`](../frozen-guard/spec.md), `SR-3` [`path-ownership`](../path-ownership/spec.md), `SR-4` [`step-fanout`](../step-fanout/spec.md) (hardened templating), `SR-5` [`context-selection`](../context-selection/spec.md).

---

## 1. The problem

Teams that build large systems iteratively across dozens of features or polyglot microservices hit two linked failures with current specification workflows:

1. **Context grows with project history while attention degrades.** Phase-pipeline frameworks such as GitHub Spec Kit repeat prose from `constitution.md` into `spec.md`, `plan.md`, `research.md`, `data-model.md`, `contracts/` and `tasks.md`, and leave numbered feature folders behind. By feature fifty, an agent either loads tens of thousands of tokens of historical prose and rejected alternatives on every step, or skips earlier folders and works blind.
2. **Coding agents quietly erase past features and cut across service boundaries.** Under retry pressure, an agent often satisfies its current task by editing, deleting or bypassing an earlier feature's regression test, altering a test fixture or configuration file, or reaching across microservice and layer boundaries. Research languages such as Anthropic Rattle prevent regression through dependent types and formal proofs, although they require rewriting applications in a research language rather than shipping polyglot services in TypeScript, Go, Python, Rust, C# or Java.

Indaba conducts multi-agent workflows deterministically and already owns worktree isolation, step permissions, guards, debates and the work graph. What Indaba lacks is a cohesive, zero-DSL enforcement mechanism that keeps past features locked at zero prompt tokens until violated, bounds injected per-step context to a single service and its neighbour wire contracts, and lets external tools check domain formats as ordinary `shell` gates.

## 2. User stories

- **US-01.** As a workflow author iterating on a project over many releases, I can lock shipped requirement tests, fixtures, snapshots, test configurations and gate scripts against modification or deletion while letting agents add new requirement test files, so past features cost zero prompt tokens until an attempt breaks one.
- **US-02.** As a person or chosen decider, I can grant an explicit, auditable waiver naming specific frozen files and a reason when a legitimate refactoring or requirement change must update an existing test, without trusting any text or file an agent writes inside its worktree.
- **US-03.** As a workflow author building a polyglot microservice system, I can keep shared wire contracts (`OpenAPI`, `Protobuf`, `AsyncAPI`, `JSON Schema`) under an owner role gated by compatibility commands, and fan out one isolated step per affected service whose write scope and injected context are restricted to that service.
- **US-04.** As a workflow author using API runners or small models for review and planning steps, I can inline bounded slices of confined artifacts, preserve static prompt prefixes across rounds and retries, and read an exact byte breakdown of each prompt section in `indaba plan` and in the trace.
- **US-05.** As an evaluator comparing specification patterns, I get a reproducible cookbook and trace metrics (retries, debate rounds, known token and cost figures, and escaped regressions) rather than unmeasured claims.

## 3. Acceptance criteria (epic level; each feature adds its own)

- [ ] AC-01 (Boundary). Indaba enforces filesystem ratchets, ownership, fan-out scoping and injected-context budgets, whereas specification templates (`bugfix`, `delta`, `feature`), `< 1 KB` capability digest generators (`--check`), topology manifests, test runners (`fails-first`) and wire-contract compatibility checkers (`oasdiff`, `buf breaking`) stay external tools run by `shell` steps.
- [ ] AC-02 (`SR-1`). A zero-engine-code cookbook demonstrates iterative feature development and multi-service contract changes using existing `permissions.fs.write`, `fails-first` assertion gates and `< 1 KB` digests, and records a baseline of retries, known costs and escaped regressions.
- [ ] AC-03 (`SR-2`, [`frozen-guard`](../frozen-guard/spec.md)). The built-in `frozen` guard hashes matched existing files once before a step's first attempt, persists that baseline across retries and resumed runs without requiring git, allows new files, fails on any modified, deleted, moved or replaced baseline file with the violated paths, and accepts waivers only from workflow inputs or engine-recorded rulings.
- [ ] AC-04 (`SR-3`, [`path-ownership`](../path-ownership/spec.md)). Shared contract paths are protected by `owners`: additive requests go through the owner role and `shell` compatibility gates, while breaking cross-service wire changes run a dedicated contract-first step before service fan-out.
- [ ] AC-05 (`SR-4`, [`step-fanout`](../step-fanout/spec.md)). `for_each` templates `input_artifacts` and `permissions.fs.write` in addition to `goal`, `outputs`, `touches` and guard parameters, and restricts placeholders in `permissions.fs.write` and guard `paths` exclusively to the validated `${{ item.id }}`.
- [ ] AC-06 (`SR-5`, [`context-selection`](../context-selection/spec.md)). Steps and roles can bound and inline confined artifact or Markdown heading slices for text-only runners, `PromptBuilder` and `RunnerParticipant` order static sections before dynamic round or retry sections, and spans record exact UTF-8 byte counts per prompt section.
- [ ] AC-07 (Honesty). Documentation and `indaba plan` state three limits plainly: `frozen` protects only steps that declare it; `context` bounds injected prompt data rather than files a CLI or ACP agent reads directly from its worktree; and static prompt prefixes help API runners without promising provider KV-cache hits for third-party agent CLIs.

## 4. Non-goals

- **No Indaba specification DSL or template format.** Indaba writes no specs and prescribes no Markdown or YAML schema for user requirements or microservice topologies ([`docs/positioning.md`](../../docs/positioning.md), [`docs/sdd-patterns.md`](../../docs/sdd-patterns.md)).
- **No polyglot test or AST parser inside Indaba.** Ratchet enforcement compares SHA-256 file hashes and process exit codes rather than parsing TypeScript, Go, Python or Rust test bodies.
- **No unproven superiority claims.** Documentation claims deterministic enforcement only until controlled runs compare retries, cost and escaped regressions against Spec Kit or other frameworks.
- **No formal verification compiler.** Proving code correctness mathematically in the manner of Anthropic Rattle is outside Indaba's mission.
- **No new runtime dependency** in any published package.

## 5. Order and the cut line

```mermaid
graph LR
    Epic(["SR-EPIC: spec-ratchet-epic"])
    SR1["SR-1: baseline cookbook and measurement"]
    SR2["SR-2: frozen-guard (MVP code slice)"]
    SR3["SR-3: path-ownership + shell compatibility gates"]
    SR4["SR-4: step-fanout (hardened item.id scope templating)"]
    SR5["SR-5: context-selection (bounded inlining and byte telemetry)"]
    Epic --> SR1 & SR2 & SR3 & SR4 & SR5
    SR1 --> SR2 --> SR3 --> SR4 --> SR5
```

1. **`SR-1` (cookbook and baseline)** ships first with zero engine code so every later slice is judged against measured retries, token spend and escaped regressions.
2. **`SR-2` ([`frozen-guard`](../frozen-guard/spec.md))** is the MVP code slice and is useful alone on any single-service or monorepo workflow, with or without git.
3. **`SR-3` ([`path-ownership`](../path-ownership/spec.md))** and **`SR-4` ([`step-fanout`](../step-fanout/spec.md))** unlock multi-service contract ownership and $O(1\text{ service})$ parallel fan-out.
4. **`SR-5` ([`context-selection`](../context-selection/spec.md))** follows [`harness-epic`](../harness-epic/spec.md) `H-3` and `SR-1`..`SR-4`, implementing bounded artifact/section inlining and byte telemetry where traces show real prompt-byte cost.

## 6. Security and data handling

1. **Agent output is untrusted.** An agent's own `supersedes:` prose, board posts, files under `.indaba-decisions/` in its worktree, and unvalidated fan-out item fields (`${{ item.scope }}`) never widen write permissions, alter guard globs or waive a frozen file.
2. **Baseline integrity.** A frozen baseline is captured before Attempt 1 and stored outside the step's mutable files so neither a retry loop nor a stop-and-resume cycle can poison the baseline with a weakened test.
3. **Confined paths and redacted text.** Every artifact slice, frozen glob and waiver path resolves inside the workspace root (`paths-confined`), and every failure message or inlined block passes through Indaba's redactor before reaching a prompt, event, log or span.

## 7. Where it lives

- `docs/` and `examples/`: `SR-1` cookbook and runnable example workflows.
- `@indaba/core`, `@indaba/engine`, `indaba` (and views where applicable): `SR-2` ([`frozen-guard`](../frozen-guard/spec.md)), `SR-3` ([`path-ownership`](../path-ownership/spec.md)), `SR-4` ([`step-fanout`](../step-fanout/spec.md)) and `SR-5` ([`context-selection`](../context-selection/spec.md)), each specified in its own directory.

## 8. Clarifications (converged in debate `quick_e0f23ce3`, for maintainer confirmation)

| # | Question | Proposed resolution |
| :--- | :--- | :--- |
| C-01 | Should Indaba define a native `topology.yml` or spec format? | **No.** External scripts and `shell` steps validate topology files, digests (`--check`) and wire contracts (`oasdiff`, `buf breaking`), while Indaba enforces `frozen`, `owners`, `for_each` and `context`. |
| C-02 | How do we stop agents from weakening `@spec` tests without parsing test ASTs? | **One requirement per test file + `fails-first` gate + `frozen` guard** covering existing test files, test configurations, fixtures, snapshots and gate scripts. New files are allowed; edits or deletions fail. |
| C-03 | Who can waive a frozen file for a legitimate refactoring? | **Only a workflow input or an engine-recorded ruling** from the human or chosen decider, naming the paths and a non-empty reason. Files written by an agent in its worktree never count. |
| C-04 | How are breaking cross-service wire changes ordered? | **A contract-first step runs before `for_each` fan-out** for breaking wire changes, whereas `path-ownership` handles additive requests during parallel work (`path-ownership` AC-09 bounds waiting). |
| C-05 | When does `SR-5` (`context-selection`) add section slicing? | **In two steps inside `SR-5`:** static-first prompt ordering, prompt-byte span telemetry and whole-artifact bounded inlining ship first; `#heading` section slicing ships when traces show large Markdown artifacts driving API-runner input bytes. |

## Artifacts not written

- `plan.md`: each feature directory writes its own plan when it enters stage 3.
- `tasks.md`: each feature directory writes its own task list at stage 4.
- `research.md`: no runtime dependency is added; the design trade-offs are recorded in section 8 and in the transcript of debate `quick_e0f23ce3`.
- `data-model.md`: each feature's schema delta lives in its own `spec.md` and `api-surface.md`.
- `events.md`: the epic adds no event class of its own; feature-level span attributes are in [`frozen-guard/api-surface.md`](../frozen-guard/api-surface.md) and [`context-selection/api-surface.md`](../context-selection/api-surface.md).

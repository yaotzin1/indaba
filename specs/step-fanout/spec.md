# Specification: Step fan-out (one step template, run once per item the run produces)

> **Status**: Implemented (2026-12-20) on `feat/step-fanout`: the `for_each` field and its checks, the `GraphExpander` contract with `registerGraphExpander`, the pure item logic, the engine's expansion (`LiveGraph`, the built-in expander, the states of an expanded step, retry with kept instances, spans), the cap settings, `indaba plan`, and the views that group instances under their template. The evidence is in `review.md`.
> **Stage entry**: 1 (the decisions in section 8 are recommendations the maintainer confirms)
> **Semver impact**: minor (an optional step field, a new extension point on `PluginHost`, an engine option; nothing
> existing changes; below 1.0). Provisional; confirmed in `api-surface.md` at stage 3.
> **Builds on**: [`specs/parallel-steps`](../parallel-steps/spec.md) (instances run as parallel steps: intents,
> negotiation, landing, conflicts, review), [`specs/run-blackboard`](../run-blackboard/spec.md),
> [`specs/workflow-engine`](../workflow-engine/spec.md) (this spec replaces its non-goal "dynamic graphs").
> **Meets**: [`specs/path-ownership`](../path-ownership/spec.md) (instances usually build around a core they do not own).

---

## 1. The problem

"Build me application xyz" goes through a specification and a plan, and the plan decides how many pieces of work there
are: for a grid component, a core and six plugins (sorting, filtering, search, pagination, grouping, tree). The workflow
file is written before the plan exists, so it cannot list six plugin steps. Today the author either writes a fixed number
of steps by hand, or one step builds every plugin, one after another, with one agent.

Parallel steps (public) make independent steps work at the same time, but only steps that exist in the file. What is
missing is a step the plan multiplies: one template, one instance per item, each instance a parallel step with its own
agent and worktree.

## 2. User stories

- **US-01.** As a workflow author, I want to write one step "build the plugin" with `for_each` naming the plan's list,
  so the run creates one instance per plugin the plan names.
- **US-02.** As a workflow author, I want each instance to get its item (`${{ item.name }}`, `${{ item.id }}`) in its
  goal, `input_artifacts`, outputs, `touches`, `permissions.fs.write` and guard parameters, so each agent gets only its
  own service or module context and write scope.
- **US-03.** As a workflow author, I want the steps that depend on the template to wait for every instance, so
  integration sees all plugins.
- **US-04.** As a person running Indaba, I want a cap on the number of instances, so a plan that lists forty items does
  not start forty agents.
- **US-05.** As a person watching a run, I want to see the instances as steps of their own, grouped under the template.

## 3. Acceptance criteria

- [x] AC-01. A step may declare `for_each: <artifact key>`. The artifact is a JSON or YAML list written by a step the
  template depends on. Each item is a map with an `id` (`[a-z0-9-]{1,48}`) and string fields.
- [x] AC-02. When every dependency of the template is `COMPLETED`, the engine reads the list once, validates it (ids
  unique, at most `maxFanOut` items, default 8, a design choice), and adds one instance per item with the id
  `<template>-<item id>`, which passes the workflow format's step id rule (`[A-Za-z0-9_-]+`). An instance id must be
  at most 64 characters and must not equal the id of any step in the run's graph at that moment: the steps of the
  file, the instances of other templates already added (template `a` with item `b-c` and template `a-b` with item `c`
  both give `a-b-c`), and any step another expander added. Either breach fails the template with a message naming the
  ids, and adds nothing. A list that is missing, does not parse, breaks a rule or exceeds the cap fails the template
  with a message naming the artifact and the rule.
- [x] AC-02a. An empty list (`[]`) is valid: the template completes with no instances, the steps that depend on it
  become ready, and the run records a warning event and a log record naming the template and the artifact. A template
  that must have work guards against it in the step that writes the list.
- [x] AC-02b. The cap is resolved like the parallel limit, strongest first: `--max-fan-out <n>` on `indaba run`, the variable `INDABA_MAX_FAN_OUT`, `parallel.max_fan_out` in `indaba.config`, the default 8. A workflow
  cannot raise it. `indaba ui` has no `--parallel` and so has no `--max-fan-out`; the runs it starts are `indaba run`
  children and honour the variable and `indaba.config`.
- [x] AC-03. `${{ item.<field> }}` in the template's `goal`, `input_artifacts`, `outputs` and `touches` is replaced per
  instance, while in `permissions.fs.write` and guard `paths` **only `${{ item.id }}`** is permitted (C-04). Any other
  `${{ item.<field> }}` placeholder in `permissions.fs.write` or guard `paths` fails the template before any instance is
  created, naming the step and the field, so an agent-written item field such as `"**"` cannot widen a write or guard
  boundary. Every placeholder is checked against every item when the list is read, before any instance is created: a
  field one item lacks fails the template, naming the item and the field. Item values are untrusted: they are fenced
  in prompts and confined when they become paths.
- [x] AC-04. Instances are ordinary steps for `parallel-steps` and `path-ownership`: admission, intents, negotiation,
  landing, conflicts, review, owned paths and the limit all apply to them as to any step. Instances of one template
  share the template's dependencies and never depend on each other.
- [x] AC-05. A step that depends on the template depends on every instance. The template is `COMPLETED` when every
  instance is, and fails as the first instance whose failure ends the run under `parallel-steps` AC-27.
- [x] AC-06. A retry that targets the template re-reads the list and re-creates the instances; instances that are
  `COMPLETED` and whose item is unchanged are kept (C-02). An item is unchanged when an item with the same `id` is in
  the new list and its canonical JSON (keys sorted, no whitespace) is byte for byte the same as the old one's.
  Instances whose item is gone are not run again. The changes they landed stay in the run worktree as any landed
  change does: they were checked against owned paths when they landed, and no kept instance depends on them (AC-04).
- [x] AC-07. The trace records the list's digest and the instances created; the dashboard and the web view show the
  instances under their template.

## 4. Non-goals

- Fan-out of a fan-out (an instance that is itself a template). One level.
- Items produced during the instances' work. The list is read once, when the template becomes ready.
- Dependencies between workflows. Not part of this repository.

## 5. Behaviour on failure

| Situation | Expected behaviour |
| :--- | :--- |
| the list is missing or invalid | the template fails naming the artifact and the rule; `on_failure` applies |
| more items than `maxFanOut` | the template fails; nothing is created |
| one instance fails | as any parallel step (`parallel-steps` AC-27, AC-28) |
| the run is cancelled | as `parallel-steps` AC-29 |

## 6. Security and data handling

Items come from agent output. Ids are validated (`[a-z0-9-]{1,48}`) before they reach a step id, a worktree name, a
`permissions.fs.write` glob or a guard `paths` glob; arbitrary item fields are refused in `permissions.fs.write` and
guard `paths` so an item cannot inject wildcards such as `**` into a security boundary (AC-03, C-04). Other fields are
fenced in prompts, confined when used as paths in `input_artifacts`, `outputs` or `touches`, and never reach a command
line.

## 7. Where it lives

- `@indaba/core`: the `for_each` field, the `GraphExpander` contract, `PluginHost.registerGraphExpander`, and the
  validation of an already parsed item list (plain values in, items or errors out). No parsing: core has no
  dependencies.
- `@indaba/engine`: reading and parsing the list (JSON, or YAML with the `yaml` package the engine already uses),
  calling expanders when a step becomes ready, validating the steps they add as parsed steps are validated, and the
  built-in `for_each` expander, registered through the same host call as any plugin's.
- `indaba`, `@indaba/tui`, `@indaba/server`, `@indaba/web`: showing instances under their template.

## 8. Clarifications

- **C-01. Read the list once, when the template is ready.** A plan that changes during the work is a new run.
- **C-02. Keep completed instances on a retry when their item is unchanged.** Rebuilding six plugins because the plan
  added a seventh would waste the six.
- **C-03. The cap is an installation setting, not a file field**, resolved as the parallel limit is (AC-02b): what a
  machine can take is the installation's choice.
- **C-04. Scope and guard templating allow only `item.id` (added 2026-12-18, [`spec-ratchet-epic`](../spec-ratchet-epic/spec.md)).**
  Fan-out items are produced by a planning agent. Allowing an arbitrary field such as `${{ item.scope }}` inside
  `permissions.fs.write` or guard `paths` would let `"scope": "**"` pass path confinement while erasing per-service
  isolation. Restricting write-scope and guard-glob placeholders to the validated `item.id` (`[a-z0-9-]{1,48}`, for
  example `services/${{ item.id }}/**`) while also templating `input_artifacts` gives each instance an $O(1\text{ service})$
  context slice and a tamper-proof write boundary.

## 9. The extension point

Fan-out is built on a general extension point, so that a plugin can grow a run's graph in other ways too:

- [x] AC-08. `PluginHost.registerGraphExpander(expander)` registers a `GraphExpander`. When a step becomes ready, the
  engine asks each expander, in registration order, whether it expands that step; the first that does returns the steps
  to add. The added steps are validated exactly as parsed steps are (ids, roles,
  fields, a cycle check on the new graph) before any of them is admitted. A step an expander returns that fails
  validation fails the expanded step with the message, and adds nothing.
- [x] AC-08a. An expanded step does no work of its own: its runner, role and goal are not called. Its state follows its
  added steps on the transitions `StepState` already has: `PENDING` → `RUNNING` when it is expanded (it holds no slot),
  → `VALIDATING` when every added step is `COMPLETED`, →
  `COMPLETED`, or `FAILED` when the run ends before every added step completed (an added step's failure ends the run under
  `parallel-steps` AC-27, and `on_failure` applies to that added step); an added step that is retried keeps it `RUNNING`.
  The template runs no guard of its own: its `guards` are copied onto every instance, with `${{ item.id }}` filled, and
  run there. A step that depends on the expanded step
  waits for it, so for every added step (AC-05).
- [x] AC-09. The built-in `for_each` is an expander registered through this call, with no access a plugin's expander
  lacks. Everything it needs is in `ExpansionContext`: the workflow, `readArtifact`, the cap (`maxSteps`), the ids
  already in the run's graph, and what an earlier expansion of the same step added, with each step's status. The
  engine, not the expander, enforces the cap and the id rules (AC-02) for every expander, and keeps every `COMPLETED`
  step of an earlier expansion whose new definition is the same in canonical JSON (AC-06 is this rule applied to
  `for_each`).
- [x] AC-10. An expander that throws fails the expanded step, as a guard that throws fails its step. The run's
  other steps are not affected.
- [x] AC-11. An expander has `expanderTimeoutSeconds` (engine option, default 30, a design choice) and the run's abort
  signal. One that does not answer in time is aborted and fails the expanded step, naming the expander.
- [x] AC-12. `readArtifact(key)` reads only artifacts the workflow declares: an undeclared key returns `undefined`. The
  path is resolved and confined to the project as `input_artifacts` are, and at most 1 MiB is read (a design choice);
  a larger file is an error of the call.
- [x] AC-13. An expansion is deterministic by contract: the same workflow, the same artifacts and the same earlier
  expansion give the same steps. The engine gives an expander no clock and no randomness, and records the digest of
  every expansion's steps on the expanded step's span (`indaba.expansion.digest`), so a run that expands differently
  on a replay shows it.

## Artifacts not written

- `data-model.md`: the list format is in AC-01.
- `events.md`: no new event class; instances emit the events of any step.
- `research.md`: none needed.

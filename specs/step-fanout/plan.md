# Plan: step fan-out and the graph expander

> **Status**: Draft, stage 3. Slice 1 is implemented; this plan covers slices 2 to 4.

## 1. Approach

The engine builds its step list once, at the start of `run`: `DagBuilder.build` gives `order`, a `StepState` is made for each
step, and several components copy what they need from `workflow.steps` when they are constructed. Expansion adds steps in the
middle of a run, so the plan introduces one object that owns the growing graph and makes every component read through it.

**`LiveGraph`** (`packages/engine/src/engine/live-graph.ts`) holds the parsed workflow, the steps added so far and the
`StepState` of each. It exposes `workflow` (a value whose `steps` property is a getter over the current list, so a component that
reads `workflow.steps` at the moment it needs it sees added steps), `order()`, `add(steps, expandedId)` and `dependenciesOf(id)`.
`add` validates the new steps and runs the cycle check on the combined graph before it changes anything, so a refused expansion
leaves the graph as it was (AC-08).

## 2. Decisions

- **D-01. An expanded step stays in the graph and gains dependencies.** A step that depended on the template is rewritten, in the
  graph only, to depend on every instance as well (AC-05). The template itself moves `PENDING` to `RUNNING` when it expands, holds
  no slot, and moves to `VALIDATING` when every instance is `COMPLETED` (AC-08a).
- **D-02. The built-in `for_each` is a `GraphExpander` registered through the host.** `RegistryPluginHost` already collects
  expanders (slice 1); the engine receives `readonly GraphExpander[]` in its options, with the built-in first.
- **D-03. The engine enforces the rules every expander must meet.** The cap, the id length, id collisions with the live graph and
  the validation of added steps live in `LiveGraph.add`, not in the expander (AC-09).
- **D-04. Digests use canonical JSON** (keys sorted, no whitespace) and SHA-256 from `node:crypto`, which `@indaba/engine` may
  import. The digest of the list and of every expansion goes on the span (AC-07, AC-13).
- **D-05. `readArtifact` reuses the confinement of `input_artifacts`.** It resolves the declared key against the project directory,
  refuses a path that leaves it and reads at most 1 MiB (AC-12).
- **D-06. The cap is an engine option**, `maxFanOut`, resolved in the CLI like `maxParallelSteps`: `--max-fan-out`, then
  `INDABA_MAX_FAN_OUT`, then `parallel.max_fan_out`, then 8 (AC-02b). A workflow cannot raise it.

## 3. Audit of what copies the step list

| Place | What it does today | Change |
| :--- | :--- | :--- |
| `WorkflowEngine.run` | `order` and `states` built once | read both from `LiveGraph` |
| `Coordination` | `usedIds` copied from `workflow.steps` in the constructor | `register(step)` called by `LiveGraph.add` |
| `permissions.ts`, `mcp.ts`, `stall.ts` | scan `workflow.steps` when called | check each is called per step, not once at the start; add a test with an instance |
| `Resolver`, `OwnershipCoordinator` | hold `workflow` | work through the live `workflow` value |
| `describeStructure(order)` on the root span | the graph at the start | keep it; each expansion span `expansion <step>` carries `indaba.expansion.structure` with the steps it added |
| `DagBuilder.build` | topological order of a static list | reuse it on the combined list in `LiveGraph.add` |

## 4. Slices

1. **Slice 1 (done, pull request 256).** The field, the parse-time checks, the contract, the host call and the pure item logic.
2. **Slice 2: the engine.** `LiveGraph`, the expander loop, the built-in `for_each` expander, expansion of a ready template,
   AC-02, AC-02a, AC-02b (engine option only), AC-04 to AC-06, AC-08 to AC-13, and the spans.
3. **Slice 3: installation settings and `indaba plan`.** `--max-fan-out`, `INDABA_MAX_FAN_OUT`, `parallel.max_fan_out`,
   `docs/cli.md`, and a line in `indaba plan` that says a step will expand.
4. **Slice 4: the views.** Instances under their template in `@indaba/tui`, `@indaba/server` and `@indaba/web` (AC-07).

## 5. Risks

- **R-01. A component reads the step list once.** Mitigation: the audit above, and a test per component with an added step.
- **R-02. A retry of the template while instances run.** Mitigation: the retry resets the template and aborts its instances through
  the mechanism `parallel-steps` AC-28 already has, then expands again and keeps unchanged `COMPLETED` instances (AC-06).
- **R-03. Instance ids reaching globs and worktree names.** Mitigation: ids pass `FANOUT_ITEM_ID` and the 64 character limit in
  `validateItems` and `instanceId` (slice 1), and `LiveGraph.add` checks them again for every expander.
- **R-04. The 85 percent coverage floor.** Mitigation: tests for every row of section 5 of the spec in the same change as the code.

# Tasks: step fan-out and the graph expander

> **Status**: Draft, stage 4. T1 to T4 are done in slice 1, T5 to T11 in slice 2 and T12 and T13 in slice 3 (`indaba ui` has no `--parallel`, so it has no `--max-fan-out` either). The guards of an expanded step itself (AC-08a) are not run yet.

- [x] **T1.** `forEach` on `StepDefinition`, the parse key `for_each`, the editor schema and the schema fixture.
- [x] **T2.** Parse-time checks: declared artifact, `depends_on`, `item.id` only in scopes, no `item` placeholder without `for_each`.
- [x] **T3.** `GraphExpander`, `ExpansionContext`, `Expansion` and `PluginHost.registerGraphExpander`, with the CLI host.
- [x] **T4.** `validateItems`, `instantiate`, `instanceId`, `templateErrors` and their tests.
- [x] **T5.** `LiveGraph` with `add`, the combined cycle check, id and cap enforcement and `register` into `Coordination`. Tests first.
- [x] **T6.** The built-in `for_each` expander: read through `readArtifact`, parse JSON or YAML, `validateItems`, `instanceId`, `instantiate`.
- [x] **T7.** The expander loop in `WorkflowEngine.run`: ask the expanders when a step is ready, the `PENDING` to `RUNNING` to
  `VALIDATING` states of the expanded step, and dependants waiting for every added step.
- [x] **T8.** Failure paths: missing, unparsable or oversized list, a collision, an expander that throws or times out, an empty list
  with its warning event (AC-02, AC-02a, AC-10, AC-11).
- [x] **T9.** Retry of the template with the canonical JSON comparison that keeps unchanged `COMPLETED` instances (AC-06, AC-09).
- [x] **T10.** Spans and attributes: `indaba.expansion.digest`, the list digest, the instances created, `indaba.graph.expanded`.
- [x] **T11.** An engine test per component in the audit table that holds the step list.
- [x] **T12.** `maxFanOut` engine option, `--max-fan-out`, `INDABA_MAX_FAN_OUT`, `parallel.max_fan_out`, `docs/cli.md`.
- [x] **T13.** A line in `indaba plan` and `explain` for a template.
- [ ] **T14.** Instances under their template in the TUI, the server's run view and the web view.
- [ ] **T15.** `docs/workflow-format.md`, `docs/plugins.md` (the new host call), CHANGELOG, `DEPENDENCY_MAP`, the spec's checkboxes and `review.md`.
- [ ] **T16.** `pnpm qa`, `pnpm e2e`, `pnpm smoke` and the node gates, with their output in `review.md`.

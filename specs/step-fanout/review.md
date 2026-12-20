# Self-review: Step fan-out

> **Status**: completed on `feat/step-fanout` (2026-12-20, Linux, Node 22, pnpm 9).

## 1. Boundary and layering

Nothing under `packages/core/src` imports a `node:` module, a third-party package or another Indaba package
(`packages/core/test/architecture.test.ts` passed). The pure parts live in `@indaba/core`: the `for_each` field of
`StepDefinition`, the item rules (`validateItems`, `instanceId`, `instantiate`, `templateErrors`, `itemReferences`), the
`GraphExpander`, `ExpansionContext` and `Expansion` contracts, and `PluginHost.registerGraphExpander`. The reading of the
list, the growing graph (`LiveGraph`), the built-in `ForEachExpander` and the expansion loop live in `@indaba/engine`. The
resolution of the cap (`resolveFanOut`, `--max-fan-out`) lives in `indaba`. The built-in expander is registered through the
same host call as a plugin's, and it receives only what `ExpansionContext` offers (`packages/cli/test/graph-expander-host.test.ts`).

## 2. Determinism and failure isolation

The expansion decision reads no clock, randomness or environment: the list digest is a SHA-256 of the canonical JSON, the
instances come in the list's order, and a cycle or a duplicate id is found before any instance is admitted. The expander
timeout uses the injected `Timer`. A list that is missing, unparsable, oversized, over the cap or in breach of a rule fails
the template with a fixed sentence and adds nothing. A retry of the template reads the list again and keeps the instances
that are `COMPLETED` with an unchanged item (`step-fanout-engine.test.ts`). A template whose instances had not all completed
when the run ended moves to `FAILED`, so it never stays `RUNNING` after a halted run.

## 3. Public surface and semver

The change is a **minor** (below 1.0), recorded in [`api-surface.md`](api-surface.md) and in `CHANGELOG.md`: a new optional
workflow field (`for_each`), new exports in `@indaba/core` and `@indaba/engine` (`mergeExpansion`,
`EXPANSION_STRUCTURE_ATTRIBUTE`), `PluginHost.registerGraphExpander` (another implementation of `PluginHost` must add it),
the engine options `graphExpanders`, `maxFanOut` and `expanderTimeoutSeconds`, `--max-fan-out`, `INDABA_MAX_FAN_OUT`,
`parallel.max_fan_out`, the optional `StepStructure.expandedFrom`, and the span attributes of the expansion. A workflow
without `for_each` parses and runs as before. `docs/cli.md`, `docs/workflow-format.md`, `docs/extending.md` and
`docs/parallel-steps.md` carry the new surface, and `packages/web/test/workflow-schema.json` was regenerated.

## 4. Security

An item field never reaches a write scope or a guard path except `item.id`, which must match `[a-z0-9-]{1,48}`; the parser
refuses any other placeholder there and `validateItems` checks every item against every placeholder before any instance
exists, so an agent-written field such as `"**"` cannot widen a boundary. The list is read through `readArtifact`, which
reads only artifacts the workflow declares, confines the path to the run worktree or the project, and stops at 1 MiB. The
list is parsed with the `yaml` package as data and never evaluated. No process is started by the expansion, so
`no-shell-interpolation` is untouched. `node scripts/security-audit.mjs --source` returned 0.

## 5. Observability and honest numbers

The expansion has a span of its own, `expansion <step>`, with `indaba.expander`, `indaba.expansion.count`,
`indaba.expansion.digest`, `indaba.expansion.kept` and `indaba.expansion.structure`. An empty list adds the root event
`indaba.expansion.empty` and a warning in the log. No number is estimated: the count and the digest are computed from the
list. The run view groups each instance under its template (`StepStructure.expandedFrom`, `mergeExpansion`): the web grid
nests the rows, the terminal dashboard writes `from <template>`, and `indaba watch --plain` appends `from <template>` to the
line of an added step. `@indaba/server` serves the same run state and needed no change.

## 6. Dependencies and packaging

No runtime, optional or dev dependency was added (`package.json` and `pnpm-lock.yaml` are unchanged). `pnpm smoke` packed
and audited six packages and the installed CLI booted.

## 7. Verification

Linux with Node 22 and pnpm 9. The Windows and macOS runs happen in CI on the pull request.

```text
$ pnpm qa
 Test Files  278 passed (278)
      Tests  5156 passed | 8 skipped (5164)
exit 0 (Biome, tsc strict and Vitest with the 85% coverage floor)

$ pnpm e2e
 Test Files  18 passed (18)
      Tests  53 passed (53)

$ pnpm smoke
smoke-pack: 6 packages packed and audited; indaba 0.8.0-alpha.0 carries @indaba/tui, boots without @indaba/server, and the installed server finds its page

$ node scripts/validate-skills.mjs               => 0
$ node scripts/sync-claude-skills.mjs --check    => 0
$ node scripts/sync-agent-docs.mjs --check       => 0
$ node scripts/check-workflow.mjs                => 0
$ node scripts/security-audit.mjs --source       => 0
$ node scripts/build-site.mjs --check            => 0
$ node --test scripts/*.test.mjs                 # tests 136, pass 136, fail 0
```

A real run with the built CLI, in a scratch git repository, of a workflow whose `plan` step wrote three items and whose
`build` template used `for_each`: `indaba plan` printed `build expands into one step per item of the list "items", at most
8, when it is ready`; `indaba run --parallel 2` created `build-alpha`, `build-beta` and `build-gamma`, ran them, completed
`build` and then `ship`, and finished `COMPLETED`; `--max-fan-out 2` failed `build` with the sentence "the list has 3 items
and at most 2 are allowed"; `INDABA_MAX_FAN_OUT=3` completed; and `indaba watch --plain` listed the instances after the
template.

## Known gaps

- `indaba ui` has no `--parallel` and so no `--max-fan-out`. The runs it starts honour `INDABA_MAX_FAN_OUT` and
  `parallel.max_fan_out`. A flag there would be justified when `indaba ui` gains `--parallel`.
- The verification run used `shell` steps, so no model or agent CLI took part. The expansion does not depend on the
  runner, and the engine tests use a fake runner, but an agent-written list has not been exercised against a live model.
- A cancelled run also leaves an unfinished template `FAILED`, because its instances did not complete.

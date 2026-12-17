# Specification: runs in the work graph (`work-graph-runs`, `WG-4`)

> **Status**: Stage 1 done and reviewed by a two-agent debate (2026-12-17); clarifications proposed. No code.
> **Stage entry**: 1
> **Semver impact**: minor (new records and fields; nothing changed).
> **Epic**: [`work-graph-epic`](../work-graph-epic/spec.md). Needs [`work-graph-index`](../work-graph-index/spec.md).
> Shares its figures with [`telemetry-epic`](../telemetry-epic/spec.md).

---

## 1. The problem

Git does not say which run, agent, cost or decision produced a change, and Indaba does not record which commit a run's
work became.

## 2. User stories

- **US-01.** As a person who uses Indaba, I see for a feature the runs, agents, cost and decisions behind it.
- **US-02.** As a person reading the graph, I tell work done through Indaba from work done without it.

## 3. Acceptance criteria

- [ ] AC-01 When a step in a worktree ends successfully, forked or not and before teardown, Indaba appends to
  `.indaba/graph/landed.jsonl` the run, the step and the blob of every path it changed, deletions included. The blobs
  are computed without running the repository's clean filters. A step in the project directory records the paths that
  differ between its start and end, marked as less certain.
- [ ] AC-02 A recorded step is linked to the first commit, in topological order, that holds the recorded blob for a path.
  A step whose paths match only in part is shown as partly committed with the count, and no other link is guessed.
- [ ] AC-03 Cost is summed per step from the calls of the run, by the same function as the telemetry view. A step is
  counted once even when its work spans several features, where it is shown as shared and not divided. A call with no
  reported cost makes a sum `at least`, and a feature with no linked step has an unknown cost.
- [ ] AC-04 A new ledger entry carries the optional run id that made it, and a run that reuses a ruling records the memo
  key on its span. Older entries are shown with no run.
- [ ] AC-05 Work with no linked run is shown as `without Indaba`, including all history before the first record. The
  first run is marked on the replay slider when `work-graph-replay` exists.
- [ ] AC-06 No prompt text, agent output or secret enters the graph.
- [ ] AC-07 A record file that git tracks is ignored, every record passes a strict schema, a run id passes `isRunId`, and
  a link is recomputed from git before it is shown. The view calls the records local, because a file that came with
  an archive cannot be authenticated.

## 4. Non-goals

- No reconstruction of links for runs made before this feature, and no record of which files an agent read.

## 5. Behaviour on failure

| Situation | Expected behaviour |
| :--- | :--- |
| the record cannot be written | the run continues, and one warning is logged |
| the traces were deleted | the run is listed with an unknown cost |
| a commit was squashed or rewritten so that the content differs | no link is made |

## 6. Security and data handling

The record holds run ids, step ids and paths. It is Indaba's own state and stays in `.indaba/`, which is gitignored, so
it is local to one machine.

## 7. Where it lives

`@indaba/engine`: writing and reading the record. `@indaba/core`: joining it to the model.

## 8. Clarifications (proposed, not yet confirmed)

| # | Question | Proposed answer |
| :--- | :--- | :--- |
| C-01 | Should a run or commit be able to name its feature? | Yes: `indaba run --feature <name>`, stored in the record; `quick` takes it too. |
| C-02 | Should the record be committed so that a team shares it? | No in this slice. |

## Artifacts not written

- `data-model.md`: the record is in `api-surface.md`.
- `events.md`: no span or event is added; the record is a file.
- `research.md`: no dependency is added.
- `plan.md`: written at stage 3.
- `tasks.md`: written at stage 3.

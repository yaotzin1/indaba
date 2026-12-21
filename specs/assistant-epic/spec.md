# Epic: the workflow assistant as the way into Indaba (ASSISTANT-EPIC)

> **Level**: epic. Features below are specs of their own; stories live inside each feature's `spec.md`.
> **Status**: `AE-1` is in progress. The other features are not specified yet.
> **Stage entry**: 1
> **Semver impact**: minor, per feature (below 1.0); each feature classifies its own in `api-surface.md`.
> **Decided by the maintainer, 2026-12-21**: a person opens the TUI or the web view, picks one of the available models,
> Indaba tells it that it is the workflow assistant and gives it documentation written for a model, and the person writes
> what they want to achieve. A quick way lets the person choose several models to discuss and run. The assistant also
> takes a ready workflow, states its limitations, critiques it, advises, and can build a new one from it. Indaba is an AI
> tool and should make full use of that.

---

## 1. The problem

`specs/workflow-assistant` delivered an assistant that changes a workflow which is already open in the web view, with a
model the person first described by hand in `assistant.yml`. A person cannot start from a goal, choose from what is
installed, ask for a critique, use several models, or do any of it in a terminal.

## 2. Features

| Id | Feature (spec) | Delivers | Depends on |
| :--- | :--- | :--- | :--- |
| `AE-0` | delivered: `workflow-assistant` | changes to an open workflow, in the web view | none |
| `AE-1` | [`assistant-model-picker`](../assistant-model-picker/spec.md) | the models found on the machine are offered; a setup command saves the chosen ones | `AE-0` |
| `AE-2` | [`assistant-goal-first`](../assistant-goal-first/spec.md) | a goal with no file: the assistant asks and creates the workflow | `AE-1` |
| `AE-3` | `assistant-review` (not specified) | limitations, critique and advice for a ready workflow, and a new one derived from it | `AE-1` |
| `AE-4` | `assistant-council` (not specified) | several models discuss a goal or a critique, and the person runs the result | `AE-2`, `AE-3`, `quick-run` |
| `AE-5` | `assistant-tui` (not specified) | the same flow in the terminal | `AE-1` |

The council that reviewed `AE-1` asked for the terminal to follow it directly, so `AE-5` is built second. The logic of every
feature stays in `@indaba/engine` and `indaba`, so that the terminal and the web view call the same functions.

## 3. Acceptance criteria

- [ ] AC-01. Every feature of section 2 has its own spec before it is built.
- [ ] AC-02. No feature lets text written by a model become an approval (`workflow-assistant` AC-13 holds for all of them).

## 4. Non-goals

- The assistant does not start a run, save a file or send anything without the person's action.

## 8. Clarifications

- **C-01.** "Several models" means several participants of a debate that Indaba already runs; no second debate engine is built.

## Artifacts not written

- `plan.md`: the order is the table of section 2.
- `tasks.md`: each feature has its own.
- `research.md`: no external fact is relied on.
- `data-model.md`: an epic stores nothing.
- `events.md`: an epic emits nothing.

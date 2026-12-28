# Specification: Inputs when a run is started from Home or the web page (`tui-run-inputs`)

> **Status**: Draft. The maintainer chose C-01 on 2026-12-27, and the rest of section 8 is recommended and awaits confirmation. None of this is implemented.
> **Stage entry**: 1
> **Semver impact**: minor (optional fields in the web contract and the run control; no default changes).
> **Builds on**: [`specs/workflow-inputs`](../workflow-inputs/spec.md) (AC-16, slice 3), [`specs/tui-workflows`](../tui-workflows/spec.md),
> [`specs/run-readiness`](../run-readiness/spec.md).

---

## 1. The problem

A workflow that declares `inputs` runs from `indaba run` and `run --tui`, which ask for them. Started from the terminal
Home, the workflow list or the web page, it fails: neither sends values. The failure also loses its reason. The run
control reports the first non-empty line of the child's error stream, which is the heading `The workflow did not start:`,
and drops the lines under it that name the missing inputs.

## 2. User stories

- **US-01.** As a person on Home or the web page, I am asked for what a workflow needs, and the run starts.
- **US-04.** As the same person, I can change an optional input for one run, and I can keep its default with one key.
- **US-02.** As the same person, a refused answer is explained next to its question, and my other answers are kept.
- **US-03.** As a person whose run did not start, I read why, not only that it did not.

## 3. Acceptance criteria

- [ ] AC-01. A listed workflow that declares inputs carries their descriptions (`describeInputs`).
- [ ] AC-02. Starting it from Home asks for every declared input, one at a time and in declaration order, with the form
  of `run --tui` (the same pure state, `inputs-form.ts`). `Esc` closes the form and nothing starts.
- [ ] AC-03. The web page's Run panel shows one field for every declared input, chosen by type, with its description.
- [ ] AC-11. An input with a default shows that default. On Home, `Enter` on an empty answer keeps it, and for a list
  or a multi-line text an empty first line keeps it. On the web page, a field left untouched keeps it.
- [ ] AC-12. A kept default is not sent with the start request, so the engine applies it as it does for `indaba run`.
- [ ] AC-13. An input without a default still needs an answer. `run --tui` and `indaba run` ask as they do today.
- [ ] AC-04. The start request carries the values. The command line checks them with `resolveInputs`, with the
  workflow's root as the working directory, before it writes the run copy or starts a child.
- [ ] AC-05. A refused value answers `inputs_invalid` with one problem per input. No file is written and no confirmation
  is saved. The screen keeps what was typed.
- [ ] AC-06. The values survive the confirmation and full-access questions of the same start, and are dropped when the
  start ends or is abandoned.
- [ ] AC-07. The child receives the values as `--input name=value`, one argument each, with no shell.
- [ ] AC-08. No typed value is in a log line, an error other than the quoted 80 characters of `workflow-inputs` AC-29,
  the confirmation store or the workflow file.
- [x] AC-09. A start that fails before its trace shows the whole refusal (bounded to 2000 characters, redacted,
  control characters removed), not its first line.
- [ ] AC-10. A workflow without inputs starts exactly as before.

## 4. Non-goals

- Remembering answers between runs, "run again" included.
- A file or folder picker. A path is typed.
- Changing which inputs `indaba run` or `run --tui` ask for.
- Giving an empty value to an input that has a default, because an empty answer keeps the default.
- The ruling channel (`workflow-inputs` T-24): values are collected before the child exists, so it is not needed here.
- Secret inputs.

## 5. Behaviour on failure

| Situation | Expected behaviour |
| :--- | :--- |
| a value breaks its declaration | `inputs_invalid`; the question is asked again |
| the file changed and now asks for another input | `inputs_invalid` naming it; the screen lists the workflow again |
| the form is closed | nothing starts, nothing is written |
| the arguments would exceed the bound of C-03 | refused before the start, in plain words, naming the longest input |
| `@indaba/tui` or `@indaba/server` is older than this feature | the start behaves as today and AC-09 still explains it |

## 6. Security and data handling

Values are untrusted. They are checked in the command line, never trusted because the page or the screen checked them.
They reach no shell (`workflow-inputs` C-02) and no file name. The server keeps its token, body limit and origin checks.
`--input` values are visible in the process list, as they are for `run --tui`.

## 7. Where it lives

| Package | Holds |
| :--- | :--- |
| `@indaba/core` | `WorkflowSummary.inputs?`, `StartRunRequest.inputs?`, the `inputs_invalid` detail |
| `indaba` (CLI) | the check in `run-control`, the `--input` arguments, the whole refusal |
| `@indaba/server` | parsing and bounding `inputs` in the start request |
| `@indaba/tui` | the form step in the start flow (`run-flow.ts`) |
| `@indaba/web` | the fields in the Run panel |

Three slices: (1) AC-09, on the fix track, alone; (2) contract, command line and Home; (3) server and web page.

## 8. Clarifications

Recommended; the maintainer confirms.

- **C-01. Which inputs are asked (chosen by the maintainer).** Home and the web page ask for every declared input and
  keep a default on an empty answer. A person there has no `--input` to type, so this is their only way to change an
  optional value. Rejected: asking only for inputs without a default, which is what `indaba run` does.
- **C-02. Order.** Inputs, then the readiness report, then the confirmations. A person answers what the run is about
  before judging what it needs.
- **C-03. How values reach the child.** `--input` options, as `run --tui` does, with their total bounded at 30000
  characters because of the Windows command-line limit. Rejected for now: a values file under `.indaba/run-inputs`,
  which needs a new option and a sweep.
- **C-04. Where declarations travel.** On the workflow summary, not in the readiness report: readiness is optional and
  never blocks a start, and inputs are required.

## Artifacts not written

- `plan.md`: written after section 8 is confirmed.
- `tasks.md`: written after section 8 is confirmed.
- `data-model.md`: no new record is stored.
- `events.md`: no new event or span; `inputs_resolved` is unchanged.
- `research.md`: the choices and rejected alternatives are in section 8.

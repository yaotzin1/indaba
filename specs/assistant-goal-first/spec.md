# Feature: start from a goal (AE-2)

> **Level**: feature of [ASSISTANT-EPIC](../assistant-epic/spec.md).
> **Status**: built.
> **Stage entry**: 1
> **Semver impact**: minor (new export, new server resource, contract 1.11.0, new button).

## 1. The problem

The web view can only change a workflow that already is a file. A person who knows what they want and has no file finds
no way to create one, and the assistant is below the whole form of an existing workflow.

## 2. Stories

- **AE-2.1.** As a person with a goal, I press **New workflow**, name it, say what I want and get a proposal.
- **AE-2.2.** As a person, nothing appears in my folder until I press Save.

## 3. Acceptance criteria

- [x] AC-01. Where the server edits workflows, the Runs page and the Workflows page offer **New workflow**.
- [x] AC-02. A name is letters, digits, `-` and `_`, starts with a letter or digit, has at most 64 characters and is not a
  device name of Windows. Anything else is refused with that sentence.
- [x] AC-03. The draft is a minimal valid workflow with that name and one placeholder step. No file exists yet, and
  leaving the screen asks first.
- [x] AC-04. On a new draft the assistant, where there is one, is open at the top and asks what the person wants to achieve.
  Everything of the assistant holds unchanged: a model is chosen, the destination confirmed, and high-impact changes
  start unticked.
- [x] AC-05. Save creates `<name>.workflow.ai.yml` in the first served folder. An existing file or link is never written
  over; the draft stays and the person is told.
- [x] AC-06. After the first save the screen is the editor of that file: a further Save checks the version on disk, Run
  works, the assistant keeps its conversation, and a reload opens the file.
- [x] AC-07. On a wide screen the assistant stands beside the form, the graph and the source. The graph canvas can be
  expanded to the window, and beside the assistant where that is open; a button or Escape brings the page back.
- [x] AC-08. From sending to the answer the panel says it is working and for how long; an answer is brought into view, and
  marks the browser tab while the person is elsewhere.
- [x] AC-09. Where the changes without the high-impact ones do not make a workflow by themselves, the panel says so and
  does not offer to accept them alone. (A defect of `workflow-assistant`, found on 2026-12-21.)

## 4. Non-goals

- The terminal view (`AE-5`), templates to choose from, and choosing another folder than the first served one.

## 8. Clarifications

- **C-01.** The file is created on Save and not on the button, so trying the assistant leaves nothing behind.
- **C-02.** The name is asked before the draft, because it is both the workflow's `name` and the file's name.
- **C-03.** The model is told it is a new workflow by a comment in the draft, so the assistant's contract does not change.

## Artifacts not written

- `plan.md`: `tasks.md` is the order of work.
- `research.md`: no external fact is relied on.
- `data-model.md`: the only stored data is a workflow file, whose format does not change.
- `events.md`: no event and no span attribute.

# Feature Specification: an agent of your own for the assistant

> **Status**: built.
> **Track**: feature

The scan offers only programs Indaba knows and can hold back. A person with another agent, such as GitHub Copilot CLI,
had to write the profile file by hand.

## Acceptance Criteria

- [x] AC-01. `indaba settings assistant` offers to add the person's own agent that speaks the Agent Client Protocol: its
  program and its arguments. It is offered also when the scan found nothing.
- [x] AC-02. The program is a name on `PATH` outside the served folders, or a full path to a file; a batch file is refused
  on Windows. The profile holds the full path.
- [x] AC-03. The whole command and what Indaba does not hold back are shown, and nothing is written without a yes.
- [x] AC-04. A found `copilot` is listed with the way to add it.
- [x] AC-05. For Copilot CLI, a warning is shown before the yes in the terminal and before the confirmation in the web
  view: it reads files without asking, also outside the project; requests count against the plan and Indaba shows no
  cost; its ACP support is a public preview.
- [x] AC-06. The warning, and one for OpenCode, says that using it is possible and what is recommended instead; the docs
  say the same. The OpenCode one rests on its documentation and was not tried.

## Clarifications

- **C-01. Is the web view able to add one?** No. A page that can name a program to start is a way to run any program; the
  terminal is where a person does that. A saved profile appears in the web picker.
- **C-02. Is Copilot CLI offered like Claude?** No. Indaba cannot show that it runs without its own tools.

## Tried with GitHub Copilot CLI 1.0.129 (Windows, 2026-12-21)

- Over `copilot --acp` a step answered, and the assistant in the web view returned a valid proposal from a goal.
- At permission level `read`, a request to write a file and to run a command left no file behind: Indaba refused, and
  Copilot ended the turn there.
- It read a file without asking, **also one outside the project folder**. Indaba cannot hold that back.

## Artifacts not written

- `tasks.md`: the change is one question in one command.
- `plan.md`: the change adds no data, event or design of its own to the picker's.
- `research.md`: the change adds no data, event or design of its own to the picker's.
- `data-model.md`: the change adds no data, event or design of its own to the picker's.
- `events.md`: the change adds no data, event or design of its own to the picker's.

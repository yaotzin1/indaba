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

## Clarifications

- **C-01. Is the web view able to add one?** No. A page that can name a program to start is a way to run any program; the
  terminal is where a person does that. A saved profile appears in the web picker.
- **C-02. Is Copilot CLI offered like Claude?** No. Indaba cannot show that it runs without its own tools.

## Not verified

No run against GitHub Copilot CLI was made: it is not installed here. Its `--acp` flag is taken from GitHub's
documentation, which calls the support a public preview.

## Artifacts not written

- `tasks.md`: the change is one question in one command.
- `plan.md`: the change adds no data, event or design of its own to the picker's.
- `research.md`: the change adds no data, event or design of its own to the picker's.
- `data-model.md`: the change adds no data, event or design of its own to the picker's.
- `events.md`: the change adds no data, event or design of its own to the picker's.

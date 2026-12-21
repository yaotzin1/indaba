# Specification: choose the assistant's model from what is on the machine (AE-1)

> **Status**: In progress
> **Stage entry**: 1
> **Semver impact**: minor, with one changed default that is labelled breaking below 1.0 (AC-01).
> **Epic**: [`ASSISTANT-EPIC`](../assistant-epic/spec.md)
> **Amends**: `specs/workflow-assistant` AC-01 and AC-03.

---

## 1. The problem

To use the assistant a person writes `assistant.yml` by hand: they need to know the file, its folder, the kinds, the runner
names and the model names. A person who has `claude` installed and logged in sees only that the assistant is off.

## 2. User stories

- **AE-1.1.** As a person opening the assistant, I see the models that can be used on this machine, pick one and start.
- **AE-1.2.** As a person who has an agent that cannot be used, I see that it was found and why it is not offered.
- **AE-1.3.** As a person, I run one command that lists what was found, lets me choose what to turn on, and saves it.

## 3. Acceptance criteria

- [x] AC-01. The web panel offers, next to the profiles of `assistant.yml`, the choices Indaba detects. None is preselected,
  and nothing is started or sent before the person picks one and confirms where the content goes. (Changed default: before
  this, the assistant was off without a profile.)
- [x] AC-02. Detection only looks for files and for the presence of environment variables. It runs no program, makes no
  network call and never reads or repeats the value of a key.
- [x] AC-03. A program is looked for only in the folders `PATH` writes in full and that lie outside every served root, and
  the model is started with a `PATH` that holds no folder of a served project, a profile of the file included.
- [x] AC-04. Offered: the `claude` program through the `claude-code` runner; the `agy` program through the `antigravity`
  runner; `openrouter` when `OPENROUTER_API_KEY` is set;
  each endpoint configured with `INDABA_OPENAI_COMPAT_<NAME>_BASE_URL`.
- [x] AC-05. Listed as found and not offered, with the reason: `gemini`, `opencode` and `codex`, because Indaba cannot
  show that they run without their own tools; and a `claude` or `agy` that exists only as a `.cmd` or `.bat` file, which Indaba
  cannot start. An agent is never offered through a preset that downloads with `npx`.
- [x] AC-06. The model is the tool's own default unless the person types a name. A service with no default model needs one.
  A name is at most 128 characters of letters, digits, `.`, `_`, `-`, `:`, `/` and `@`, and does not start with `-`.
- [x] AC-07. The page sends the id of a choice the server listed and, optionally, a model name. It never sends a runner, a
  command or an agent. An id that detection does not list at that moment is refused.
- [x] AC-08. Changing the choice or the model name asks for the confirmation again.
- [x] AC-09. `indaba settings assistant` prints what was found. On a terminal it asks which choices to turn on, asks for a
  model where one is needed, shows where the content of each goes, asks for confirmation and writes them to the person's
  `assistant.yml`. Profiles and comments already in the file are kept, a choice that is already there is not written
  twice, and a file with problems is left unchanged. Without a terminal, or with `--plain`, it only prints.

## 4. Non-goals

- Model lists are not queried from a tool or a service.
- The terminal panel of the assistant is `AE-5`.
- `gemini`, `opencode` and `codex` are not made usable here; each needs its own proof of a call without tools.

## 5. Behaviour on failure

| Situation | Expected behaviour |
| :--- | :--- |
| nothing is found and there is no profile | the panel says the assistant is off and how to turn it on |
| the program disappears between listing and starting | the start is refused as an unknown profile |
| the chosen program is not logged in | the call fails as in `workflow-assistant` AC-16 |
| `assistant.yml` has problems | the problems are shown; detected choices are still offered; the command writes nothing |
| the command's input ends before the confirmation | nothing is written |

## 6. Security and data handling

`PATH`, the model name, the ids sent by the page and `assistant.yml` are untrusted. A downloaded project cannot plant a
program (AC-03) or add a choice (the choices come from the machine, never from a project). The model name reaches a process
as one argument of an argument array, and AC-06 keeps it from being read as an option. A key is checked only for presence.
The risk that remains: a person can confirm a destination without reading it, as with a profile they wrote.

## 7. Where it lives

- `@indaba/core`: the shapes of a detected choice on the web contract.
- `@indaba/engine`: the pure list of choices from what was found, the model name check, and adding profiles to the text of
  the file.
- `indaba`: looking on `PATH` and at the environment, the control, and `indaba settings assistant`.
- `@indaba/web`: the choices, the reasons, the model field.

## 8. Clarifications

Decided on 2026-12-21 by a council run with Indaba (`security_reviewer` and `product_designer` on `claude-code`,
`engineer` on `antigravity`; agreement in two rounds), and by the maintainer, who asked for a person in the loop through a
configuration command.

- **C-01.** Detected choices are offered for the session only. They are saved only by the command of AC-09.
- **C-02.** `claude` and `agy` are the local agents offered. The council first offered `claude` only; the maintainer asked
  for `agy`, which they use, to be offered and used.
- **C-04.** A call without tools of `agy` passes deny rules through `--settings`, for that run only. Observed with 1.6.1
  on Windows: reading a file, writing a file and running a command were refused, in a subagent too; `search_web` ran under
  every rule tried, so the confirmation says that it can search the web. This is an exception to AC-10 of
  `workflow-assistant`. No MCP tool and no browser action was seen to be called, so the rules for MCP and `execute_url` are not verified.
- **C-03.** The command is `indaba settings assistant`, next to the existing `indaba settings`.

## Artifacts not written

- `plan.md`: `tasks.md` is the order of work.
- `research.md`: no external fact is relied on.
- `data-model.md`: the only stored data is the existing profiles file.
- `events.md`: no event and no new span attribute.

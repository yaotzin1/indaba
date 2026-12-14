# Specification: quick run (Indaba without writing a workflow file)

> **Status**: Implemented, slices 1 to 3, and tried once with the real agents (T-16). C-01 to C-12 confirmed (section 8).
> Slice 4 (AC-18, AC-19; C-13, C-14) added 2026-12-12
> **Stage entry**: 6
> **Semver impact**: minor, with a **breaking** change to what a level on a debate step does (api-surface.md)
> **Builds on**: [`specs/workflow-engine`](../workflow-engine/spec.md) (the steps and the debate),
> [`specs/debate-arbiter`](../debate-arbiter/spec.md) (the person's ruling),
> [`specs/agent-permissions`](../agent-permissions/spec.md) (what agents may do),
> [`specs/run-readiness`](../run-readiness/spec.md) and [`specs/plan-explain`](../plan-explain/spec.md) (what is shown before a run).

---

## 1. The problem

To ask Indaba for anything, a person first writes a workflow file: a version, a name, roles, steps and their fields. For
a one-off task, or for putting one question to two models, that is far more work than the task, and a person who is not a
developer stops there.

Asked for by the maintainer on 2026-11-29: a way to run Indaba without creating a large workflow file, choosing the
model for that run.

An example from the project's own use: to have two agents rule on six open decisions of two draft specifications, a
file of about 40 lines had to be written. Most of it was not about the question: roles, a step, and instructions that
every such debate needs (what agreement means, how to answer first, not to change files).

## 2. User stories

- **US-01.** As a person, I give a goal and an agent on the command line and it runs.
- **US-02.** As a person, I name two agents with their models and the same goal, and they debate it.
- **US-03.** As a person, before anything is sent I see what will run, with which models, and what the agents may do.
- **US-04.** As a person, a quick run is watched, traced and costed like any other run.
- **US-05.** As a person whose quick run was useful, I keep it as a workflow file that I can edit.

## 3. Acceptance criteria

- [ ] AC-01 A quick run needs a goal and at least one agent, written as `<runner>` or `<runner>:<model>`, split at the
  first `:`. No workflow file is read or required.
- [ ] AC-02 One agent runs the goal once. Two or more agents debate it, with the rules of a debate step.
- [ ] AC-03 Indaba never picks an agent or a model for the person: with none named, nothing starts (C-02).
- [ ] AC-04 A quick run is an ordinary workflow built in memory: the same engine, validation, guards, readiness report,
  trace, cost, `watch` and `--tui`. Nothing is available to it that a file cannot say.
- [ ] AC-05 Unless the person says otherwise, the agents may read and not change the project (C-03).
- [ ] AC-06 The person can see the run's plan without starting it.
- [ ] AC-07 The person can save what a quick run would execute as a workflow file; it validates, and running it does the
  same thing. An existing file is not overwritten.
- [ ] AC-08 A goal can be read from a file inside the project, for a text too long for a command line.
- [ ] AC-09 A missing goal, an unknown runner, a runner that cannot hold the asked level, the `acp` runner (it needs an
  agent name that `<runner>:<model>` cannot say), or a `shell` agent: a usage error (exit 2) before anything starts.
- [ ] AC-10 The person writes only the question. For a debate, Indaba adds what every debate needs to reach an end:
  agreement means accepting the others' answer, not approving the work; and in the first reply each agent gives its own
  answer. The preview (AC-06) shows the full text that will be sent.
- [ ] AC-11 `--file <path>`, repeatable, names files inside the project that every agent is told to read first. A missing
  one is refused before anything starts.
- [ ] AC-12 The preview names the folder and, in a git repository, the commit the agents will read, and says when there
  are uncommitted changes, so nobody discovers afterwards that an old copy was discussed.
- [ ] AC-13 After a debate, the run prints where the transcript is, and a later quick run does not overwrite it.
- [ ] AC-14 A level written on a debate step holds every participant to it: it reaches their runners, and a runner that
  cannot hold it is refused before anything starts (C-03).
- [ ] AC-15 A step at `read` fails only for what changed during it, so earlier uncommitted changes do not fail it.
  Where there is no git repository, the run says before it starts that nothing checks the result (C-09).
- [ ] AC-16 Changing files is asked for explicitly, for one agent only, and names what may be changed (C-11).
- [ ] AC-17 A debate participant that was refused a permission and gave no reply fails with a fixed reason; what it
  printed is not taken as its answer. A reply that begins with a reply keyword is an answer, and so is any reply on the
  standard output when only the error output holds the refusal. Not at `full` (C-12).
- [ ] AC-18 A quick run with one agent prints what the agent writes to its output, as it streams, without any option
  (C-13). A debate is unchanged: it prints the step states and where the transcript is, not what the agents write.
- [ ] AC-19 A credential in streamed output is shown as `[redacted]`, also when it arrives split across chunks. This
  holds for every streamed output `run` and `quick` print as lines (C-14). Since 2026-12-14 the engine redacts the
  stream itself (`specs/logging`, AC-26), so the dashboard of `--tui` is covered too.

## 4. Non-goals

- More than one step: no dependencies, retries or gates. A person who needs them saves the file and edits it.
- Writing a workflow from a description in words. [`specs/workflow-assistant`](../workflow-assistant/spec.md) specifies a
  model that fills in the draft open in the editor of the web view; it neither creates a file nor runs one. The file that
  AC-07 saves is built from the options alone, without a model (C-08).
- A guided sequence of questions that builds a workflow: not part of this feature.
- Shell commands.
- A screen for quick runs in the terminal UI or the web view. A later feature that builds on this one.
- Choosing, listing or checking model names.
- Changing the model of a role in an existing workflow file (C-05).

## 5. Behaviour on failure

| Situation | Expected behaviour |
| :--- | :--- |
| the runner exits non-zero | the run fails as the same single step of a file would |
| the debate ends without agreement | the run ends as that debate step would (`escalated`) |
| the timeout elapses, or the run is cancelled | unchanged |
| the options are incomplete or wrong | exit 2, nothing starts |

## 6. Security and data handling

The goal and the model names come from the person running Indaba. The goal is data: it reaches an agent as one argument
or one JSON value and never a shell, and the `shell` runner is not accepted. A quick run asks for no more than a file
could ask; full access needs the same acknowledgement.

## 7. Where it lives

Building the workflow from the options is a pure function in `@indaba/core`, so another front end can offer the same.
`indaba` owns the command and the options.

## 8. Clarifications

C-01 to C-08: **confirmed by the maintainer on 2026-11-29** as recommended. C-09 to C-11, found while planning:
**confirmed on 2026-11-30**, each with the note written under it.

- **C-01. The command.** Recommended: a command of its own, so `run <file>` keeps its meaning:

  ```bash
  indaba quick "Is plan.md ready to build?" \
    --agent antigravity:gemini-4-hydrogen-high \
    --agent antigravity:gemini-3.8-flash-high
  ```

- **C-02. Defaults.** Recommended: `--agent` is required in the first version. A default set in `indaba.config` can follow.
- **C-03. What agents may do.** `read` by default, `--permissions edit` to allow changes. The participants of a debate
  receive no permission level today; this feature gives them the level written on the debate step, so that `read` is true
  for a debate. Role and `defaults` blocks are still not inherited by a debate.
- **C-04. Shapes.** Recommended: one agent or a debate only, nothing like "build, then review" yet.
- **C-05. `--model <role>=<model>` on `indaba run`.** Chosen on 2026-11-29 before "quick run" was explained. Recommended:
  a separate, later feature.
- **C-06. A debate without agreement.** Recommended: the person rules on it at the terminal (the `human` arbiter), and
  with no terminal the run ends `escalated`.
- **C-07. Rounds.** A debate has up to four rounds today. Recommended: no option to change that here.
- **C-08. A file from words.** Should a person be able to describe a workflow and get a file from it on the command
  line? Recommended: not in this feature. `workflow-assistant` owns turning words into a workflow; a command-line form of
  it would be its own addition there, using the same checks on what a model proposes.
- **C-09. How `read` is checked.** Confirmed for now; to be looked at again once the behaviour has been seen in use or
  users report on it. The check added to a `read` step looks at the whole `git status`, so it fails
  after the run in a project that already had uncommitted changes, and in a folder without git. Recommended: judge the
  step by what changed during it, for every workflow, and without git rely on the runner's read mode and say so. The
  alternatives: refuse a quick run unless the git repository is clean, which keeps the check as it is but excludes work in
  progress; or run in a worktree of the last commit, where the agents do not see uncommitted work. Neither is done.
- **C-10. Runners that pass no model on.** Confirmed: `openclaw` works without a model and is refused with one; `acp` is
  refused in a quick run, because it also needs the name of an agent, which `<runner>:<model>` cannot say. No
  workaround is built for either: a quick run offers only what the runners have in common, so that it adds no area of
  its own to maintain.
  **Revised by the maintainer on 2026-12-04**, after `specs/acp-model-choice` made `openclaw` and `acp` pass a model on
  (or stop before the prompt when the agent cannot take it): `openclaw:<model>` is accepted like any runner, and the
  marker of a runner that passes no model on (`ModelIgnoring`, T-08) is dropped. `acp` is still refused in a quick run,
  for the agent name it needs.
- **C-11. Changing files.** Confirmed: changing files is controlled and agreed by the person. `--permissions edit`
  needs `--write <glob>`; `edit` and `full` are for one agent only, and a debate always reads; `full` needs the same
  acknowledgement as in a file.
- **C-12. An agent that is refused in a debate.** Confirmed on 2026-11-30, after a run in which `antigravity` at `read`
  was refused a shell command and printed only that: the participant fails with the reason. The other option,
  refusing `read` for such a runner before the start, was not taken: it would also refuse a person whose settings allow
  the command. Indaba changes no agent's settings.
- **C-13. The reply.** Confirmed on 2026-12-12: with one agent, stream the agent's output by default, as `-vv` does but
  without the cost lines. A runner that writes progress text to its output shows it too; nothing is filtered out. A
  debate is not covered. The other option, printing only the final reply, was not taken: it needs a new engine option
  and shows nothing while the agent works.
- **C-14. Redaction of streamed output.** Found on 2026-12-12 while planning: streamed output was printed as it came,
  although `docs/getting-started.md` says credentials are replaced in what Indaba prints. Output is now redacted before
  it is printed, so it appears a line at a time.

## Found while specifying

A role's `model` was not passed on by the `acp` and `openclaw` runners, although `docs/workflow-format.md` says it is
passed to the runner. Fixed by `specs/acp-model-choice` (2026-12-04); see the note under C-10.

## Artifacts not written

- `data-model.md`: no workflow field is added.
- `research.md`: no external fact is relied on.
- `events.md`: no event and no attribute name is added (api-surface.md).

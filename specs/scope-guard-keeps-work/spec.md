# Specification: agents know their scope, and rejected work is kept (`scope-guard-keeps-work`)

> **Status**: Draft (2026-12-18); the design is agreed, the plan is not written and there is no code.
> **Stage entry**: 1
> **Semver impact**: major, a minor below 1.0, because the prompt of a step with a write scope changes.

---

## 1. The problem

A step with `permissions.fs.write` is checked after it has run, and the agent is never told which folders it may
change. When it changes something else, the step fails and the run's worktree is removed, so everything the run built
is gone. In one day of real use this happened three times and lost agent calls reported at several dollars.

## 2. User stories

- **US-01.** As a workflow author, I know that my agent is told its write scope before it starts.
- **US-02.** As a person whose run failed, I find the changes it made and apply what I want of them.

## 3. Acceptance criteria

**The agent is told its limits**

- [ ] AC-01 The prompt of an agent step with an effective `diff_within_scope` guard names the allowed patterns and says
  that a change outside them fails the step. A step that may change nothing is told so.
- [ ] AC-02 The same text is added to the intent prompt and to each participant's prompt of a debate. It is not added to
  the debate topic, so it does not change what a debate is remembered by.
- [ ] AC-03 A step with no write scope gets the prompt it gets today.

**Rejected work is kept**

- [ ] AC-04 Before Indaba removes a fork or a worktree, or restores anything, it saves the changes a failed step made as
  a patch under `.indaba/artifacts/<task-id>/rejected/`, one for each attempt. This covers a failed guard, a failed
  gate, a timeout, an escalation, a cancelled run and the forks of steps that run at the same time.
- [ ] AC-05 Each patch applies on its own to the state the run started from.
- [ ] AC-06 Indaba never deletes a saved patch by itself.
- [ ] AC-07 The failure message and the summary of the run name each patch and how to apply it.
- [ ] AC-08 A patch that cannot be written leaves a warning, and the run ends with its own status.
- [ ] AC-09 A step that fails again because of files an earlier attempt left outside the scope says so, naming them.

**Only the step's own changes are rolled back**

- [ ] AC-10 Restoring files and rolling back branches and tags are separate actions.
- [ ] AC-11 A branch or tag is rolled back only when the step touched it: the branch checked out in the step's worktree,
  a branch or tag that now points to a commit the step made, one that was deleted, or one moved backwards or sideways
  while not checked out elsewhere. Any other change, such as a branch a person creates while a run is going, is left
  as it is. This narrows AC-12 of `specs/host-process-containment`.

**Advice before a run**

- [ ] AC-12 `indaba validate` and `plan` warn when a `diff_within_scope` guard is on a step that works in the project
  directory, where the uncommitted changes of the person also count.

## 4. Non-goals

- The guard does not become more lenient.
- No automatic applying of a saved patch.

## 5. Behaviour on failure

Saving is best effort and never changes the result of the run.

## 6. Security and data handling

A patch is made of files an agent wrote and can hold secrets. It stays on the computer and is never put in a trace, a
log or a prompt. Its file is readable by its owner only where the system supports that, and the folder gets a
`.gitignore` holding `*`. The path is built from ids Indaba made, is confined to the project and is refused when a
part of it is a symbolic link. The diff is made without external diff drivers or text conversion filters and with fixed
path prefixes, so that the configuration of a repository runs no program and the patch always applies the same way.

## 7. Where it lives

`@indaba/engine`: the prompts, the saving of patches, the restore and the rollback. `indaba`: the messages.

## 8. Clarifications (answered on 2026-12-18)

| # | Question | Answer |
| :--- | :--- | :--- |
| C-01 | Save only after a guard, or after every unfinished run | After every unfinished run that changed something. |
| C-02 | How long saved patches are kept | Until the person deletes them. |
| C-03 | A retry fails again while the stray files remain | The message names the files (AC-09). |
| C-04 | How a person's change to a branch is told from the step's | By the rule of AC-11. |

## Artifacts not written

- `plan.md`: it follows the clarifications.
- `tasks.md`: it follows the plan.
- `data-model.md`: no new data shape beyond a patch file.
- `events.md`: whether a span attribute names the patch is decided in the plan.
- `research.md`: no dependency is added.

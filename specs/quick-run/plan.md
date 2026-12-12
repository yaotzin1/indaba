# Plan: quick run

> Stage 3, with the analysis of stage 5. C-01 to C-08 confirmed on 2026-11-29, C-09 to C-11 on 2026-11-30. Section 3
> was extended on 2026-11-30, before its code was written, with what a reading of the engine added.

## 1. Shape

A quick run is a workflow text built from the options, parsed by the real parser and run by the real command path.
Nothing runs that a file could not say, and `--save` writes the very text that runs.

```
options ──▶ quickWorkflow (core, pure) ──▶ document ──▶ quickWorkflowText (engine) ──▶ parser ──▶ the run path of `run`
                                                                    └──▶ --save <file>
```

## 2. What is built

| Slice | Package | Change |
| :--- | :--- | :--- |
| 1. Read means read | `@indaba/engine`, `@indaba/core` | a level written on a debate step reaches every participant, is checked against their runners and is recorded (C-03); a step at `read` is judged by what it changed (C-09); a participant that was refused and gave no reply fails (C-12) |
| 2. The builder | `@indaba/core`, `@indaba/engine` | `quickWorkflow` and `quickWorkflowText` (the marker of C-10 was dropped on 2026-12-04) |
| 3. The command | `indaba` | `indaba quick`, the preview, `--save`, the documents |

Each slice is one pull request that leaves `main` working. Slice 1 changes behaviour of existing files and says so.

## 3. Slice 1: read means read

**The level of a debate.** Today the participants receive no permission level. After this slice, a `permissions.level`
written **on the debate step** is passed to every participant's runner, as for an agent step. A role's block and
`defaults` are still not inherited by a debate (`agent-permissions` AC-19 keeps that). `validate`, `plan` and the start
of a run refuse a level that a runner of any participant cannot hold; `plan --explain` shows the level. At `full` the
step joins the list that needs the acknowledgement.

**What `read` checks.** Today the guard added to a `read` step reads `git status` for the whole working directory, so a
change that was there before the step fails it, after the agents were paid for. With C-09 as recommended, the engine
takes a fingerprint of the working tree before the step (the tracked changes and the contents of untracked files) and
fails the step only when it differs afterwards. Ignored files stay unseen, as today. The `Guard` interface does not
change: the comparison is the engine's, and a guard an author declares behaves as today.

**What the fingerprint holds.** The commit and branch checked out, what is staged, and for each path `git status`
lists: its state and a hash of its content (a symbolic link: its target; a nested repository or submodule: its branch,
commit, staged entries and the files it does not ignore, asked of git with commands that only list, so nothing it
configures is run). Git is always started in the step's working directory. A file reached through a link that leads out
of the project is not read. A file name that is not UTF-8 fails the step, because a change to it could not be seen.
Ignored files and the step's `.indaba/` stay unseen. At most 256 MiB are hashed for one fingerprint; a file beyond that
is compared by size and by the times it was last changed. A later comparison reads each file the way the first one did,
so the bound cannot make an unchanged file differ.

**When it is taken.** Before each attempt of the step, after its input artifacts are staged. Any change during the step
counts, whoever made it: an editor open beside the run counts too. Three cases follow from judging only what changed:

- A step that failed this check and is run again (an `on_failure` retry) is still held to each change that is as the
  failed attempt left it, so a retry cannot accept it. A path changed again since (an earlier step run again rewrote it,
  a person did, or the step has a new worktree) is judged from what it is then.
- The decision ledger is written by the engine while a debate step runs. That write is not the step's change, unless the
  ledger had already changed before the engine wrote it.
- A runner's refusal that "did nothing" is judged by the same fingerprint at `read`; without a repository a recognised
  refusal at `read` with no declared output fails the step, as it does in one where the step changed nothing.

**A repository that cannot be read** fails the step before any agent is called.

**Without git.** There is nothing to take a fingerprint of: no `.git` in the folder or above it. The step then relies on
the runner's own read mode, and `plan` and the start of the run say that nothing checks the result.

## 4. Slice 2: the builder

- `parseQuickAgent` splits at the first `:`, so `openrouter:anthropic/claude-3.7-sonnet:thinking` keeps its model whole.
- Roles are named `agent1`, `agent2`, ... in the order given; the first is the step's role, the rest `consensus_with`.
- One agent: an agent step. Several: `consensus_with`, `decision_type: consensus`, `arbiter: human` (C-06).
- The goal of a debate is the person's text followed by a fixed instruction: agreement means accepting the others'
  answer, not approving the work; in the first reply give your own answer; do not change files.
- `--file` entries become `input_artifacts`.
- `permissions.level` is written on the step (C-03, C-11).
- The step id is passed in. `indaba` makes it unique for each run, so a transcript is never overwritten (AC-13); the
  saved file uses the same id.
- The builder returns structured problems, never English. All of them, in this order: `no_goal`, `no_agent`, then for
  each agent in order `bad_agent`, `shell_agent` or `acp_agent`, then `reference` for the goal and each file, then
  `bad_timeout` (not a whole number from 1 to 86400), then the level rules: `debate_must_read` (several agents and a level other than `read`), `write_needed` (`edit` with no `--write`),
  `write_refused` (`--write` at any other level).
- An agent is `<runner>` or `<runner>:<model>`, split at the first `:`. `bad_agent` (with the text as written): an empty
  runner or model, a runner or model with whitespace, a control character (C0 or C1), a format character such as a
  direction override, or a separator, or one that starts with `-`. The step id is the caller's: the command makes it. Whether the
  runner exists is the command's question (it has the registry); `shell` and `acp` are refused here, by name.
- A goal that is only whitespace is `no_goal`. The goal is written as given; it is not trimmed.
- The document (keys in this order; `quickWorkflowText` puts `version` first, as the engine owns it): `name: quick`, `roles` (`agent1` ... each with `runner` and, when given,
  `model`), and one step: `id`, `role: agent1`, `goal`, then `input_artifacts` when files were named, `permissions` with
  `level` (and `fs.write` at `edit`), `timeout_seconds` when given, and for a debate `consensus_with`,
  `decision_type: consensus`, `arbiter: human`.
- The debate goal is the person's text, a blank line, and `QUICK_DEBATE_INSTRUCTION`:
  `How to take part: in your first reply, give your own answer to the question above. To agree is to accept the other
  participants' answer as your own, not to approve of their work. Do not change any file.`
- `quickWorkflowText` builds the text with `WorkflowDocument`, never by joining strings, and its result parses back to
  the same document (tested with goals and models that hold quotes, colons, `#`, newlines and YAML keywords).

## 5. Slice 3: the command

- `indaba quick` reuses the path of `run`: readiness, the permission gate, the confirmation for `full`, tracing, `watch`.
- The preview (`--plan`, and printed before a start) shows the plan with the explanation, the full goal text, the models,
  the folder, the commit and whether there are uncommitted changes (AC-12).
- `--tui` (revised on 2026-12-04, before its code was written): the parent writes the very text it built to
  `.indaba/quick/<step id>.workflow.ai.yml` in the project and starts the dashboard's `run` child on that file, with the
  options a run shares. The child therefore runs exactly the text the preview showed, with the same step id, and the
  dashboard needs no command of its own. Without `--tui` nothing is written: the text is parsed in memory.
- The step id is `quick_` and eight hexadecimal characters from the id source, so a transcript is never overwritten.
- Usage errors (exit 2, nothing starts): the builder's problems, an unknown runner, a level a runner cannot hold, a goal
  file or `--file` outside the project or missing, `--save` outside the project or onto an existing file, both a goal and
  `--goal-file`, an option `run` has but a quick run does not (`--parallel`, `--task-id`, `--input`, `--input-file`).
- The run itself goes through the same functions as `run`: inputs (none), the permission gate, the readiness report,
  the engine, the exit code. After a debate it prints the transcript's path.
- Documents: `README.md`, `docs/getting-started.md`, `docs/workflow-format.md` (the level of a debate, the `read` check),
  both playbooks, `CHANGELOG.md`.

## 6. Analysis (stage 5)

| Question | Answer |
| :--- | :--- |
| A published signature broken? | No export is removed or changed. Behaviour changes: a level written on a debate step now applies, so a file that wrote `read` there for a runner that cannot hold it (`codex`, `cursor`, `opencode`) is refused. Breaking, a minor below 1.0, labelled. A `read` step in a tree with earlier changes now passes |
| `node:` or I/O in core? | No. `quickWorkflow` is pure; the step id is injected |
| New dependency? | None |
| Content of the project read by the fingerprint? | Hashed in memory; only path names appear, in the failure message, as for the scope guard. Inside a nested repository git only lists, and the fingerprint's commands switch `core.fsmonitor` off |
| Untrusted data to a shell, path, URL or log? | The goal and model are written into YAML through `WorkflowDocument`, never by string joining. A goal or path holding `${{` is refused: the format has no escape, and it would be read as a reference. `--file` and `--save` are confined to the project; `--save` refuses an existing file. A model that starts with `-` is refused, so an agent program cannot read it as an option |
| Clock, randomness, environment in decisions? | The id comes from the injected id source |
| Unbounded loop or buffer? | The debate keeps its four rounds. The goal file has the size limit of a workflow file. The fingerprint hashes at most 256 MiB, in chunks, and reads nothing through a link out of the project. The number of files it lists is not bounded: it is what git does not ignore |

## 7. To verify while building

- That `claude-code` and `antigravity` in their read (plan) mode answer a debate prompt with the reply keyword. Only a run
  with the real programs shows it; it costs the maintainer's quota. Run on 2026-11-30: `claude-code` does; `antigravity`
  does not, because plan mode refuses a shell command it asks for. Such a participant now fails with the reason (C-12).
- A ruling in a quick debate is written to the decision ledger like any ruling. With a unique step id it is not reused.

## Slice 4: the reply is printed (AC-18, AC-19)

- `quick` asks the run path to stream output when one agent is named. `--plan` starts nothing and `--tui` shows output
  in the dashboard, so neither changes. `@indaba/core`, `@indaba/engine` and the runners are not touched.
- The printer of streamed output applies the terminal filter first, one per step, then holds text until a line ends and
  redacts it: dropping a control sequence after redaction would join a credential again. A private key block is held until
  it ends. What a step has left is printed when its call's span ends, when it changes state, or when the run ends or
  throws. A line longer than 64 KiB is printed up to a word boundary at least 4 KiB before its end, so the buffer is
  bounded and a credential on the cut is still seen whole; a line with no such boundary is redacted whole and cut.


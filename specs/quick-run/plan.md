# Plan: quick run

> Stage 3, with the analysis of stage 5. Written for C-01 to C-08 as confirmed on 2026-11-29 and for the **recommended**
> answers of C-09 to C-11, which are open. A different answer to one of them changes the parts marked with it.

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
| 1. Read means read | `@indaba/engine`, `@indaba/core` | a level written on a debate step reaches every participant, is checked against their runners and is recorded (C-03); a step at `read` is judged by what it changed (C-09) |
| 2. The builder | `@indaba/core`, `@indaba/engine`, `@indaba/runners` | `quickWorkflow`, `quickWorkflowText`, and the marker a runner sets when it passes no model on (C-10) |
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

**Without git.** There is nothing to take a fingerprint of. The step then relies on the runner's own read mode, and
`plan` and the start of the run say that nothing checks the result.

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
- The builder returns structured problems, never English.

## 5. Slice 3: the command

- `indaba quick` reuses the path of `run`: readiness, the permission gate, the confirmation for `full`, tracing, `watch`.
- The preview (`--plan`, and printed before a start) shows the plan with the explanation, the full goal text, the models,
  the folder, the commit and whether there are uncommitted changes (AC-12).
- `--tui` starts a child with the same arguments. The dashboard starts `run` today, so it has to start the command it was
  asked from; the child must get the same step id as its parent.
- Documents: `README.md`, `docs/getting-started.md`, `docs/workflow-format.md` (the level of a debate, the `read` check),
  both playbooks, `CHANGELOG.md`.

## 6. Analysis (stage 5)

| Question | Answer |
| :--- | :--- |
| A published signature broken? | No export is removed or changed. Behaviour changes: a level written on a debate step now applies, so a file that wrote `read` there for a runner that cannot hold it (`codex`, `cursor`, `opencode`) is refused. Breaking, a minor below 1.0, labelled. A `read` step in a tree with earlier changes now passes |
| `node:` or I/O in core? | No. `quickWorkflow` is pure; the step id is injected |
| New dependency? | None |
| Untrusted data to a shell, path, URL or log? | The goal and model are written into YAML through `WorkflowDocument`, never by string joining. A goal or path holding `${{` is refused: the format has no escape, and it would be read as a reference. `--file` and `--save` are confined to the project; `--save` refuses an existing file. A model that starts with `-` is refused, so an agent program cannot read it as an option |
| Clock, randomness, environment in decisions? | The id comes from the injected id source |
| Unbounded loop or buffer? | The debate keeps its four rounds. The goal file has the size limit of a workflow file. The fingerprint reads untracked files: it needs a bound, set in slice 1 |

## 7. To verify while building

- That `claude-code` and `antigravity` in their read (plan) mode answer a debate prompt with the reply keyword. Only a run
  with the real programs shows it; it costs the maintainer's quota.
- A ruling in a quick debate is written to the decision ledger like any ruling. With a unique step id it is not reused.

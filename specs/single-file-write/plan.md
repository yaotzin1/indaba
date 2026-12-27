# Plan: a step that writes one file from a text-only model

## Approach

The work is split into four slices, and each slice ends with its own tests.

| Slice | Package | Content |
| :--- | :--- | :--- |
| 1 | `@indaba/core` | `WriteFileSpec`, `TaskPacket` with its validation, `parseFileReply`, the byte-bounded failure tail, `RunResult.truncated` |
| 2 | `@indaba/runners` | the OpenAI-compatible runner reads `finish_reason` and marks a cut-off reply; wrappers keep the mark |
| 3 | `@indaba/engine` | parsing and validation, packet reading, path checks, the atomic writer, the executor branch, AC-10 in the retry reset, span attributes |
| 4 | `indaba` and documents | `plan --explain`, the editor schema, `docs/workflow-format.md`, an example, `CHANGELOG.md`, `DEPENDENCY_MAP.md` |

## Decisions

- The writer lives in its own engine module, so that the step executor only chooses the branch.
- Hashing and file access stay in the engine, because the core imports no `node:` module.
- A new file is created with `link` from a temporary file, and an existing file is replaced with `rename`.
- The checks before the write run again after the model call, since the call can take minutes.
- A packet whose prompt the redactor would change is refused before the call.
- The writing step keeps the upstream test failure across its own format retries, because the recompiled packet holds
  the failed code but not the reason it failed.

## Risks

| Risk | Handling |
| :--- | :--- |
| a chain or wrapper runner drops `truncated` | a test goes through every wrapper |
| a resumed run loses the forwarded failure | a test resumes a run between the packet step and the writing step |
| the file changes between the last hash check and `rename` | the window is small and documented; `write_file` steps follow the existing parallel-step rules |
| a local server reports no `finish_reason` | the closing marker still has to be present, so a cut-off reply fails as `format_error` |
| the test step runs model-written code on the host | the documents say so and recommend `git_worktree`; containment is a separate feature |

## Autonomous planning (a later feature)

A person who wants full autonomy needs a planner model to produce the task list, and Indaba has to turn each task into
the three steps of compile, write and test. The `for_each` expander adds one step per item and its instances do not
depend on each other, so it cannot express this. The `GraphExpander` extension point can return several steps. A later
specification has to decide how task dependencies are declared, how the instance cap counts, and whether retries inside
expanded steps work unchanged. The planner supplies data only. Commands, permissions and waivers stay with the workflow.

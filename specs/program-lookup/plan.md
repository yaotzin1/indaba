# Plan: which program a name means

> Stage 3, with the analysis of stage 5. The lookup was first built as a fix on 2026-11-30; C-01 to C-03 made the change
> one a consumer notices, so it moved to the `feature` track the same day and these documents were written then, before
> the code of C-01 to C-03.

## Modules touched

| File | Change |
| :--- | :--- |
| `engine/src/workspace/program.ts` (new) | the lookup and what counts as the project |
| `engine/src/workspace/git.ts` | starts the git found |
| `engine/src/readiness/probe.ts` | counts the same folders |
| `runners/src/program.ts` (new) | the lookup, the programs of Windows, a `PATH` without the project |
| `runners/src/process.ts`, `streaming-process.ts` | start the program found, under the name as written |
| `runners/src/acp-runner.ts` | the empty folder of an `npx` preset |
| `runners/src/env.ts` | passes the variable on |
| `runners/src/process-runner.ts`, `shell-runner.ts` | narrow an agent's `PATH`; a `shell` step keeps it |
| `cli/src/windows-program.ts` (new), `run-child.ts`, `open-browser.ts`, `bin.ts` | the programs of Windows by full path; the browser opener elsewhere starts in `/` |

## Where the behaviour lives

Infrastructure: it reads the file system. The core is untouched.

## Trade-offs taken

- The lookup is written twice, once per package, rather than made a public export of one.
- A program installed in the project is no longer found by name.
- An agent's own commands no longer find the project's package binaries by name; a person's other project folders
  stay, and remain a way for a project file to stand in for an interpreter.
- The lookup reads the file system at every start and caches nothing, so a change to `PATH` or to an install counts.
- A preset started through `npx` no longer takes a copy of the adapter installed in the project, nor the project's
  `.npmrc`. To pin or to use a local copy, write `command`.

## Analysis (stage 5)

| Question | Answer |
| :--- | :--- |
| a published signature broken? | no; a changed default is recorded as breaking |
| `node:` or I/O in the core? | none |
| new runtime dependency? | none |
| untrusted data to a shell, path, URL or log? | no shell; messages carry the program name and an error code |
| clock, randomness or environment in decision logic? | the lookup reads the environment it is given and the home folder |
| unbounded loop? | the walk up the folders ends at the drive's root; `PATH` is finite |

## Risks

| Risk | Mitigation |
| :--- | :--- |
| an installed program stops being found | the home folder and drives are never a project; the message names the program |
| an `npx` agent behaves differently away from the project | a real `claude` call from the empty folder (review.md) |
| `npm` reads the folders above the one it starts in | the folder is under the home folder, not a shared temporary one |
| Linux and macOS differ | tests of the lookup run there in CI |

## Out of scope for this change

The non-goals of `spec.md`.

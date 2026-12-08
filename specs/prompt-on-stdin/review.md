# Review: prompt-on-stdin

> Stage 8, against `.agents/rules/review.md`, by the implementing agent, 2026-12-08.

## Stages run

1 to 4 in one short spec (clarifications decided by the agent, see `spec.md`), 6 Implement, 7 Verify, 8 this file. No
separate plan or tasks: one change in one package.

## The seven dimensions

1. **Boundary and layering.** All in `@indaba/runners`; core and engine untouched.
2. **Determinism and failure isolation.** A child that closes its input early is not a failure (the pipe error is
   ignored, the exit code stands); timeout, stall and cancel paths unchanged. The tool is used as documented (`claude -p`
   reads standard input): rule "Agent tools are used as they are".
3. **Public surface and semver.** Two optional members, minor (`api-surface.md`).
4. **Security.** The prompt leaves the command line, where other processes could read it and where a leading `-` could
   be taken for an option. No shell; UTF-8 written as is.
5. **Observability.** Unchanged; the process log record already names the program, never the arguments.
6. **Performance.** The input is written once; the child reads it as a stream. Tested with 1,000,000 characters to a
   child that does not read it.
7. **Tests.** Four real-child tests (`process-input.test.ts`: 200,000 characters arrive whole; exact text with line
   breaks and non-Latin scripts; pipes even when a pseudo-terminal is allowed; early exit), and the Claude runner tests
   now check the prompt is on standard input and absent from the arguments.

## Manual check

`ClaudeRunner` from the built package, a 40,006-character prompt, model `haiku`, level `edit`, 2026-12-08: exit 0,
answer `ok`, model `claude-haiku-5-5`. Before this change such a call failed with `ENAMETOOLONG` on Windows.

## Not done

- `codex`, `antigravity`, `cursor` and `opencode` still put the prompt in their arguments (spec section 4).

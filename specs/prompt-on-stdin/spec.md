# Specification: a long prompt reaches the `claude-code` and `antigravity` runners (`prompt-on-stdin`)

> **Status**: Implemented (2026-12-08) on `feat/prompt-on-stdin`. Clarifications decided by the implementing agent under
> the maintainer's go-ahead for this work ("do the order"); open to change in the pull request.
> **Stage entry**: 1
> **Addendum 2026-12-11**: the `antigravity` runner (AC-05 to AC-07, C-03), on `feat/antigravity-prompt-on-stdin`.
> **Semver impact**: minor (an optional field added to the exported `ProcessSpec` and `PreparedCommand`); no default or
> behaviour a consumer relies on changes, except that the prompt is no longer in the `claude` process's arguments.
> **Builds on**: [`agent-cli-runners`](../agent-cli-runners/spec.md), [`claude-code-usage`](../claude-code-usage/spec.md).

## 1. The problem

The `claude-code` runner put the prompt on the command line (`claude -p <prompt> ...`). A command line has a length
limit, about 32,000 characters on Windows. A debate's prompt grows each round with the other participants' replies: on
2026-12-08 a three-agent debate (run `882a2994`) failed in round 3 with `Cannot start "claude": ENAMETOOLONG`, after six
calls and $1.41 had been spent. A long goal or a large input artifact meets the same limit in a single call.

## 2. User stories

- **US-01.** As a person running a debate or a long goal with `claude-code`, the call starts however long the prompt is.

## 3. Acceptance criteria

- [x] AC-01 The `claude-code` runner sends the prompt on the program's standard input, which `claude -p` reads, and no
  longer in its arguments. Checked live on 2026-12-08 with Claude Code 2.1.339 (a 40,006-character prompt: exit 0,
  answer `ok`).
- [x] AC-02 A process given input gets the whole text, exactly, then end of input; a child that exits without reading
  it is not a failure.
- [x] AC-03 A process given input runs on pipes, never a pseudo-terminal (its input would be a keyboard).
- [x] AC-04 Nothing else about the call changes: the same flags, permission level, model, environment, stall and timeout
  handling.
- [x] AC-05 The `antigravity` runner sends the prompt on standard input as one `stream-json` message, and no longer in its
  arguments: a prompt of 100,000 characters is in the input and no argument is longer than 100 characters. `agy -p` itself
  reads nothing from standard input (`flag needs an argument: -p`), so the documented way is used: `--input-format stream-json
  --output-format stream-json` and a bare `-p=` (a bare `-p` takes the next flag as its prompt). Checked live on 2026-12-11
  with `agy` 1.5.x on Windows: `{"event":"user","message":{"content":"..."}}` and a `result` event with `SUCCESS`, the
  answer `ok` and the usage. `extraArgs` must not hold `-p`, `--input-format` or `--output-format`: the runner appends its own
  and does not remove yours.
- [x] AC-06 The answer is the `response` of the stream's `result` event, handed to `onOutput` once; the tokens are the
  result's `input_tokens` plus `cache_read_tokens` (its `total_tokens` is input plus output, so the cache is extra) and
  `output_tokens`, reported only when well formed. **Assumptions, from one observation:** `total_tokens` equalled input plus
  output, so the cache is counted as extra; `thinking_tokens` is taken to be inside `output_tokens` and is not reported
  separately. A result with a status other than `SUCCESS`, or no result event at all, is a failure even when the program
  exits 0; the `error` is the output, and terminal escapes are stripped. Output that is no stream is shown as it came.
- [x] AC-07 The call runs on pipes (a terminal is never used, as for AC-03), with the same flags, permission level, model, environment and timeout as before.

## 4. Non-goals

- The other command-line runners (`codex`, `cursor`, `opencode`) still put the prompt in their arguments.
  Each tool's own way to read a prompt from standard input has to be confirmed first (rule "Agent tools are used as they
  are": only a documented way, never a workaround); each is a follow-up.
- Splitting or shortening a prompt.

## 5. Behaviour on failure

| Situation | Expected behaviour |
| :--- | :--- |
| the program exits before reading all of the input | the pipe's error is ignored; the exit code and output are reported as always |
| the program cannot start | reported as before (`Cannot start ...`), nothing of the prompt in the message |
| timeout, stall, cancel | unchanged: the process tree is killed |

## 6. Security and data handling

A prompt holds text from the workflow, earlier steps and agents. On the command line it was visible to any process that
lists command lines; on standard input it is not. A prompt starting with `-` can no longer be read as an option. The
input is written as UTF-8 and never reaches a shell.

## 7. Where it lives

`@indaba/runners`: `ProcessSpec.input` (`process.ts`), `ExecuteOptions.input` (`process-runner.ts`),
`PreparedCommand.input` (`abstract-cli-runner.ts`), `ClaudeRunner`, and `AntigravityRunner` with `parseAntigravityStream`
(`antigravity-stream.ts`).

## 8. Clarifications

- **C-01 Always on standard input, not only when long.** One way for every call keeps the command the same for every
  prompt and removes the option-injection risk; `claude -p` reading standard input was checked.
- **C-02 Only `claude-code` first.** See section 4.
- **C-03 `antigravity` reads a stream, so it now reports tokens.** Standard input is only available with `stream-json`, whose
  last line is the answer and the usage, so the runner parses it as `claude-code` does and the call reports tokens it did not
  before (never a cost: the stream carries none). **Not verified:** the refusal message the permission check looks for
  (`permissionDenied`) was seen in plain output on 2026-10-23 and 2026-12-04; a plan-mode run on 2026-12-11 raised no
  permission request, so where it appears in the stream is unknown. The check reads the answer text, as before. The `--mode`
  flag was passed in every check, but the stream's `init` event printed `permission_mode: request-review` for it; in plan mode `agy` wrote its own plan file under its
  own settings folder; that is its behaviour, not a setting Indaba changed.

## Artifacts not written

- `plan.md`: one small change in one package, described in section 7.
- `tasks.md`: one small change in one package; the acceptance criteria are the checklist.
- `events.md`: no event, span or attribute changes.
- `data-model.md`: nothing is stored.
- `research.md`: the one check, `claude -p` reading standard input, is in AC-01.

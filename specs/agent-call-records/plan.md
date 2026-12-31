# Plan: agent call records

## Design

1. **Contract (`core`).** The types and fields of `api-surface.md`. They are pure data.
2. **Extraction (`runners`).** Each parser turns what its tool prints into a `ToolCallReport`, reading only named fields.
3. **Writing (`engine`).** `CallRecordWriter` sanitises, redacts, bounds and writes. `StepExecutor.invoke` awaits it.
4. **Wiring (`cli`).** `createEngine` builds the writer with the trace folder, the redaction and the logger it has.

## Extraction by runner

| Runner | `read` | `search` | `shell` | Outcome |
| :--- | :--- | :--- | :--- | :--- |
| Claude Code | `Read` (`file_path`, `offset`, `limit`; the returned range from `tool_use_result.file`) | `Grep`, `Glob` (`pattern`, `path`) | `Bash`, `PowerShell`, `Monitor` (`command`) | `is_error` on the paired result gives `error`; a listed `permission_denials` entry gives `refused`; no result gives `unknown` |
| Antigravity | `read_file`, `view_file` (`Path`, `StartLine`, `EndLine`) | `grep_search`, `find_by_name`, `list_dir` | `run_command` (`CommandLine`) | a `DONE` step gives `ok`, an error state gives `error`, no end gives `unknown` |
| ACP, OpenClaw | kind `read` | kind `search` | kind `execute` | the last status of the `toolCallId` |

Only `read_file` and `run_command` of Antigravity have been observed. The first task for that parser observes the other
tools and their parameter names, and a tool whose parameters are not recognised is recorded by name alone.

A command's exit code is part of its output, so it is not read. A `shell` record with the outcome `ok` means only that the
tool ran the command.

For ACP, a finished turn with no `tool_call` update and no served read reports nothing, so it records `unknown`, because
an agent may choose not to send updates.

## Writer rules

- Identifiers must pass the hexadecimal check that the event writer uses, or nothing is written.
- Files are created exclusively, so an existing file is never overwritten.
- The order is sanitise, redact, make paths relative, then cut.
- Space in the run's allowance is reserved synchronously before each write, so parallel calls cannot exceed it.
- The allowance is held in memory per trace. A resumed process starts a new allowance, and the documentation says so.

## Analyze

| Check | Result |
| :--- | :--- |
| A published signature breaks | No. All additions are optional. |
| `node:` or I/O enters `core` | No. |
| A new runtime dependency | None. |
| Untrusted data reaching a shell, path, URL or log | Recorded paths and commands are only written as data. File names come from validated ids. Logs hold fixed sentences. |
| Clock, randomness or environment in decision logic | None. |
| Unbounded loop or buffer | Calls are capped at 1000 in the parser and again in the writer. Each field, file and run is bounded. |
| Remaining risk | Redaction knows only the values it was given, so a secret that the agent read from a file can appear in a reply or a command. The documentation says this. |

## Verification

Parser tests use recorded stream lines, built by hand with no personal paths. Writer tests use a temporary folder. An
engine test checks the attributes and the order against a fake runner. A command-line end-to-end test reads the two files
of a run. A test asserts that each runner's command line is unchanged. `pnpm qa`, `pnpm e2e` and the node gates follow.

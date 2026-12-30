# Specification: agent call records

> **Status**: Planned; nothing is implemented
> **Stage entry**: 1
> **Semver impact**: minor (C-13; confirmed in api-surface.md at Plan)

---

## 1. The problem

A person who replays a multi-agent review cannot check what the agents said or what they looked at.

1. `events.jsonl` cuts an output record at 4096 characters. Claude Code and Antigravity hand Indaba their answer in one
   piece, so a long reply is kept only up to that limit. A verifier's full reply had to be dug out of the Claude Code
   session log.
2. A run does not record which files an agent read or searched, so a reply that cites lines cannot be checked against
   what the agent opened.

## 2. User stories

- **US-01.** As a person who reviews a run, I can open the whole reply of any agent call from the trace.
- **US-02.** As a person who audits a review, I can see which files and line ranges a call read and what it searched for.
- **US-03.** As a person who audits a review, I can tell "this call opened nothing" from "this runner does not say".

## 3. What the runners report

Observed on 2026-12-30 with Claude Code 2.1.358 and `agy` 1.6.5, using the flags Indaba already passes, on a throwaway
file. Rows marked "source" were read from Indaba's code and were not run.

| Runner | Tool calls in what Indaba receives | Basis |
| :--- | :--- | :--- |
| `claude-code` (stream-json) | Yes. `tool_use` blocks name the tool and its input (`Read` with `file_path`, `offset`, `limit`; `Grep` and `Glob` with `pattern`). The paired result gives the returned line range for a read. | observed |
| `claude-code` (plain text, `reportUsage: false` or a chosen `--output-format`) | No. | source |
| `antigravity` | Yes. `step_update` lines of type `tool` carry `tool_name` and parameters (`read_file` with `Path`, `StartLine`, `EndLine`). The agent searched and listed files with `run_command`, not with a search tool. | observed |
| `acp` (and its agent presets), `openclaw` | The protocol carries `tool_call` updates with a kind and may carry locations and raw input. Indaba keeps only the kind and the status today. | source; not run |
| `codex`, `cursor`, `opencode`, command runners, plugin runners without the new contract | No. Indaba reads plain terminal text. | source |
| `openrouter` and OpenAI-compatible endpoints | Indaba sends no tool definition and reads no tool calls. | source |

No runner needs a new flag. Claude Code's subagents are disallowed by default; where a tool starts its own subagents,
whether their calls appear in the stream has not been verified.

## 4. Acceptance criteria

- [ ] AC-01. WHEN a runner returns a result for an agent call, successful or not, THE engine SHALL write the result's
  output to a file under the run's trace folder, subject to AC-03, AC-04 and AC-10. A call whose runner throws, each
  thrown fallback attempt included, has no file.
- [ ] AC-02. THE call's span SHALL name that file by a path relative to the trace folder and carry its size and whether
  Indaba cut it.
- [ ] AC-03. THE engine SHALL remove terminal control sequences, then redact, then cut, in that order. Tool fields SHALL
  be redacted before they are serialised as JSON. IF redaction fails, THEN nothing SHALL be written for that call.
- [ ] AC-04. WHEN a reply or a tool record exceeds its limit, THE engine SHALL cut it at a whole character, say so inside
  the file and on the span, and record its size after redaction. The notice counts within the limit, and a cut
  `.tools.jsonl` file remains valid JSONL.
- [ ] AC-05. WHEN a runner reports tool calls, THE engine SHALL record for each file read, search or shell call: the
  tool's own name, the path, pattern or command line, the line range where the tool gave one, and the reported outcome.
- [ ] AC-06. WHEN a runner does not report tool calls, THE span SHALL say `unknown`, and no `.tools.jsonl` file SHALL
  be written. WHEN a reporting runner records no call, THE span SHALL say so with a count of zero and no file.
- [ ] AC-07. WHEN a reporting runner's stream ends early, holds a line that had to be skipped, or holds a tool call with
  no result, THE span SHALL say the tool record is partial, and that call's outcome SHALL be `unknown`.
- [ ] AC-08. THE `.tools.jsonl` file SHALL hold no tool output and no file-body input field. A recorded shell command
  line is kept as the tool reported it and may itself quote file content.
- [ ] AC-09. Every file SHALL be named only from validated trace and span identifiers. A path an agent reports is data:
  it is never opened, resolved against the disk or used to build a file name.
- [ ] AC-10. IF writing or redacting a record fails, THEN THE run SHALL continue unchanged, and THE engine SHALL log a
  fixed sentence through the `Logger` once per run.
- [ ] AC-11. THE runners SHALL pass the same command lines as before this feature.
- [ ] AC-12. THE span SHALL mark a reply as partial when the provider cut it (`RunResult.truncated`) or the runner's
  stream did not finish. This mark is separate from the size cut of AC-04.
- [ ] AC-13. THE files SHALL be written, or have failed, before the call's span ends.

## 5. Non-goals

- The feature does not check that a reply's cited lines were read. It records what such a check would need.
- It does not add a viewer to the TUI, the web page or a command.
- It does not record edits, writes, web fetches, MCP calls or tool output.
- It does not parse shell command lines to work out which files they touched.
- It does not read a tool's own session logs, and it does not change the 4096-character limit of `events.jsonl`.
- It adds no flag, mode or configuration to any agent tool.

## 6. Behaviour on failure

| Situation | Expected behaviour |
| :--- | :--- |
| the runner exits non-zero | The output and the tool calls seen are written. |
| the timeout or stall limit elapses | The same as above, and an unfinished stream is marked partial. |
| the run is cancelled | The same as above, as far as the runner returns a result. |
| the runner throws | No reply file is written, and the tool record is `unknown`. |
| a stream yields no readable text and the runner returns the raw lines | No reply file is written, because the raw lines hold tool data. The span says the reply was not recorded. |
| the trace folder cannot be written | The run continues, and the span names no file that does not exist. |
| an embedder supplies no record writer | Nothing is written, and the span carries none of the new attributes. |

## 7. Security and data handling

The reply, tool names, paths, patterns and line numbers are all untrusted output of a model. They are sanitised,
redacted and bounded in the order of AC-03, and written as data. A path inside
the working directory is recorded relative to it. A path outside it is recorded as reported and marked as outside,
because an auditor needs to see it. The comparison is lexical and never resolves the reported path. It compares against
the working directory both as given and canonicalised once, and ignores the case of a Windows drive letter. Replies can quote source code, so the files stay in the gitignored `.indaba/`.

## 8. Where it lives

The reported-call type and the optional field on the runner contract belong in `@indaba/core`. Each runner fills it in
`@indaba/runners`. The writer belongs in `@indaba/engine`, next to the event writer. The command line wires it. The
existing `RunRequest.onEvent` hook promises names and counts only, never paths, so tool records need their own channel.

## 9. Clarifications

Decided, to be changed if the maintainer disagrees:

- **C-01.** An agent call is every `invoke_agent` span of the step executor: agent steps, `write_file` steps, debate
  turns and their retries, intent, ownership, negotiation and conflict-resolution calls. Shell steps are not agent
  calls. An arbiter has no call span and is not recorded. The workflow assistant is excluded, because it keeps model
  text out of logs and spans.
- **C-02.** The files are `<traceId>.calls/<spanId>.reply.txt` and `<traceId>.calls/<spanId>.tools.jsonl`.
- **C-03.** The reply is what the runner returns as its output. For Claude Code and Antigravity that is the final answer
  without the text between tool calls, or, when the stream was cut, only the last answer text seen. For terminal runners
  it is the whole cleaned transcript.
- **C-04.** Refused and failed calls are recorded with their outcome, so an attempt does not look like a read.
- **C-05.** A read records the requested range and, where the tool states it (Claude Code), the returned range.
- **C-06.** A count of zero means that no file, search or shell call was recorded. It does not prove that nothing was
  opened, because MCP calls and unrecognised tools are not recorded. It still differs from `unknown`.

Decided by the maintainer on 2026-12-30, who accepted the recommendations:

- **C-07. Shell commands.** Each shell tool call is recorded with its command line, redacted and bounded, marked as a
  shell command and not interpreted. This extends AC-05.
- **C-08. OpenRouter.** An OpenRouter or OpenAI-compatible call records `unknown`.
- **C-09. ACP.** The kind, locations and raw range are recorded when present. They are tested against a fake agent, and
  the documentation says they are unverified against a real one. Updates that share a `toolCallId` form one record, a read
  that Indaba serves through `fs/read_text_file` is recorded once, and a permission request is not a second call.
- **C-10. Limits.** A reply is at most 1 MiB, a call at most 1000 tool records, a path, pattern or command at most 2048
  characters, and a run at most 64 MiB of replies and tool records together, measured after redaction. Space is reserved
  before a file is written, a file that does not fit is left out whole, and its span says so. With parallel steps,
  completion order decides which files are left out.
- **C-11. Always on.** The feature has no new option.
- **C-12. Retention.** Nothing removes the folders in this change.
- **C-13. Semver.** The change is a minor, because no existing attribute changes.

## 10. Review

On 2026-12-30 an Indaba debate between `claude-code` and `antigravity` reviewed this specification and reached
consensus (trace `cb8658ad2f59a88020913c083d9b9f75`). Its findings are folded into sections 4, 6, 7 and 9.

## Artifacts not written

- `data-model.md`: the record types and the two file formats are in `api-surface.md`.
- `research.md`: section 3 holds the observations.

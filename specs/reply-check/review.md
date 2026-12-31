# Self-review: reply check

> **Status**: reviewed 2026-12-31, after one independent review by a fresh agent

## 1. Boundary and layering

`checkJsonReply` is pure and in core, and the architecture and layers tests pass. The engine holds the only file write.
No concrete runner is named outside the CLI. `ReplyIsJsonGuard` uses only the public `Guard` contract, so a plugin can
write the same one. The parser holds the load rules, because only its registry knows which guard types read a reply.

## 2. Determinism and failure isolation

The check reads no clock, randomness or environment. Retries are the existing bounded `on_failure`, and the next prompt
carries only the last failure. No process or worktree is added, and no runner is changed.

## 3. Public surface and semver

`api-surface.md` and `CHANGELOG.md` record it. The draft said "minor"; the rule `api-surface-classified` makes it a
major, which below 1.0 takes the next minor, and both files say so now.

## 4. Security

The reply is parsed and scanned only, and no failure message quotes it. The saved file is redacted value by value, so
that redaction cannot break the JSON. The file name is made of the trace id, a sanitized step id and the attempt, and
the path is resolved inside the project directory. No HTTP call is added.

## 5. Observability and honest numbers

One span attribute, `indaba.reply.path`, is added. No token count or cost is computed. A file that cannot be written is
logged with a fixed sentence.

## 6. Dependencies and packaging

This change adds no dependency. `main` raised the `ws` override in #297 while it was written, and after the rebase
`pnpm audit` passes. `pnpm smoke` passed.

After that rebase, a whole reply is also kept by `specs/agent-call-records`, for every agent call. The file of this
feature stays, because it holds the checked object alone, is named by step and attempt, and exists without a call
record. Merging the two is worth looking at if the second copy is not used.

## 7. Verification

Run on Windows 11 only; CI covers the other systems.

```
pnpm qa, after the rebase onto #297: exit 0 (one earlier run timed out in a test of #297 that passes alone)
 Test Files  331 passed (331)
      Tests  5984 passed | 7 skipped (5991)
All files          |   95.95 |    90.94 |   96.18 |   96.19 |                   
pnpm e2e: 54 passed | 1 skipped
pnpm smoke: 6 packages packed and audited
node gates: validate-skills, sync-claude-skills, sync-agent-docs, check-workflow, security-audit, build-site all exit 0
node --test scripts/*.test.mjs: 140 pass, 0 fail
```

The built CLI was run with a plugin runner that replied with the broken reply of the report first. The step failed
with `unexpected "}" at line 1, column 24`, was retried once, completed, and left `verify.1.txt` and `verify.2.json`.
`check-track` was not run, because nothing is committed.

## Known gaps

- No real agent was called, so the review example has not run with the guard against a model. It is worth one run
  before the release.
- A runner that returns terminal output can put other lines into the reply. The docs say so; a fix belongs to the
  runners.
- A reply guard that captures a baseline is not given it. No built-in does both.
- A step that fails because it moved git branches or tags is not checked, so its reply is not saved.
- The note-by-note cross-check (C-07) is a later change.

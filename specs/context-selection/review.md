# Self-review: Per-step context selection, bounded inlining and prompt-byte telemetry (`context-selection`)

> **Status**: done (2026-12-20)

## 1. Boundary and layering

`@indaba/core` gains only pure code: `resolveStepContext`, the section scanner, the section formatter and the byte breakdown perform no file access and import no `node:` module, and the architecture tests pass. All reading happens in `@indaba/engine` (`context/reader.ts`), which resolves every path against the working directory with `lstat` and `realpath` before it opens a file. The CLI only passes a predicate that says whether a runner can read files itself.

## 2. Determinism and failure isolation

The context is read once per attempt before any runner is called, so a failure sends nothing. A retry builds the prompt again from the last attempt's failure alone, as before. Section extraction takes the first of two equal headings, and the order of `files` is the order written, so the same inputs give the same bytes.

## 3. Public surface and semver

This is a minor change; the list of added and changed symbols is in `api-surface.md`. The one behaviour change for existing users is the debate prompt, where the round number leaves line 1 and appears in the discussion header at the end. The reply keywords are unchanged, and the CHANGELOG says so. The golden trace of the no-board regression test gains the seven `indaba.prompt.*` attributes and nothing else.

## 4. Security

File content is data: every line is prefixed with `| `, so it cannot forge a heading or a column-zero `BOARD ` post, and it passes through the run's redactor first. Paths outside the working directory, symbolic links that leave it, binary files, invalid UTF-8 and files over 8 MiB are refused. `context` is refused on shell steps and shell roles. No new dependency, no process is started and no suppression comment is used (`security-audit --source` reports no findings).

## 5. Observability and honest numbers

The seven byte attributes are exact UTF-8 lengths of text the engine built. A call whose parts the engine does not build records only `total_bytes`, and an absent part is never reported as an estimate. No token count is derived from them.

## 6. Dependencies and packaging

None added. The packed install smoke test passes with the unchanged package list.

## 7. Verification

```
pnpm qa        Test Files 283 passed (283); Tests 5281 passed | 8 skipped; coverage above the 85% floor; biome 0 errors
pnpm e2e       Test Files 18 passed (18); Tests 53 passed (53)
pnpm smoke     smoke-pack: 6 packages packed and audited; indaba 0.8.0-alpha.0 carries @indaba/tui, boots without @indaba/server, and the installed server finds its page
node scripts/validate-skills.mjs            All 23 skills validated successfully
node scripts/sync-claude-skills.mjs --check .claude/skills is in sync (23 skills)
node scripts/sync-agent-docs.mjs --check    AGENTS.md, GEMINI.md and the cycle file are in sync
node scripts/security-audit.mjs --source    no findings
node scripts/build-site.mjs --check         every page of docs/ is on the site (33 in the navigation)
node --test scripts/*.test.mjs              pass 137, fail 0
```

With the built CLI, `validate` rejects `context` on a shell step (`$.steps[1].context is not allowed on a shell step`), and `plan --explain` and `--json` list `context.files`, `context.inline_artifacts` and `context.max_bytes` with their origin lines (`<- file, line 14`, `<- role reviewer, line 8`). The run-time paths (inlining, each refusal, spans) are covered by `context-engine.test.ts` with fake runners, because a real chat run needs `OPENROUTER_API_KEY`.

## Known gaps

- A `#slug` in `input_artifacts` is read only when `inline_artifacts` is true; the plain artifact list keeps the path as written, which a command-line agent resolves itself.
- The plan does not check at `plan` time that a context file exists, because an earlier step may produce it; the run fails the step at the start instead.

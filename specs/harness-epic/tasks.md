# Tasks: harness-epic

> Stage 4. One chore pull request per feature, in order. Each task names its check. `[ ]` open, `[x]` done.
> Every pull request ends with `node scripts/check-workflow.mjs`, `node scripts/check-track.mjs`,
> `node scripts/sync-agent-docs.mjs --check`, `node scripts/build-site.mjs --check`, `node --test scripts/*.test.mjs`
> and `pnpm qa`, reported with their output.

## H-1 `harness-rule-source` (`chore/harness-rule-ids`)

- [x] T-10 `workflow.ai.yml`: `id` and `binding` on each of the 20 rules; the rule and enforcer text byte-identical
  (`git diff` shows only added lines under `architectural_rules`). `Workflow-Change:`.
- [x] T-11 `check-workflow.mjs`: `checkRules`, exported and called from the main run (AC-01). Tests in
  `check-workflow.test.mjs`: missing id, bad slug, duplicate id, bad binding, `enforced` with no existing file, `review`
  without the word, a good list passes.
- [x] T-12 the id list as a literal in `check-workflow.test.mjs` and the test that the workflow's list equals it (AC-06).
- [x] T-13 docs: `docs/development-workflow.md` (the new fields under `architectural_rules`); `build-site --check`.

## H-2 `harness-agents-index` (`chore/harness-agents-index`)

- [x] T-20 list every paragraph of `AGENTS.md` section 4 against a rule id; write the table in the pull request. Any
  paragraph with no rule is kept and raised to the maintainer, not dropped.
- [x] T-21 `sync-agent-docs.mjs`: the `rules-index` generated block (one line per rule: id, binding, headline, up to two
  enforcer files); `AGENTS.md` section 4 replaced by it (AC-02). Test: a rule without a headline fails, the line is
  deterministic, `--check` fails on a stale block.
- [x] T-22 stop writing `workflow_rules.md`; delete it; `--check` fails if it exists; remove every reference (C-04):
  `AGENTS.md`, `GEMINI.md` template, `workflow_cycle.md`, `docs/development-workflow.md`, `review.md` if it names it.
  Test: `grep -r workflow_rules` over tracked files finds nothing outside `CHANGELOG.md` and history.
- [x] T-23 `check-workflow.mjs`: `AGENTS.md` over 14,000 bytes fails (C-03); the measured size is in the pull request.
  Test: a 14,001-byte file fails, 14,000 passes.
- [x] T-24 the id coverage test passes; the generated index lists every id (AC-06).
- [x] T-25 docs: `docs/development-workflow.md`, `docs/playbook.md`, `docs/ai-playbook.md` where they name the deleted
  file; `build-site --check`.

## H-3 `harness-topic-rules` (`chore/harness-topic-rules`)

- [ ] T-30 re-read the Antigravity rules page for anything that changed since 2026-12-10; note the date in `review.md`.
- [ ] T-31 frontmatter (`trigger: model_decision`, `description`) on the nine hand-written topic files; the folder stays
  flat.
- [ ] T-32 `sync-agent-docs.mjs`: `<!-- rule:<id> -->` blocks written into topic files; a sentence that restates a rule is
  replaced by its block, the topic's own text stays (AC-01, AC-03). Test: a block with an unknown id fails, a stale block
  fails `--check`.
- [ ] T-33 cut each topic file to at most 5,000 bytes; `architecture.md` first (5,068 today). Nothing is removed that
  is not a restatement of a rule or a procedure kept in a skill; anything else is listed in the pull request.
- [ ] T-34 split the generated `workflow_cycle.md` into files of at most 5,000 bytes, or stop and report that it cannot
  be split cleanly.
- [ ] T-35 `check-workflow.mjs`: frontmatter, `description`, links, block ids, topic size 5,000. Tests for each failure.
- [ ] T-36 the index line of `H-2` names the topic file (C-05); `--check` passes.
- [ ] T-37 manual, no setting changed: `agy --mode plan -p`, no command and no file read, which topic rules it sees; the
  answer and date in `review.md`. A rule it does not see is a finding.
- [ ] T-38 docs: `docs/development-workflow.md`, the playbooks, `build-site --check`.

## H-4 `harness-size-report` (`chore/harness-size-report`)

- [ ] T-40 `agents[]`: `budget_tokens`, `includes`, and `source` and `verified` rewritten to C-01 (2026-12-10).
  `Workflow-Change:`.
- [ ] T-41 `check-workflow.mjs`: resolve each agent's files, add what its include syntax pulls in, print bytes per
  file, the sum and the labelled `bytes / 4` estimate (AC-04). Tests: a glob, an include, a file over `max_bytes` fails,
  the estimate is labelled, a budget with no `budget_tokens` prints no token line.
- [ ] T-42 run it on `main` plus `H-1` to `H-3`; put the table in the pull request; lower C-03's 14,000 if the report
  says so, with the figure.
- [ ] T-43 docs: `docs/development-workflow.md`; `build-site --check`.

## H-5 `harness-spec-digest` (`chore/harness-spec-digest`)

- [ ] T-50 measure: bytes of the header block, section titles and AC lines per spec over the 83; the distribution goes in
  the pull request and fixes the digest size limit (R-02).
- [ ] T-51 `scripts/sync-spec-digests.mjs` and its test file: header fields, section titles, AC lines, unconfirmed
  decision rows; a spec whose header it cannot read is named, not guessed; `--check`. Tests with fixture specs: a normal
  spec, a spec with no decisions table, a header of the older form, a stale digest.
- [ ] T-52 write the 83 `DIGEST.md`; `spec_kit` lists `DIGEST.md` as generated; the spec directory check allows it.
- [ ] T-53 the size limit check (a digest over it fails; the fix is in the spec).
- [ ] T-54 the dependency-map contradiction check (status and builds-on against the headers); it lists, it does not
  rewrite.
- [ ] T-55 `specs/_template/` shows the header; the hook and CI run `--check` (`Workflow-Change:`, and
  `node scripts/check-workflow.mjs --remote` if `ci.yml` changes).
- [ ] T-56 docs: `docs/development-workflow.md`, the playbooks (read the digest before the spec), `build-site --check`.

## Close the epic

- [ ] T-60 `docs/development-workflow.md`: which parts are general (one rule source, a generated index, triggers, size
  checks, digests) and which are Indaba's (the rules) (AC-07).
- [ ] T-61 `review.md` filled in from an independent review of the five pull requests; `DEPENDENCY_MAP.md` and
  `docs/roadmap.md` updated; the follow-up spec for context selection per step started (C-07).

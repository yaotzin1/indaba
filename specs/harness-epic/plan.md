# Plan: harness-epic

> Stage 3, written 2026-12-10 against `main` at `56585e1`. Section 8 of `spec.md` is decided (C-01 verified, C-02 to C-07
> confirmed). One chore pull request per feature, in the order of `spec.md` section 5. Nothing here changes a package.

## 1. Shape

```mermaid
graph LR
    Y[("workflow.ai.yml<br/>architectural_rules: id, binding,<br/>rule, enforced_by")] --> Sync["scripts/sync-agent-docs.mjs"]
    Sync --> Idx["AGENTS.md<br/>generated index, at most 14,000 bytes"]
    Sync --> Topic[".agents/rules/*.md<br/>frontmatter + generated rule blocks"]
    Y --> Chk["scripts/check-workflow.mjs<br/>ids, blocks, triggers, links, sizes"]
    Topic --> Chk
    Idx --> Chk
    Chk --> Rep["size report per agent"]
    Spec["specs/*/spec.md header and sections"] --> Dig["scripts/sync-spec-digests.mjs"]
    Dig --> D["specs/*/DIGEST.md"]
```

The only hand-written rule text is in `workflow.ai.yml`. Every other file that shows a rule is generated from it, and
`--check` fails when one is stale (R-01). The scripts are plain Node with no dependency, run without `node_modules`,
and parsed by the small YAML subset in `scripts/lib/workflow-yaml.mjs` (no block scalars): a field added to a rule is
a one-line scalar.

## 2. H-1 `harness-rule-source`: ids on the rules

**Data.** Each of the 20 entries under `architectural_rules` gains `id` (a kebab-case slug, unique, stable) and
`binding`: `enforced` (a hook, CI job, lint rule or test fails when it is broken), `review` (only a reviewer stops it) or
`both`. The `rule` and `enforced_by` text is not touched (non-goal: no change to what a rule says). The binding is
written by hand from the existing `enforced_by`, then checked against it.

**Check** (`checkRules` in `check-workflow.mjs`, a pure exported function like `checkAgents`):

- an entry without `id`, with an id that is not `^[a-z][a-z0-9-]*$`, or with a duplicate id fails;
- `binding` outside the three values fails; `enforced` and `both` need an existing file in `enforced_by` (the existing
  rule), `review` needs the word `review` in it;
- AC-06 as a test: `scripts/check-workflow.test.mjs` holds the list of ids as a literal; the test fails when the
  workflow's list differs, so a rule can be removed or renamed only by editing that list in the same commit, in view of
  the reviewer. Later pull requests keep the test.

No file is moved or generated in `H-1`. It touches the workflow and a check, so the commit carries `Workflow-Change:`.

## 3. H-2 `harness-agents-index`: the index, and `workflow_rules.md` gone

**Generation.** `sync-agent-docs.mjs` already owns one generated block of `AGENTS.md` (section 6). Section 4, "The rules
that are easiest to skip", is replaced by a second generated block, `rules-index`, one line per rule:

```
- `<id>` (<binding>): <first sentence of the rule>. Enforced by <up to two files from enforced_by>; text: workflow.ai.yml.
```

and, once `H-3` lands, `; topic: .agents/rules/<file>.md` when a topic file carries the rule (C-05). The first sentence
is what `headline` already derives for section 6, so there is one rule for it.

**Section 4 must not lose a statement.** Before it is removed, each of its paragraphs is mapped to a rule id. A paragraph
with no rule is listed in the pull request and **kept** (as a one-line rule added under the maintainer's eye, or left in
a hand-written section), never dropped. This is the AC-06 check done by hand for text that has no id yet.

**Deletion (C-04).** `workflow_rules.md` is no longer written. `sync-agent-docs --check` fails if it exists. Every
reference goes: `AGENTS.md` section 6 header and rules line, `GEMINI.md` (generated), `docs/development-workflow.md`
(two rows), `workflow_cycle.md`, `.agents/rules/review.md` if it names it, the `agents[].loads` globs need no change.

**The line.** Review of H-2 found that cutting the first sentence of each rule dropped the concrete bans the old
section 4 held (`any`, the suppression comments, `Date.now`, the banned shell constructs, the semver major rule). The
maintainer chose (2026-12-11) a hand-written one-line `summary` per rule, kept in `workflow.ai.yml` next to the rule
text and checked (`checkRules`: present, one line, trimmed). A line is `` `id` (binding): summary Enforcer: <one file>, review. ``
One enforcer file, not two, and summaries of about 150 characters, are what fit the 14,000 bytes of C-03 with the 20
rules (13,933 measured on 2026-12-11); neither number is documented, both are a trade-off.

**Size.** `check-workflow` fails `AGENTS.md` over 14,000 bytes (C-03). Today it is 11,961 bytes with section 4
(2,051 bytes) in it; at about 200 bytes a line the index is about 4 KB, so about 2 KB more than section 4. The figure is measured in the task, not
assumed (R-02).

## 4. H-3 `harness-topic-rules`: topic files an agent can load

Facts from C-01: Antigravity discards a rule file with no valid `trigger`, truncates over 24,000 bytes, shares 20,000
tokens between active rules, expands `@[label](path)` but not `@path`, and ignores files in a subfolder of `rules/`.

- Each hand-written topic file (`architecture`, `security`, `testing`, `performance`, `review`, `api_surface`,
  `spec_pipeline`, `agent_orchestration`, `agent_execution_standards`) gets `trigger: model_decision` and a
  `description:` that says when to read it. None is `always_on`: that would spend the shared budget the index already
  uses. The folder stays flat.
- A sentence in a topic file that restates a rule is replaced by a generated block
  `<!-- rule:<id> -->` … `<!-- /rule:<id> -->` holding the rule text and its enforcer, written by `sync-agent-docs`.
  Text that is the topic's own (a procedure, a review question) stays by hand.
- Each file is at most 5,000 bytes. `architecture.md` is 5,068 today and needs a cut; `workflow_cycle.md` (generated,
  9.8 KB) is over and is split by the generator into files of at most 5 KB (stages, skills and gates) rather than
  truncated. If a split is not clean, the task says so and stops.
- Checks: frontmatter present and valid for every file, a `description` for `model_decision`, every `rule:` id exists,
  every block equals what the generator writes, every link and path resolves, size (5,000 for topic files).

Claude Code and Gemini CLI do not load the folder; they get the file name from the index line and read it on demand
(C-05). **Manual check** at stage 7: `agy --mode plan -p`, no command and no file read, asked which of the topic rules
it sees; the answer and the date go in `review.md`. No setting is changed.

## 5. H-4 `harness-size-report`: what each agent loads

`agents[]` gains the stated budget in structured form: `budget_tokens` (20,000 for Antigravity, none for the others),
with `source` and `verified` updated to what C-01 recorded on 2026-12-10, and an `includes` field naming which include
syntax the agent expands (`@[label](path)` for Antigravity, `@path` for the Gemini CLI and Claude Code imports the
workflow already records; an unverified one is written `not verified`).

`check-workflow` resolves each agent's `loads` globs, adds the files its includes pull in, and prints per agent each
file's bytes, the sum, and for a budget the estimate `bytes / 4` marked as an estimate. It fails on a file over a stated
`max_bytes`. It does not fail on the token estimate: there is no tokenizer, and a threshold nobody documented would be an
invented number (R-02). The always-on set for Antigravity is `AGENTS.md`, `GEMINI.md` and rules with `trigger: always_on`;
whether `AGENTS.md` counts in the budget is the inference C-01 marks, and the report says so.

If the report shows `AGENTS.md` and `GEMINI.md` close to a documented limit, C-03's 14,000 is lowered in the same pull
request, with the figure.

## 6. H-5 `harness-spec-digest`: a digest before a spec

`scripts/sync-spec-digests.mjs` (new, no dependency) reads each `specs/<name>/spec.md` and writes
`specs/<name>/DIGEST.md`: the title, the `Status`, `Semver impact`, `Builds on` and `Features` lines of the header
block (all 83 `spec.md` files have a `Status` line today; one that does not is named, not guessed), the section titles, every
`AC-nn` line with its checkbox, and the rows of a decisions table whose proposal is not marked confirmed. `--check`
fails when a digest is stale or missing. The first line of a digest says it is generated and points at the spec.

- `spec_kit` in `workflow.ai.yml` lists `DIGEST.md` as generated, so the spec directory check allows it.
- The size a digest stays under is **measured first** (the distribution over the 83 specs) and then written; a digest
  over it fails the check and the fix is a shorter header or section title in the spec, never a truncation that could
  drop an acceptance criterion.
- Private specs are not in this repository (`specs/PRIVATE.md`), so there is nothing to skip; a name in the map that
  points to that file has no digest.
- The dependency map stays hand-written. The script adds a check that a feature's "builds on" and status in the map do
  not contradict the spec header, listing contradictions without rewriting the map.
- `specs/_template/` shows the header the digest reads.

## 7. Risks

| Risk | Answer |
| :--- | :--- |
| A rule is lost in the move | The id list test (H-1) runs in every pull request; section 4 is mapped paragraph by paragraph (H-2). |
| A generated file is hand-edited | The `--check` of each generator is in the hook and CI. |
| A topic file too large for the 24,000-byte limit | Capped at 5,000 and checked; the generator splits, it does not truncate. |
| `model_decision` is not honoured by an agent | The index in `AGENTS.md` names the file for every agent (AC-03), so no agent depends on the trigger alone. |
| The 14,000 target is wrong for the budget | `H-4` measures and may lower it. |
| Digest header drift across 83 specs | The script names a spec whose header it cannot read instead of guessing. |

## 8. Pull requests

Five chore pull requests from a fresh `main` each: `chore/harness-rule-ids`, `chore/harness-agents-index`,
`chore/harness-topic-rules`, `chore/harness-size-report`, `chore/harness-spec-digest`. Each touching `workflow.ai.yml`,
`scripts/check-*` or `scripts/sync-*` carries `Workflow-Change:` and `Track: chore`. Per pull request: the docs page
`docs/development-workflow.md`, the two playbooks (`docs/playbook.md`, `docs/ai-playbook.md`) where they name a file
this changes, and `build-site --check`. The close of the epic (T-60) holds AC-07.

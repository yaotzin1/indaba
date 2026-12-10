# Specification: the harness of this repository, one source and the right amount at the right moment (`harness-epic`)

> **Status**: Stages 1 and 2 written (2026-12-10). Section 8 is **proposed**, not confirmed: the maintainer decides. No code.
> **Stage entry**: 1
> **Semver impact**: none for a consumer of the packages. Changes the development workflow, its generated files and its
> checks; a commit touching `workflow.ai.yml` or the gates carries `Workflow-Change:`.
> **Builds on**: the debate of 2026-12-08 (`indaba quick`, run `882a2994`: `claude-code` sonnet and opus, `antigravity`;
> it failed in round 3 on a command-line length bug, since fixed by `prompt-on-stdin`, and its replies were rebuilt from the
> events log), `scripts/sync-agent-docs.mjs`, `scripts/check-workflow.mjs`.
> **Features**: `H-1` `harness-rule-source`, `H-2` `harness-agents-index`, `H-3` `harness-topic-rules`,
> `H-4` `harness-size-report`, `H-5` `harness-spec-digest`. A separate follow-up, **context selection per step**, is
> not part of this epic (section 4).

---

## 1. The problem

The files an agent reads before it works here are the harness a person keeps over the models: the architecture rules,
the skills, the specs, the workflow and the gates. Indaba exists to give people that control, so the harness of this
repository is part of what Indaba stands for, and may become a pattern Indaba offers.

Measured on 2026-12-10 (bytes; a rough 4 characters per token is an estimate, not a measurement):

| What | Size | Loaded how |
| :--- | :--- | :--- |
| `AGENTS.md` | 11,961 | always, by every agent (Claude Code through `CLAUDE.md`, Gemini CLI through `GEMINI.md`) |
| `.agents/rules/*.md` (11 files, 2 generated) | about 64,000 | by Antigravity only; Claude Code and Gemini CLI never read the folder |
| `workflow.ai.yml` | 41,057 | the source of every rule; read on demand |
| `specs/` (84 folders) | about 2.5 MB | on demand; one spec is up to 86 KB |

Problems:

1. **The same rule is written several times**: in full in `workflow.ai.yml`, as a sentence in `AGENTS.md` section 6, in
   full with its enforcer in `workflow_rules.md` (12.5 KB, generated), and again in other words in a topic rule and a
   skill. Generated copies cannot drift (`sync-agent-docs --check`); the hand-written ones can.
2. **Two of three agents do not see the topic rules at all.** Per the debate, which read the agent's documentation, no
   agent loads `.agents/rules/*.md` as intended: Antigravity discards a rule file that has no `trigger` frontmatter,
   Claude Code and Gemini CLI never read the folder. On 2026-12-10 Antigravity itself confirmed, asked directly in plan
   mode (`agy --mode plan -p`, answering from its context only), that in a session here **none** of `.agents/rules/*.md`
   was in its context, that `AGENTS.md` and `GEMINI.md` were (always on), and that skills came by name, path and
   description only. What it could not verify is in C-01.
3. **The size limits are measured for one agent only** (`agents[].max_bytes`: Antigravity 24,000 per file); the shared
   always-on token budget the same documentation states is not measured at all.
4. **Nothing bounds what is read of `specs/`.** An agent that opens a whole spec to answer one question spends tens of
   thousands of tokens, and the folder only grows.

## 2. User stories

- **US-01.** As the maintainer, a rule is written once, with an id, its binding and what enforces it, and every other
  place that mentions it is generated from that one text, so none can disagree.
- **US-02.** As any agent working here (Claude Code, Antigravity, Gemini CLI, Codex), I get one short index of every rule
  with its id and enforcer before I start, and I can reach the full text of a rule when its topic comes up.
- **US-03.** As the maintainer, I see how much each agent loads before it types a word, in bytes per file and per agent,
  against the limit its documentation states, and the figure says what it measures and what it only estimates.
- **US-04.** As an agent that needs one spec, I read a short digest first (status, what it builds on, semver class, the
  acceptance criteria and the open decisions) and open the full text only when the digest is not enough.
- **US-05.** As a person who reuses this pattern in another project, I can tell which parts carry over (one rule
  source, a generated index, triggers, size checks, digests) and which are specific to Indaba (the rules themselves).

## 3. Acceptance criteria (epic level; each feature adds its own)

- [ ] AC-01 (US-01) Every architectural rule has a stable id in `workflow.ai.yml`. No rule text exists outside that
  file except in a file marked generated; `scripts/check-workflow.mjs` fails on a rule without an id, on a duplicate id,
  and on a generated block whose id is not in the file.
- [ ] AC-02 (US-02) `AGENTS.md` carries the precedence, the tracks, the blocking gates and one line per rule with its id
  and enforcer, and stays at or under the size C-03 sets. `sync-agent-docs --check` fails when it is stale.
- [ ] AC-03 (US-02) A topic rule file loads when its topic comes up, by the mechanism each agent documents, and the
  index in `AGENTS.md` names the file for agents that cannot load it by trigger. No agent depends on a file it does not
  load.
- [ ] AC-04 (US-03) `node scripts/check-workflow.mjs` prints, for every agent in `agents`, the bytes of each file it
  loads and their sum, fails over a stated per-file limit, and labels a token figure as an estimate. A budget no
  documentation states is not enforced and not invented.
- [ ] AC-05 (US-04) A script writes `specs/<name>/DIGEST.md` for every spec from the fixed header and section titles of
  `spec.md`, `--check` fails when one is stale, and the digest of a spec stays under a size the feature sets. The
  dependency map's "Feature to package" facts (status, builds on) are read from the same header.
- [ ] AC-06 (US-01, US-02) No rule is lost: a test lists every id before the change and every id after, and the lists
  are equal. After each pull request of the epic every agent still gets every rule's id, binding and enforcer.
- [ ] AC-07 (US-05) The epic's documentation says which parts are general and which are Indaba's, in
  `docs/development-workflow.md`.

## 4. Non-goals

- **No change to what a rule says.** Moving, merging and generating only; a rule that is wrong is its own change.
- **No vector database, embeddings or retrieval.** Structure first; a plain index over the digests only if that is not
  enough.
- **Context selection per step** (which files a step or role loads, declared in the workflow, written by the wizard,
  with a deterministic default, shown by `plan` and recorded in the trace) is a product feature for the workflow format.
  It follows this epic, once the file layout is settled, and gets its own spec.
- **No change to a tool's own settings.** Indaba and this repository use each agent tool as it is and report what it did.
- Nothing about a hosted service or editions.

## 5. Order and the cut line

```mermaid
graph LR
    Epic(["HARNESS-EPIC: harness-epic"])
    H1["H-1: harness-rule-source"]
    H2["H-2: harness-agents-index"]
    H3["H-3: harness-topic-rules"]
    H4["H-4: harness-size-report"]
    H5["H-5: harness-spec-digest"]
    Epic --> H1 & H2 & H3 & H4 & H5
    H1 --> H2 --> H3
    H1 --> H4
    H5 -.-> CTX["context selection per step (follow-up spec)"]
    H3 -.-> CTX
```

Five chore pull requests, in this order; each leaves every rule reachable (AC-06):

1. `H-1`: ids on the rules, the check, no text moved yet.
2. `H-2`: `AGENTS.md` generated as the index (its section 4 removed), `workflow_rules.md` deleted once the index holds
   what it held.
3. `H-3`: topic rules shortened, with frontmatter and generated `<!-- rule:id -->` blocks.
4. `H-4`: the size report, after `H-1` and independent of `H-2` and `H-3`.
5. `H-5`: digests and the generated dependency facts, independent of the rest.

## 6. Rules of the epic

- **R-01 One source.** A rule is changed in `workflow.ai.yml` and nowhere else; a generated file says so at its top.
- **R-02 Nothing is invented.** A size limit or a budget is stated only with the documentation it comes from and the
  date it was read; one that cannot be read is written as "not verified".
- **R-03 Each pull request is reversible and checked.** The id coverage test of AC-06 runs in every one of them.
- **R-04 Tools as they are.** The harness is shaped to what each agent documents; no agent setting is changed for it.

## Artifacts not written

- `plan.md`: stage 3 follows once the maintainer confirms section 8; the order of the five pull requests is in section 5.
- `tasks.md`: stage 4 follows the plan.
- `data-model.md`: no value object; no code of the packages changes.
- `events.md`: no span or event is added.
- `research.md`: no dependency is added; the facts about each agent are in section 1 and C-01.

## 8. Decisions (C-02 to C-07 confirmed by the maintainer on 2026-12-10; C-01 is a fact to verify)

| # | Question | Proposal |
| :--- | :--- | :--- |
| C-01 | How does each agent load rule files? | **Verified for Antigravity on 2026-12-10**, from its rules page (read in full) and, for the CLI, by canary tokens in a scratch repository outside this one (`agy --mode plan -p`, no command, no file read). (1) A rule file in `rules/` without frontmatter, or with an invalid `trigger`, is **silently discarded**: the canary was absent. Valid triggers: `always_on`, `model_decision`, `glob`, `manual`. (2) **24,000 bytes a file, truncated, not dropped**, measured after includes are expanded: a 26,017-byte `always_on` file arrived cut with the marker `<truncated 2044 bytes>`, the head kept. (3) **20,000 tokens shared** by all active global and `always_on` rules; skills and MCP are outside it. Over it, Antigravity turns the largest rule files into one-line pointers the agent reads on demand. The page does not name `AGENTS.md` in that sentence, so counting it is an inference. Not measured. (4) Include: `@[label](path)` is **expanded** (canary seen, frontmatter of the target stripped); a plain `@path` is **not** (canary absent). My earlier test used the plain form. (5) Rules load from the workspace folder and each parent up to the repository root; a nested `AGENTS.md` in a subfolder and `.agents/rules/<sub>/*.md` are **not** loaded (canary absent). Not stated: the page's date, and any CLI-specific limit (the CLI follows the generic ones, as far as the canary shows). **Other agents:** Claude Code and Gemini CLI are in scope only through `AGENTS.md` (C-05); their loading was not re-checked here. |
| C-02 | Track of the pull requests. | **Confirmed 2026-12-10.** **`chore`**, each with `Workflow-Change:` where it touches `workflow.ai.yml`, the gates or the checks. The epic has a spec because a spec directory is required for a feature; the work changes no consumer. |
| C-03 | Size target of `AGENTS.md` after `H-2`. | **Confirmed 2026-12-10 \"for now\"; `H-4` may lower it.** **At most 14,000 bytes**, the figure the debate agreed on; the always-on budget Antigravity documents is shared, so it is measured in `H-4`, not assumed. |
| C-04 | Delete `workflow_rules.md` (12.5 KB, generated)? | **Confirmed 2026-12-10.** **Yes**, once the index in `AGENTS.md` holds each rule's id and enforcer and `workflow.ai.yml` holds the text. |
| C-05 | Claude Code and Gemini CLI see only `AGENTS.md`. Is that a gap? | **Confirmed 2026-12-10.** **Not for the index**; for topic text they read the named file on demand. `H-3` writes the index line so it says which file. |
| C-06 | `H-5` (digests): in this epic or its own spec? | **Confirmed 2026-12-10.** **In this epic**, as the last and independent feature: it is the spec-side half of "the right amount at the right moment". |
| C-07 | Where does context selection per step go? | **Confirmed 2026-12-10.** **A separate spec after `H-3`**, as the maintainer asked on 2026-12-08. |

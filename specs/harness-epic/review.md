# Self-review: harness-epic

> **Status**: pending self-review

Answers are written when the features are implemented. See `.agents/rules/review.md`.

## H-3 `harness-topic-rules` (2026-12-11)

**T-30, the Antigravity rules page re-read on 2026-12-11.** Nothing differs from C-01 on the points H-3 depends on: a file in
`.agents/rules/*.md` with no frontmatter or an invalid `trigger` is silently discarded; the triggers are `always_on`,
`model_decision`, `glob`, `manual`; `description` is required for `model_decision` (it is what the agent sees until it reads
the file); 24,000 bytes a file, 20,000 tokens shared by active global and `always_on` rules. New, not used here: nested rule
files can be loaded by registering them in `.agents/rules.json`; `AGENTS.md` and `GEMINI.md` need no frontmatter and are always
on; the CLI does not support rule mentions, so a `manual` rule cannot be used there; the page has a "Rules2-0" badge that it
does not explain. No date or version.

**T-37, the manual check (`agy --mode plan -p`, no command, no file read, no setting changed).** Asked which rule files it was
given: it listed all 12 files of `.agents/rules/` (the nine topic files and the three generated ones) as a path and a
description each, and said the text of `AGENTS.md` is in its context. Before H-3 none of the files had frontmatter and
Antigravity discarded them all. Not measured: whether it counts toward the 20,000 tokens, and what happens when the index
no longer fits.

**What was cut to fit 5,000 bytes (T-33), listed because the task asked for it.** `architecture.md`: the sentence in section 1
that restated `core-pure` and the one in section 5 that restated `engine-deterministic` (both now generated blocks); the
"Cancellation is cooperative and prompt" bullet, which `one-runner-contract` covers; the sentence about the built-ins
registering through the `PluginHost` (rule `extension-contracts`); "where the two disagree, the YAML wins" (precedence item 2
of `AGENTS.md`); the retry bullet became a pointer to rule `retry-isolation`. `security.md` and `testing.md` only had text
replaced by blocks. **`AGENTS.md`** was at 14,305 bytes with the topic on each index line, so prose was trimmed to stay under
14,000 (13,989 now, 11 bytes of room): section 1, the intro of section 4, three precedence items in `workflow.ai.yml`, one
sentence on enforced versus guidance and one on the gates. The skill list in precedence item 2 is gone; the skills are in
`.agents/skills/`.

**Split of `workflow_cycle.md` (T-34).** It was clean: stages and spec directories (4,234 bytes), the skill table (4,707) and
the track deliverables with the required checks (1,575). The skill table is the one near the cap.

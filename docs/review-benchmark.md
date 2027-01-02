# Pull-request review benchmark: one reviewer against four multi-agent setups

Indaba can run a pull-request review as one agent call, as several reviewers posting notes to a verifier, as a two-agent debate, or as reviewers reading separate slices of a diff. [`examples/review-benchmark/`](../examples/review-benchmark/) measures what each setup finds and what it costs on real commits of this repository.

## Why planted one-line bugs were not enough

The first version of this benchmark planted seven valid single-line mutations ([`bugs.mjs`](../examples/review-benchmark/bugs.mjs)) into commit `8b525e8`, such as swapping `every` for `some` and `||` for `&&`. One reviewer caught 6.0 of 7 on average and a four-call single-vendor team caught 6.2 of 7 at 2.7 times the cost (`$2.10` against `$0.78`). Local operator swaps inside a diff are easy enough for a single call that extra agents have almost nothing left to add, and testing one defect-heavy commit says nothing about false alarms on normal changes.

The current suite ([`scenarios.mjs`](../examples/review-benchmark/scenarios.mjs)) evaluates **five unedited historical commits** of this repository. All five originally passed Biome, strict TypeScript checking, and Vitest with an 85% coverage floor. Four of them are evaluated against the **14 defects** that later pull requests fixed, and the fifth had no prior fix commit when the benchmark started:

| Scenario | Commit (PR) | Diff lines | Historical ground-truth defects (fix commit) |
| :--- | :--- | ---: | :--- |
| `host-containment` | `d444f1f` (#139) | 1,235 | **2 high**: `HC-1` (`5640027`, `<workdir>/.indaba/tmp` has no `.git` barrier, so child `git` calls walk up into the project repository); `HC-2` (`bcaa6b3`, `git add -A -- . :(exclude).indaba` fails when `.gitignore` ignores `.indaba/`) |
| `stream-redaction` | `7c7f335` (#226) | 453 | **2 high**: `SR-1` (`f02102e`, `overflow()` cuts lines past 64 KiB and redacts the prefix alone, which can leave the rest of a split token in clear); `SR-2` (`f02102e`, line-buffered redaction lives only in the terminal printer `printed()`, while non-terminal sinks such as `RunEventWriter` still redact one chunk at a time) |
| `model-mismatch` | `12c2a1e` (#201) | 959 | **2 medium, 2 low** (`bd4b413`): `MM-1` (`modelsDiffer` checks only whether requested parts sit inside reported parts and misses the reverse for dated IDs); `MM-2` (web `StepPanel` returns `"Nothing yet."` on empty output before rendering model notices); `MM-3` (TUI `screen` drops the `(no output, exit code N)` line beside a notice); `MM-4` (`spec.md` C-02 still says `warn` while AC-04 and `log-events.ts` log `info`) |
| `run-inputs` | `8b525e8` (#291) | 1,958 | **4 medium, 2 low** (`edc01d5`): `RI-1` (`problems[name]` reads `Object.prototype` when an input is named `constructor`); `RI-2` (`inputValues` sends a retained choice that the workflow file removed); `RI-3` (`InputsForm` submission drops earlier readiness confirmations); `RI-4` (`failed` start view omits `Change inputs` and leaves `Back` enabled while a retry is in flight); `RI-5` (`reduceFlow` copies `state.note` to `error` without clearing `note`); `RI-6` (`askAgain` says `"asks for other inputs now"` even when no declarations existed) |
| `clean-reply-check` | `6abb925` (#298) | 1,261 | **0 pre-recorded fixes** (chosen as an unseeded recent feature commit touching JSON parsing, code-fence stripping, and `.indaba/replies/` persistence, to count false alarms and check whether agents find defects nobody had filed yet) |

## Five setups under the same review categories

Every arm in [`workflows.mjs`](../examples/review-benchmark/workflows.mjs) runs at `permissions: { level: read }`, receives the same three generic defect sentences from [`examples/review/pull-request-team.workflow.ai.yml`](../examples/review/pull-request-team.workflow.ai.yml) without scenario-specific hints, allows up to 24 findings before verification, and ends with a `reply_is_json` guard so Indaba writes the checked reply to `.indaba/replies/<traceId>/`:

- **`single`**: One `claude-code` call reading `.indaba/review/pr.diff` and the repository files, capped at 24 findings.
- **`team`**: Three `claude-code` reviewers (`security`, `logic`, `usage`), each taking one of the three generic sentences and posting up to 8 `BOARD note:` lines, followed by a `claude-code` `verify` step that reads the source to refute wrong, speculative, duplicate, or stylistic notes.
- **`mixed`**: The same three-reviewer board plus verifier, with `logic` running on **JetBrains Junie** over the Agent Client Protocol (`junie.exe --acp=true --skip-update-check` through Indaba's `acp` runner) and the other three roles on `claude-code`.
- **`debate`**: `claude-code` and Junie (`acp`) cross-examining each other for up to four rounds in a `consensus_with` step (with [`review-plugin.mjs`](../examples/review-benchmark/review-plugin.mjs) registering a `proceed` arbiter so an unconverged fourth round still hands `.indaba/artifacts/debate.transcript.md` to `verify`), followed by `verify`. (In the recorded run below, `debate` still carried an earlier 12-finding and 450-word turn limit; `workflows.mjs` now aligns it to 24.)
- **`sharded`**: Mechanical diff sharding ([`partitionFilesIntoShards`](../examples/review-benchmark/scenarios.mjs)) sorts the changed files largest-diff-first and deals them into three byte-balanced diff files (`shard_1.diff`, `shard_2.diff`, `shard_3.diff`) with neutral `"You own shard k of 3"` prompts alongside `changed-files.txt`. `shard_1` and `shard_3` run on `claude-code`, `shard_2` runs on Junie (`acp`), and `verify` checks the combined board notes.

## Results (2027-01-02, 25 runs)

One run of each arm on each of the five scenarios on Windows (`claude-sonnet-5-6` on `claude-code`; Junie 26.12.2 over `acp` with no `--model` flag, where `junie list-models` listed `gpt-6.1-terra` as the local default and the ACP span did not report which model answered). Every agent call in all 25 runs reported a dollar cost (`$39.26` across the 25 review runs, plus `$8.57` for the 25 `claude-code` judge passes, about `$48` for the full replicate). After the LLM judge scored the outputs, every ground-truth award was audited by hand against [`scenarios.mjs`](../examples/review-benchmark/scenarios.mjs) during a three-round critique debate with Claude Code, and five rows in `adjudicate.csv` received manual overrides for consistency.

| Arm | Runs (`ok`) | Ground-truth recall | Severity-weighted recall | Unseeded-PR false alarms | Judge bonus true (est.) | Judge precision (est.) | Mean run cost | Mean time |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `sharded` | 5/5 | **57.1% (8/14)** | **53.6% (15/28)** | 3 | 28 | 80.0% | $1.64 | 261 s |
| `team` | 5/5 | **50.0% (7/14)** | **42.9% (12/28)** | 3 | 23 | 75.0% | $2.10 | 268 s |
| `mixed` | 5/5 | **35.7% (5/14)** | **35.7% (10/28)** | 2 | 31 | 80.0% | $1.72 | 294 s |
| `debate` † | 5/5 | **28.6% (4/14)** | **28.6% (8/28)** | 2 | 25 | 80.6% | $1.73 | 352 s |
| `single` | 5/5 | **21.4% (3/14)** | **21.4% (6/28)** | 1 | 22 | 80.6% | $0.66 | 90 s |

† The `debate` row is confounded. It ran with a lower finding and turn limit than it has now, and an ACP message-boundary bug stopped all five debates from converging naturally (see point 4 below). Do not read it as a measure of the debate pattern.

**How the scores were made.** The judge is a `claude-code` call, and most of the findings it scored came from Claude. Its input leaves out the arm name. The hand audit was a debate with Claude Code over `adjudicate.csv`, which names the arm on each row. A finding earns a defect when it identifies the same root cause and failure mechanism, even if it does not cover every symptom.

### Which defects each setup found

| Defect | Scenario | Severity | `single` | `team` | `mixed` | `debate` | `sharded` |
| :--- | :--- | :--- | ---: | ---: | ---: | ---: | ---: |
| `HC-1` | `host-containment` | high | 0 | 0 | 0 | 0 | 0 |
| `HC-2` | `host-containment` | high | 0 | 0 | 0 | 0 | 0 |
| `SR-1` | `stream-redaction` | high | 1 | 1 | 1 | 1 | 1 |
| `SR-2` | `stream-redaction` | high | 0 | 0 | 0 | 0 | 1 |
| `MM-1` | `model-mismatch` | medium | 0 | 0 | 0 | 0 | 0 |
| `MM-2` | `model-mismatch` | medium | 1 | 1 | 1 | 1 | 1 |
| `MM-3` | `model-mismatch` | low | 0 | 0 | 1 | 0 | 0 |
| `MM-4` | `model-mismatch` | low | 0 | 1 | 0 | 1 | 1 |
| `RI-1` | `run-inputs` | medium | 0 | 0 | 0 | 0 | 0 |
| `RI-2` | `run-inputs` | medium | 0 | 1 | 1 | 1 | 1 |
| `RI-3` | `run-inputs` | medium | 0 | 1 | 0 | 0 | 1 |
| `RI-4` | `run-inputs` | medium | 0 | 0 | 1 | 0 | 0 |
| `RI-5` | `run-inputs` | low | 1 | 1 | 0 | 0 | 1 |
| `RI-6` | `run-inputs` | low | 0 | 1 | 0 | 0 | 1 |

(`mixed`'s `RI-4` finding identified the missing `Change inputs` button on the `failed` view and did not mention the `Back` button remaining enabled while `busy`. Without that award, `mixed` would have 4/14 (8/28 weighted), the same as `debate`.)

## What the benchmark proves, and what it does not

1. **An earlier trial's prompts hinted at the answers, and the two `host-containment` hits did not recur without the hints.** In an initial trial before the run above, the `team` and `mixed` prompts contained examples drawn from the corpus (such as `"git command failures when paths like .indaba/ are gitignored"` and `"temp-folder git isolation"`). In that contaminated trial `team` found `HC-1` and `HC-2` (`2/2`), and Claude Code caught the prompt leakage when reviewing the draft conclusions. Once every arm was given the pre-existing generic sentences of `pull-request-team.workflow.ai.yml`, `HC-1` and `HC-2` fell to `0/2` across all five arms, and a regression test in [`scripts/review-benchmark.test.mjs`](../scripts/review-benchmark.test.mjs) now blocks defect-specific words in generated workflows.
2. **In this one pass, `sharded` (`8/14`) and `team` (`7/14`) found more than twice as many historical defects as `single` (`3/14`), at `2.5x` to `3.2x` the cost and with more false alarms.** Even with a 24-finding ceiling, `single` reported only 4 to 5 findings on three of the four defective pull requests, while three separate 8-note board steps explored more of each change (`62` to `71` raw board notes across the five pull requests, with the verifier refuting `4` to `5` wrong or speculative notes). On `clean-reply-check`, `single` raised `1` false alarm while `mixed` and `debate` raised `2` and `team` and `sharded` raised `3`. Each scenario-arm cell ran once (`n = 1`), so run-to-run variance was not measured. Treat every gap in the table as a lead to test, not an established ranking. Replicates cost roughly `$48` per 25-run pass.
3. **Mechanical diff-size sharding used no hand-written labels, and its one unique high-severity hit came from outside the reviewer's own shard.** In `stream-redaction`, `shard_3` received only documentation and specification files in its shard diff, followed those promises into `examples/review/review-output.mjs` and `RunEventWriter.onText`, and was the only reviewer in any clean arm to find `SR-2`. In the same `sharded` series, `shard_2` (Junie) independently found `SR-1` and `MM-2`, and `shard_1` (Claude) found `MM-4`, `RI-2`, `RI-3`, `RI-5`, and `RI-6`. With one run per cell we cannot prove sharding caused `SR-2`, and shard layout remains paired with the vendor mix because `shard_2` ran on Junie. There was no `claude-code`-only `sharded` arm, so this pass cannot separate the effect of sharding from the effect of a second model.
4. **Driving JetBrains Junie through Indaba's `acp` runner worked with reported dollar costs and exposed an ACP message-boundary bug in Indaba.** `AcpRunner` concatenates `agent_message_chunk` strings without inserting a separator. When Junie streamed a progress sentence (`"I'm opening the review diff..."`) ahead of its final answer, that text sat on the same line as `AGREEMENT:` or the first `BOARD note:`. Telling board reviewers to start each note on its own line let Junie's board notes land in `mixed` and `sharded`, whereas in `debate` all 20 Junie partner turns—including the 12 that contained `AGREEMENT:`—were classified as proposals by `REPLY_TAG` in `packages/core/src/mesh/message.ts` because the keyword was not at character 0. Claude wrote `AGREEMENT:` in all five debates, yet none of the five could converge naturally. In one earlier trial run (`stream-redaction / mixed`), Junie also cancelled its turn with exit code 130 (`"Failed to pass user review after 6 attempts"`), showing why a multi-vendor workflow benefits from a fallback runner list (`runner: ["acp", "claude-code"]`) or `on_failure` retry.
5. **The unseeded commit (`6abb925`) actually held real unfixed defects, and LLM-judge bonus and precision figures are estimates rather than hard truth.** Every arm reported two genuine unfixed bugs in `6abb925`:
   - A reply that repeated a JSON key could be stored with the earlier value unredacted (fixed in the pull request that added this page).
   - A reply could be written through a linked parent folder that leads out of the working directory (fixed in the same pull request).
   - `single` also spotted that the `"What a run leaves behind"` table in `docs/cli.md` omitted `.indaba/replies/`.

   The unseeded-PR false-alarm column counts only findings judged `false_alarm`, not those judged to be real defects.
   At the same time, the `claude-code` judge counted minor edge cases as `bonus_true_defect` and scored identical claims inconsistently across arms (for example, a quoted key-header claim on `6abb925` was marked `bonus_true_defect` for `debate` and `false_alarm` for `single`, `team`, and `mixed`). Treat audited ground-truth recall as the hard comparison, and treat `Bonus True` and `Precision` as model estimates until a person checks each row in `adjudicate.csv`.

## Running the benchmark yourself

The scorer was corrected after the run above. It now reports no precision while a finding is unjudged, and it no longer counts every unmatched finding on `6abb925` as a false alarm before judging.

```bash
pnpm install && pnpm build

# Offline validation: extracts all 5 commits, checks all 14 defect anchors, and runs `indaba validate` on every arm
node examples/review-benchmark/bench.mjs --check

# Fast two-scenario pilot (`host-containment` + `clean-reply-check`) across chosen arms
node examples/review-benchmark/bench.mjs --scenario quick --arm single,team,sharded --runs 1

# Full five-scenario, five-arm benchmark (default `--runs 3`; pass `--runs 1` for a single 25-run pass)
node examples/review-benchmark/bench.mjs --runs 1

# Recompute `summary.md` and metrics after filling `human_override` in `adjudicate.csv` (makes no model calls)
node examples/review-benchmark/bench.mjs --rescore ~/indaba-bench/<timestamp>
```

## Where to go next

- [Cookbook: review every change](cookbook-review.md): how to run the team review on your own pull requests, in a git hook, or in GitHub Actions.
- [Spending less: experiments](cost-experiments.md): how to test cheaper or local models per role on your own tasks.
- [`examples/review-benchmark/README.md`](../examples/review-benchmark/README.md): full CLI flags and the earlier planted-mutation and standalone verifier calibration numbers.

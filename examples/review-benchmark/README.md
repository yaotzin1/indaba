# Benchmark: Indaba pull-request review setups on historical commits

This benchmark measures what five Indaba review setups find and what they cost across five real commits of this repository, pairing **Claude Code** (`claude-code`) with **JetBrains Junie** (`acp`). For the full write-up on the documentation site, see [`docs/review-benchmark.md`](../../docs/review-benchmark.md).

## Corpus (`scenarios.mjs`)

Four unedited commits are scored against the **14 defects** that later pull requests fixed, and a fifth recent commit (`clean-reply-check`, `6abb925`) had no known fix commit when the benchmark began:

| Scenario | Commit (PR) | Defects |
| :--- | :--- | :--- |
| `host-containment` | `d444f1f` (#139) | `HC-1` (high, `5640027`): missing `.git` barrier in `<workdir>/.indaba/tmp`; `HC-2` (high, `bcaa6b3`): `git add -A -- . :(exclude).indaba` fails when `.indaba/` is gitignored |
| `stream-redaction` | `7c7f335` (#226) | `SR-1` (high, `f02102e`): `overflow()` cuts >64 KiB lines and can leave the tail of a split token in clear; `SR-2` (high, `f02102e`): line-buffered redaction runs only in `printed()`, leaving chunk-by-chunk redaction in non-terminal sinks |
| `model-mismatch` | `12c2a1e` (#201) | `MM-1..4` (2 medium, 2 low, `bd4b413`): one-way `modelsDiffer` on dated IDs, missing notice on empty web output, missing empty-output line in TUI, and `spec.md` C-02 `warn` against `info` in code |
| `run-inputs` | `8b525e8` (#291) | `RI-1..6` (4 medium, 2 low, `edc01d5`): `problems[name]` prototype lookup, stale `choice` submission, lost confirmations on re-ask, missing `Change inputs` / enabled `Back` during busy retry on `failed`, sticky `state.note`, and false `askAgain` wording when nothing was declared |
| `clean-reply-check` | `6abb925` (#298) | `0` pre-recorded fixes (counts false alarms and checks for previously unknown defects) |

## Five arms (`workflows.mjs`)

Every arm receives the same three generic defect sentences from [`../review/pull-request-team.workflow.ai.yml`](../review/pull-request-team.workflow.ai.yml), runs at `permissions: { level: read }`, allows up to 24 findings before verification, and ends with `reply_is_json` so Indaba writes the checked JSON reply under `.indaba/replies/<traceId>/`:

- **`single`**: one `claude-code` reviewer (up to 24 findings).
- **`team`**: three `claude-code` specialists (`security`, `logic`, `usage`, up to 8 `BOARD note:` lines each) plus a `claude-code` `verify` step.
- **`mixed`**: the same board pipeline with `logic` on JetBrains Junie (`junie.exe --acp=true --skip-update-check` over `acp`) and the other three roles on `claude-code`.
- **`debate`**: `claude-code` and Junie (`acp`) in a four-round `consensus_with` debate (`arbiter: "proceed"` from [`review-plugin.mjs`](review-plugin.mjs)) followed by `verify`.
- **`sharded`**: mechanical largest-diff-first byte-balanced 3-way diff sharding (`partitionFilesIntoShards`), with `shard_1` and `shard_3` on `claude-code`, `shard_2` on Junie (`acp`), neutral `"You own shard k of 3"` prompts, and `verify`.

[`traces.mjs`](traces.mjs) reads `.indaba/traces/<traceId>.jsonl`, `.indaba/replies/<traceId>/`, and `.indaba/traces/<traceId>.board.jsonl` directly (keeping any partially unpriced run as `"unknown"`), and [`scoring.mjs`](scoring.mjs) combines a deterministic file/line/concept pre-matcher with an unanchored read-only `claude-code` judge (`judge-input.json` is removed after each judge pass).

## Commands

```bash
pnpm install && pnpm build
node examples/review-benchmark/bench.mjs --check
node examples/review-benchmark/bench.mjs --scenario quick --arm single,team,sharded --runs 1
node examples/review-benchmark/bench.mjs --runs 1
node examples/review-benchmark/bench.mjs --rescore ~/indaba-bench/<timestamp>
node examples/review-benchmark/bench.mjs --arm verify --check
node examples/review-benchmark/bench.mjs --arm verify --runs 3
```

### Control arm

`sharded-claude` has the shards and prompts of `sharded` with every role on `claude-code`, which separates the effect of sharding from the effect of a second vendor. `--arm all` leaves it out, so name it:

```bash
node examples/review-benchmark/bench.mjs --arm single,team,sharded,sharded-claude --runs 3
```

## Results: five scenarios, five arms (2027-01-02)

One run per scenario-arm cell on Windows (`25` runs, all `ok`, `$39.26` for the review arms plus `$8.57` for judging; `claude-sonnet-5-6` on `claude-code`, Junie 26.12.2 over `acp` without an explicit model flag). Every ground-truth match was checked by hand during a three-round audit debate with Claude Code, and five rows in `adjudicate.csv` were overridden for consistency (`debate` in this run used an earlier 12-finding / 450-word turn cap, since raised to 24 in `workflows.mjs`):

| Arm | Runs (`ok`) | Ground-truth recall | Weighted recall | Unseeded-PR false alarms | Judge bonus true (est.) | Judge precision (est.) | Mean cost | Mean time |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `sharded` | 5/5 | 57.1% (8/14) | 53.6% | 3 | 28 | 80.0% | $1.64 | 261 s |
| `team` | 5/5 | 50.0% (7/14) | 42.9% | 3 | 23 | 75.0% | $2.10 | 268 s |
| `mixed` | 5/5 | 35.7% (5/14) | 35.7% | 2 | 31 | 80.0% | $1.72 | 294 s |
| `debate` | 5/5 | 28.6% (4/14) | 28.6% | 2 | 25 | 80.6% | $1.73 | 352 s |
| `single` | 5/5 | 21.4% (3/14) | 21.4% | 1 | 22 | 80.6% | $0.66 | 90 s |

Key takeaways from the audited runs (detailed in [`docs/review-benchmark.md`](../../docs/review-benchmark.md)):

- **Removing leaked prompt hints mattered**: an initial trial whose prompts named corpus-specific failure modes produced `2/2` on `host-containment` for `team`, whereas under the generic cookbook sentences all five arms scored `0/2` on `HC-1` and `HC-2`.
- **Three-reviewer board pipelines found more than twice as many ground-truth defects as `single` in `sharded` (`8/14`) and `team` (`7/14`) vs `single` (`3/14`), at `2.5x` to `3.2x` the cost and `3` false alarms vs `1` on `6abb925`**, although at `n = 1` per cell 1-to-3-defect gaps among `sharded` (`8`), `team` (`7`), `mixed` (`5`), and `single` (`3`) need multi-run replicates (~`$48` per 25-run pass) before ranking board variants against each other.
- **Mechanical sharding's unique `SR-2` hit came from cross-file reading**: `shard_3` held only docs and specs in its diff, followed them into `review-output.mjs` and `RunEventWriter.onText`, and found `SR-2`, while `shard_2` (Junie) independently found `SR-1` and `MM-2`.
- **Junie over ACP exposed an Indaba chunk-boundary mismatch**: `AcpRunner` joins `agent_message_chunk` pieces with no separator, which left Junie's progress text ahead of `AGREEMENT:` on line 1 and caused all 20 Junie debate turns (including 12 containing `AGREEMENT:`) to be parsed as proposals.
- **`6abb925` held real bugs**: all five arms found a redaction gap for repeated JSON keys and a write path through a linked parent folder. Both are fixed in the pull request that added this benchmark.

## Earlier series: planted mutations (`bugs.mjs`) and standalone verifier (`notes.mjs`)

In the 2026-12-30 planted-mutation series on `8b525e8` (seven valid single-line mutations in [`bugs.mjs`](bugs.mjs), five runs per arm on `claude-sonnet-5-6`, `B4` withdrawn because upstream input validation blocks control characters), `single` found `6.0/7` (`$0.78`, `104 s`) and `team` found `6.2/7` (`$2.10`, `233 s`, with 55 of 95 board notes dropped as duplicates).

In the 2026-12-31 standalone verifier calibration ([`notes.mjs`](notes.mjs), three runs on `claude-sonnet-5-6`), the current verifier prompt rejected `21/21` false notes, kept `21/21` true notes, and marked `2/6` unknowable notes `unverified` at `$0.55` mean cost.

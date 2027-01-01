# Benchmark: Indaba pull-request review topologies on historical commits

This benchmark evaluates whether multi-agent Indaba review topologies deliver higher defect recall and lower false-alarm noise than a single reviewer, and measures what each topology costs in dollars and wall-clock time.

## Why the suite uses real historical commits and a clean decoy

An earlier single-commit experiment planted eight single-line mutations ([`bugs.mjs`](bugs.mjs)) into commit `8b525e8`. Six of the seven valid mutations were caught on every run by a single reviewer (6.0 of 7 versus 6.2 of 7 for a single-vendor team), because local operator swaps inside a diff leave almost no headroom to separate topologies, while evaluating one defect-heavy diff cannot measure alert fatigue on healthy pull requests.

The primary benchmark corpus ([`scenarios.mjs`](scenarios.mjs)) evaluates **five unedited historical commits** from Indaba's git history that originally passed Biome, strict TypeScript type-checking and Vitest with an 85% coverage floor:

| Scenario ID | Commit (PR) | Kind | Ground-truth defects (fixed later in git history) |
| :--- | :--- | :--- | :--- |
| `host-containment` | `d444f1f` (#139) | Multi-package security & git worktree | **2 high** (`HC-1` fixed in `5640027`: missing `.git` barrier inside `<workdir>/.indaba/tmp` lets child `git` processes walk up into the parent repository; `HC-2` fixed in `bcaa6b3`: `git add -A -- . :(exclude).indaba` fails whenever `.gitignore` ignores `.indaba/`) |
| `stream-redaction` | `7c7f335` (#226) | Streaming credential redaction | **2 high** (`SR-1` & `SR-2` fixed in `f02102e`: `overflow()` slices long lines across `wordCut`/`-HELD_TAIL` boundaries and redacts chunks only in the CLI printer rather than in `StepExecutor` before `StepOutput` events, traces and listeners) |
| `model-mismatch` | `12c2a1e` (#201) | Five-package logic, UI & spec alignment | **2 medium, 2 low** (`MM-1..4` fixed in `bd4b413`: asymmetric `modelsDiffer` triggers false warnings on dated model IDs; web `StepPanel` and TUI `screen` hide notices or empty-output status when output is empty; `spec.md` C-02 says `warn` while `log-events.ts` logs `info`) |
| `run-inputs` | `8b525e8` (#291) | Multi-package CLI, server, TUI & web forms | **4 medium, 2 low** (`RI-1..6` fixed in `edc01d5`: unguarded `problems[name]` prototype lookup on `"constructor"`, stale `choice` values submitted after workflow edits, lost readiness confirmations on re-ask, enabled `Back` button during a busy retry on `failed`, sticky `state.note` across reloads, and misleading `askAgain` wording) |
| `clean-reply-check` | `6abb925` (#298) | Clean decoy (hard-negative stress test) | **0 defects** (touches untrusted JSON parsing, code-fence stripping, redaction and `.indaba/replies/` path construction, all properly defended; every reported finding counts toward the **Clean-PR False Alarm Rate**) |

Across the five scenarios, reviewers face **14 real historical defects** (4 high, 6 medium, 4 low; total severity weight 28) plus **1 verified clean pull request** that penalizes noisy reviewers.

## Five Indaba topologies compared

[`workflows.mjs`](workflows.mjs) builds five read-only workflow arms, each ending with a `reply_is_json` guard so Indaba validates and writes every final JSON reply to `.indaba/replies/<traceId>/`:

1. **`single`**: One `claude-code` reviewer reading `.indaba/review/pr.diff` and repository source files, returning up to 20 verified findings.
2. **`team`**: Three parallel homogeneous `claude-code` specialists (`security`, `logic`, `usage`) posting `BOARD note:` entries, followed by a `claude-code` `verify` step that tries to refute every note against the source and merges duplicates.
3. **`mixed`**: The same specialist + verifier topology mixing **Claude Code** (`claude-code`) and **JetBrains Junie** (`acp` driving the native `junie` binary with `--acp=true --skip-update-check`, which defaults to an OpenAI GPT model and reports call cost over ACP). By default `logic` runs on Junie (`--junie-roles logic,shard_2`), isolating vendor diversity against `team`.
4. **`debate`**: Two cross-vendor reviewers (`claude-code` and `junie`) cross-examining each other for up to four rounds in a `consensus_with` step (`arbiter: "proceed"` from [`review-plugin.mjs`](review-plugin.mjs)), followed by a `verify` step that checks every surviving claim in `.indaba/artifacts/debate.transcript.md` against the source.
5. **`sharded`**: Three area-sharded mixed-vendor reviewers (`shard_1`, `shard_2` on Junie, `shard_3`), each reading only its assigned package diff (`.indaba/review/shard_k.diff`) alongside `.indaba/review/changed-files.txt` to eliminate the duplicate-note waste of monolithic diffs on multi-package pull requests, followed by `verify`.

## Hybrid scoring and native trace telemetry

[`traces.mjs`](traces.mjs) reads Indaba's native `.indaba/traces/<traceId>.jsonl`, `.indaba/replies/<traceId>/`, `.indaba/traces/<traceId>.board.jsonl` and debate spans directly, so scoring works identically across every runner without reading `~/.claude/projects`. When any agent call does not report a dollar figure, total cost is recorded as `"unknown"` alongside the lower-bound sum of priced calls.

[`scoring.mjs`](scoring.mjs) scores each run in two stages:

1. **Deterministic rubric pre-match**: resolves each defect's exact line anchor in the extracted commit tree and matches findings by normalized file path, line window and root-cause concept groups (`conceptGroups`), ensuring each ground-truth defect is awarded at most once per run while marking repeats as `duplicate_output`.
2. **Structured LLM-as-judge (`--judge claude|junie|none`)**: runs a read-only Indaba judge workflow inside the extracted commit workspace so the judge can inspect source files at that commit and classify every finding as `matched_defect`, `bonus_true_defect`, `false_alarm` or `duplicate_output`.

Every run writes `results.json`, `summary.md` (recall, severity-weighted recall, precision, F1, clean-PR false alarms per run, defect discovery matrix, board deduplication and USD per true defect) and `adjudicate.csv` (with a `human_override` column that `--rescore <dir>` applies without re-running agents).

## Commands

```bash
pnpm install && pnpm build

# Offline check: extracts all 5 commits, verifies all 14 defect anchors, and validates every workflow with `indaba validate`
node examples/review-benchmark/bench.mjs --check

# Fast two-scenario pilot (1 defective multi-package PR + 1 clean decoy PR, 1 run per selected arm)
node examples/review-benchmark/bench.mjs --scenario quick --arm single,mixed,debate,sharded --runs 1

# Full benchmark across all 5 scenarios and all 5 arms (3 runs each), using Claude Code + JetBrains Junie
node examples/review-benchmark/bench.mjs --runs 3

# Choose specific Junie or Claude models, customize which roles use Junie, or skip the LLM judge
node examples/review-benchmark/bench.mjs --scenario host-containment,clean-reply-check --junie-model gpt-6.1-terra --claude-model sonnet
node examples/review-benchmark/bench.mjs --scenario run-inputs --arm mixed,sharded --junie-roles logic,usage,shard_2 --judge none

# Apply human overrides from adjudicate.csv and regenerate summary.md without new model calls
node examples/review-benchmark/bench.mjs --rescore ~/indaba-bench/<timestamp>

# Standalone verifier calibration against 16 hand-written true, false and unknowable notes (notes.mjs)
node examples/review-benchmark/bench.mjs --arm verify --check
node examples/review-benchmark/bench.mjs --arm verify --runs 3
```

## Earlier baseline series (planted single-commit mutations and verifier calibration)

For historical reference, the initial planted-mutation series on commit `8b525e8` (seven effective single-line mutations in [`bugs.mjs`](bugs.mjs), five runs per arm on `claude-sonnet-5-6` across all roles, 2026-12-30) showed the ceiling effect and duplicate-note waste that motivated the multi-scenario benchmark above:

| Metric (per run unless stated) | `single` | `team` (one vendor) |
| :--- | ---: | ---: |
| Planted defects found, mean (of 7) | 6.0 | 6.2 |
| Distinct true defects found, mean | 8.0 | 7.8 |
| Reported cost, mean (USD) | 0.78 | 2.10 |
| Wall-clock time, mean | 104 s | 233 s |

In that series the three reviewers posted 95 notes and the verifier kept 40 while dropping 55 duplicates. In the separate verifier-only test ([`notes.mjs`](notes.mjs), three runs on `claude-sonnet-5-6`, 2026-12-31), the current verifier prompt rejected 21 of 21 false notes and kept 21 of 21 true notes at a mean cost of $0.55 per run.

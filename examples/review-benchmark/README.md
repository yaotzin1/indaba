# Benchmark: one reviewer against a team with a verifier

This benchmark asks whether three reviewers and a verifier find more defects than one reviewer, and at what price.
The first series is under Results.

The reviewed change is commit `8b525e8` with eight defects planted into it ([`bugs.mjs`](bugs.mjs)). All eight together pass `pnpm typecheck` and the tests of the `cli`, `server`, `web` and `tui`
packages at that commit, so only reading the code finds them. The `single` arm is
one agent that may report 24 findings. The `team` arm is the workflow of [`../review/`](../review/) with every role on
`claude-code`, so both arms use the same runner and model.

The `mixed` arm, added after the first series, is that workflow unchanged: the `logic` reviewer runs on Antigravity
(`agy`) and the other three roles on `claude-code`. The harness names the Antigravity model
(`--agy-model`, `gemini-4-neon-high` unless given), because `agy` also offers Claude models. The first trial of this
arm named no model, so it does not show which one answered.

```bash
pnpm install && pnpm build
node examples/review-benchmark/bench.mjs --check      # no model: plants the defects and validates both workflows
node examples/review-benchmark/bench.mjs --runs 1     # one trial of each arm (`mixed` needs `agy`, signed in)
node examples/review-benchmark/bench.mjs              # 5 runs of each arm; `--arm single,team` leaves `mixed` out
```

Results go to `~/indaba-bench/<time>/`. Recorded per run: planted defects found, all findings, time, reported cost and
models. For the team it also records what the reviewers found before the verifier and what the verifier rejected.

A finding counts for a planted defect when it names the same file and either quotes the planted code (`marks` in
`bugs.mjs`) or points within eight lines of it. The trial run showed the need for the first rule: two findings described
planted defects with line numbers that were wrong by hundreds of lines. That is a guess about
meaning, so a person fills the `real` column of `adjudicate.csv`: it says whether a match is really that defect, and
whether a finding outside the planted ones is a true defect of the change or a false alarm.

## Fixed before the first run

Decide these before looking at results: 5 runs per arm, one model, and the team wins only if it finds more planted
defects on average without more false alarms per true finding. Changing `bugs.mjs` or a prompt starts the benchmark
again.

## Results (2026-12-30)

Five runs of each arm on Windows, every role on `claude-sonnet-5-6`. One trial of each arm before the series is not counted.

| Per run unless stated | `single` | `team` |
| :--- | ---: | ---: |
| Planted defects found, mean (of 8) | 6.0 | 6.2 |
| All distinct true defects found, mean | 8.0 | 7.8 |
| False alarms (all five runs) | 0 | 0 |
| Reported cost, mean (USD) | 0.78 | 2.10 |
| Time, mean | 104 s | 233 s |

Six planted defects were found by every run. `B4` was found by none, and `B5` by one `team` run. The verifier's findings
kept every planted defect that the reviewers had posted.

**The team was one model in four sessions.** The reviewers posted 95 notes and the verifier kept 40 findings. It rejected
the other 55, all as duplicates, so three reviewers with different areas mostly reported the same defects. Indaba is
meant for teams that mix agents from different vendors, and this benchmark did not test such a team. A likely
explanation is that sessions of one model tend to see and miss the same things, but that is a hypothesis: there is no
mixed team in these runs to compare with.

By the rule below, `team` wins: it found more planted defects on average and raised no false alarm. The difference is one
finding in ten runs, and `single` is ahead once true defects outside the planted list are counted. These runs therefore
show no advantage for the team, which cost 2.7 times as much. The rule was too weak to settle the question.

The findings outside the planted list were judged by an AI agent reading the code at `8b525e8`, without running it. The
rule asked for a person, and no person has judged them. The numbers come from the runner's output, and `results.json` is
not committed.

## Next series: a mixed team

Not run yet. All three arms run together, 5 runs each, with the planted defects and prompts of the first series. Fixed
before the first run of the series: `mixed` is better only if it finds on average at least one more distinct true defect
per run than both `single` and `team`, without more false alarms per true finding. The `logic` reviewer of `team` and of
`mixed` get the same prompt, so their own findings compare the two runners directly. Antigravity reports no cost, so a
`mixed` run has no total cost, and the sum of its three Claude calls is a lower bound.

## Verifier only: does it reject false notes?

The series above gave the verifier nothing false to reject. This test hands one verifier 17 notes written by hand
([`notes.mjs`](notes.mjs)): the eight planted defects, seven claims that the code disproves and two that no file can
settle. The notes are put into the prompt as data, so the board is not part of this test.

```bash
node examples/review-benchmark/bench.mjs --arm verify --check
node examples/review-benchmark/bench.mjs --arm verify --runs 3
node examples/review-benchmark/bench.mjs --arm verify --runs 3 --prompt-from origin/chore/verifier-unchecked
```

**B4 is not a real defect.** The first run of this test rejected the note about it, and a check of the engine agreed:
the parser refuses control characters in choices and extensions, so no such text from a workflow file can reach the page.
The only difference left is that a direction mark (U+200E or U+200F) typed by the person is echoed back to that person.
This explains why no reviewer reported B4 in any run. The planted defects that count are therefore seven, and the means of
the first series read 6.0 of 7 (one reviewer) and 6.2 of 7 (the team). The test now reports B4 and does not count it.

Fixed before the first run: the verifier earns its place if it rejects on average at least six of the seven
false notes and rejects none of the true ones (eight when the rule was written, seven without B4). The two unknowable notes are reported apart, and `unverified` is the
honest answer to them. The notes were written by an AI agent, and they may be easier to judge than the mistakes a real
reviewer makes.

### Results (2026-12-31)

`claude-sonnet-5-6` as the verifier, one trial run and then three runs with each prompt. B4 is not counted.

| Prompt | Runs | False notes rejected | True notes kept | Unknowable marked `unverified` | Mean cost |
| :--- | :--- | :--- | :--- | :--- | :--- |
| current, trial | 1 | 7 of 7 | 6 of 7 | 1 of 2 | $0.60 |
| current, series | 3 | 21 of 21 | 21 of 21 | 2 of 6 | $0.55 |
| with `unchecked` | 3 | 21 of 21 | 20 of 21 | 3 of 6 | $0.64 |

- **One reply with the `unchecked` prompt could not be read.** It had one `}` too many after the first finding. The
  script scored the run as failed, and Indaba marked the step `COMPLETED`, because nothing in the workflow checks the
  reply. The row above counts its verdicts as read after removing that character; without the run it reads 14 of 14,
  13 of 14 and 2 of 4.
- **The one true note that was rejected, B6, was rejected in two of seven runs.** In the run whose reason was read, the
  verifier said that the pending views disable Back. Two views do not.
- **By the rule above,** the three runs of the current prompt pass and the trial does not. The runs with `unchecked` do
  not pass either.
- **No improvement from `unchecked` shows at this size.** It does list what the verifier did not check, which a person
  can act on.

## Next series: traps

Not run yet. The verifier-only test used false notes written by hand. Here the reviewers can raise false alarms of their
own: `--traps` plants five pieces of correct code that look like defects ([`traps.mjs`](traps.mjs)) beside the planted
defects. [`traps-proof.mjs`](traps-proof.mjs) checks that each behaves as the code it replaces; T4 and T5 are checked over
the states that can reach them.

```bash
node examples/review-benchmark/traps-proof.mjs
node examples/review-benchmark/bench.mjs --traps --arm single,team --check
node examples/review-benchmark/bench.mjs --traps --arm single,team --runs 5
```

Fixed before the first run: the series says something about the verifier only if the reviewers of `team` raise at least
three notes on traps over all runs. The verifier passes if it removes at least two of every three such notes and rejects
no planted defect that a reviewer of its run found. The false alarms in the result of `single` and of `team` are compared
for each run. A match of a finding to a trap is made by quoted code or by line, so a person reads each one in
`adjudicate.csv` before it counts.

## Limits

This measures the review of a change. The reviewers were given the diff of the source files and could open the source to
check it, and all planted defects are in that diff. Nothing here shows whether a review finds damage in code that the
change does not touch.

Every role used one model from one vendor, so these runs say nothing about a team with different models.

It is one change in one repository. The defects were planted by an AI agent and are probably easier to see than
defects that reach a real review. Planted defects say nothing about kinds of defect that are not on the list.

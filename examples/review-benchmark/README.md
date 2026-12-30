# Benchmark: one reviewer against a team with a verifier

This benchmark asks whether three reviewers and a verifier find more defects than one reviewer, and at what price.
It has not been run yet, so it has no results.

The reviewed change is commit `8b525e8` with eight defects planted into it ([`bugs.mjs`](bugs.mjs)). All eight together pass `pnpm typecheck` and the tests of the `cli`, `server`, `web` and `tui`
packages at that commit, so only reading the code finds them. The `single` arm is
one agent that may report 24 findings. The `team` arm is the workflow of [`../review/`](../review/) with every role on
`claude-code`, so both arms use the same runner and model.

```bash
pnpm install && pnpm build
node examples/review-benchmark/bench.mjs --check      # no model: plants the defects and validates both workflows
node examples/review-benchmark/bench.mjs --runs 1     # one trial of each arm
node examples/review-benchmark/bench.mjs              # 5 runs of each arm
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

## Limits

It is one change in one repository. The defects were planted by an AI agent and are probably easier to see than
defects that reach a real review. Planted defects say nothing about kinds of defect that are not on the list.

# Self-review: Resume a failed or escalated run

> **Status**: not reviewed; nothing implemented. This feature is specified (stages 1 to 5) and has no code, so there is
> nothing to review against the seven dimensions yet.

Answer all seven at stage 8. See [`.agents/rules/review.md`](../../.agents/rules/review.md). Do not write answers for a review
that has not happened: leave the status above and the sections empty until it has.

## 1. Boundary and layering

## 2. Determinism and failure isolation

## 3. Public surface and semver

## 4. Security

## 5. Observability and honest numbers

## 6. Dependencies and packaging

## 7. Verification

```
<paste the actual output of: pnpm qa, and node scripts/check-workflow.mjs>
```

## Known gaps

<!-- What was deliberately left undone, and the condition that would justify doing it. -->

Recorded while specifying, to be carried into the real review:

- The size of a landing in real runs is not measured; the limits are starting values.
- Whether `RunBoard.replay` needs a marker for carried-over records is not established (T-07).
- Whether the shipped examples read a `.indaba/` file of an isolated worktree, or expand their graph, is not checked (T-10).
- Section 8 of `spec.md` is proposed, awaiting the maintainer.

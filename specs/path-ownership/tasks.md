# Tasks: Path ownership

Ordered domain first, infrastructure second, CLI/TUI/web third, example and documentation last. Each task is
independently checkable with `pnpm vitest run`.

- [x] **T-01 (`@indaba/core` domain types, matching, parsers, `Timer`, `RunBoard`, and `RunState`):**
  - Add `owners` to `WorkflowDefinition`; add `workflow/ownership.ts` (`ownerOf`, `roleOwnsPath`, `mayRoleChangePath`).
  - Add `BoardKind.ChangeRequest`, `BoardKind.RequestAnswer`, `ENGINE_ONLY_KINDS`; exempt engine-only kinds from
    `RunBoard` entry/char caps and exclude them from `buildDigest`.
  - Extend `parseIntent` for `REQUEST <owner>: <text>` (cap 5, `ignoredRequests`); add `mesh/ownership.ts`
    (`MAX_REQUESTS_PER_CALL`, `RequestOutcome`, `OwnerAnswer`, `parseOwnerAnswer`, `ContestDecision`,
    `parseContestDecision`, `ownershipIntentInstruction`).
  - Add `Timer` interface to `support/index.ts`; add `OwnershipRequestView` and `ownershipRequests` to
    `web-contract/run.ts`; export all new symbols from `packages/core/src/index.ts`.
  - Unit tests in `packages/core/test/ownership.test.ts`, plus updates to `board.test.ts` and `intent.test.ts`.

- [x] **T-02 (`@indaba/engine` parser, validator, schema, config, `SystemTimer`, `splitDiffByPaths`, permissions):**
  - Parse and validate `owners` in `parser.ts` and `validator.ts` (errors on unknown role, shell role, empty list,
    unconfined path, duplicate literal path; warning on overlapping globs).
  - Add `owners` to `editor/schema.ts` and sync `packages/web/test/workflow-schema.json`.
  - Add `ownership.contest_timeout_seconds` (default 900) to `config/project-config.ts`.
  - Add `SystemTimer` to `observability/system.ts`.
  - Add `workspace/diff-split.ts` (`splitDiffByPaths`, `diffPaths`) and export from `packages/engine/src/index.ts`.
  - Extend `engine/permissions.ts` and `StepExecutor.mcpIssues` for owner-only roles (AC-15).
  - Unit & real-git integration tests in `packages/engine/test/ownership-config.test.ts` and `diff-split.test.ts`.

- [x] **T-03 (`@indaba/engine` ownership runtime, intent/negotiation filtering, landing deferral, contests, spans, logs):**
  - Implement `engine/ownership.ts` (`OwnershipCoordinator`): per-owner FIFO queue in board `seq` order, owner
    call execution in worktree fork, owner guards resolution, 1-retry scope check (AC-12), owner landing & conflict
    resolution, requester contest check + contest debate + arbiter + `Timer` timeout (AC-09, AC-14), withdrawal on
    cancel/fail/reset, `indaba.ownership.call` spans (AC-17), and `engine.ownership` structured logs with zero
    agent text (AC-18).
  - Update `StepExecutor.intent`, `Coordination`, `Resolver`, and `WorkflowEngine` for AC-05..AC-15 (including
    `limit === 1` forking when `owners` is present, AC-07 deferral + continuation, AC-07a/AC-08 failure reason,
    `ownerQueue` admission via `admit`, and `WorkflowEngineOptions.timer`/`contestTimeoutSeconds`/`logger`).
  - Update `trace/view.ts` and `trace/plain.ts` to reduce and format `indaba.ownership.call` spans and open/settled
    requests.
  - Comprehensive deterministic engine tests in `packages/engine/test/ownership-engine.test.ts` covering AC-01
    through AC-18 (including fake `Timer` timeout, 1 contest max, 5-request cap, owner-only role preflight,
    `limit === 1`, parallel intent requests, post-work landing requests, AC-07 continuation, AC-08 failure,
    withdrawal on retry/cancel, and secret redaction).

- [x] **T-04 (`indaba` CLI, `@indaba/tui`, and `@indaba/web` views):**
  - Wire `SystemTimer`, `ProjectConfig.ownership.contestTimeoutSeconds`, and `logger` in `cli/engine-factory.ts`
    and `cli/main.ts`; display owners in `cli/plan-explain.ts`.
  - Update `tui/board-state.ts`, `tui/board-screen.ts` (unique glyph + ASCII mark for `change_request` and
    `request_answer`), and `tui/screen.ts` (display open/settled ownership requests).
  - Update `web/messages.ts`, `web/ui/RunScreen.ts`, and `web/ui/StepPanel.ts` to display open/settled ownership
    requests.
  - Tests in `packages/cli/test/`, `packages/tui/test/`, and `packages/web/test/`.

- [x] **T-05 (Example workflow, documentation, site rebuild, verification, and self-review):**
  - Add `examples/path-ownership.workflow.ai.yml` and validate it with the built CLI.
  - Update `docs/workflow-format.md`, `docs/parallel-steps.md`, `docs/roadmap.md`, `CHANGELOG.md`,
    `specs/DEPENDENCY_MAP.md`, and `specs/path-ownership/spec.md` (check off ACs and update status).
  - Rebuild site (`pnpm site`), run all verification gates (`pnpm qa`, `pnpm build`, `node scripts/check-workflow.mjs`,
    `node scripts/security-audit.mjs --source`, `node scripts/build-site.mjs --check`, `node --test scripts/*.test.mjs`),
    and complete `specs/path-ownership/review.md`.

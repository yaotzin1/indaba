# Implementation plan: Path ownership

> **Stage 3 plan** for [`spec.md`](spec.md) and [`api-surface.md`](api-surface.md).
> **Stage 5 audit**: completed before coding. No `node:` imports or I/O in `@indaba/core`, no new runtime
> dependencies, deterministic queue/admission/timer design (`SystemTimer` isolated in `observability/system.ts`),
> bounded requests (max 5), bounded owner retries (1), bounded contests (1 + `Timer`), all agent text cleaned,
> redacted, and `| `-fenced, and zero agent text in structured logs.

## 1. Domain layer (`@indaba/core`)

1. **Workflow model (`packages/core/src/workflow/model.ts`)**
   - Add `readonly owners?: Readonly<Record<string, readonly string[]>>` to `WorkflowDefinition`.
2. **Owned-path matching (`packages/core/src/workflow/ownership.ts`)**
   - `ownerOf(path, owners)`: normalizes `path` (`\` -> `/`, strips leading `./`, rejects empty/absolute/`..`),
     returns the first matching role in `Object.entries(owners)` declaration order.
   - Pattern matching: for a concrete file path (no wildcard, no trailing `/`), glob patterns use `matchesGlob`
     and literal/directory patterns use exact or directory-prefix match; when `path` itself is a glob or directory
     (for example from an `INTENT` or `SPLIT` line), share `pathsMeet` from `mesh/intent.ts`.
   - `roleOwnsPath(role, path, owners)` and `mayRoleChangePath(role, path, owners)`: a role may change `path`
     when `role` itself owns `path` or no role owns `path`.
3. **Board kinds & engine-only cap exemption (`packages/core/src/mesh/board.ts`, `board-digest.ts`)**
   - Add `BoardKind.ChangeRequest = 'change_request'` and `BoardKind.RequestAnswer = 'request_answer'`.
   - Export `ENGINE_ONLY_KINDS = [BoardKind.Intent, BoardKind.Contract, BoardKind.ChangeRequest, BoardKind.RequestAnswer]`.
   - In `RunBoard`: exempt `source === 'engine'` entries of `ENGINE_ONLY_KINDS` from `maxEntries`/`maxChars` and
     `this.full` (counting only non-engine-only posts toward truncation caps, both live and on `replay`), and
     refuse `source === 'agent'` posts of `ENGINE_ONLY_KINDS`.
   - In `buildDigest`: exclude all `ENGINE_ONLY_KINDS`.
4. **Intent requests & owner/contest parsers (`packages/core/src/mesh/intent.ts`, `mesh/ownership.ts`)**
   - Extend `parseIntent(stepId, text, options?)` to parse `REQUEST <owner role>: <what and why>` lines when
     `options?.owners` is non-empty:
     - accepts only known owner roles (excluding `options.stepRole` if set), non-empty cleaned text bounded to
       `MAX_REQUEST_CHARS` (1000);
     - accepts at most `options.maxRequests ?? MAX_REQUESTS_PER_CALL` (5) requests; additional `REQUEST` lines are
       ignored and counted in both `ignored` and `ignoredRequests`.
   - Create `packages/core/src/mesh/ownership.ts`:
     - `MAX_REQUESTS_PER_CALL = 5`, `RequestOutcome`, `OwnerAnswer`, `ContestDecision`;
     - `parseOwnerAnswer(text)`: recognizes `REJECT: <reason>` paired with `INSTEAD: <alt>` -> `rejected`;
       incomplete rejection (only one of `REJECT:` / `INSTEAD:`, or empty value) or blank text -> `unreadable`;
       otherwise -> `changed` (the engine verifies the fork actually produced a diff);
     - `parseContestDecision(text)`: recognizes `CONTEST: <reason>` -> `{ contest: true, reason }`; otherwise
       `{ contest: false }`;
     - `ownershipIntentInstruction(owners, stepRole?)`: builds the owned-paths prompt section listing each other
       role's owned paths and explaining `REQUEST <owner role>: <what and why>`.
5. **Injected timer (`packages/core/src/support/index.ts`)**
   - Add `export interface Timer { after(ms: number, signal: AbortSignal): Promise<void>; }`.
6. **Run view contract (`packages/core/src/web-contract/run.ts`)**
   - Add `OwnershipRequestView`, optional `RunState.ownershipRequests`, and `'ownership'` to `SpanOwner.kind`.

## 2. Infrastructure layer (`@indaba/engine`)

1. **Parser, validator, and JSON schema (`parser/parser.ts`, `parser/validator.ts`, `editor/schema.ts`)**
   - Parse top-level `owners` mapping in `WorkflowParser.parse` (must be a mapping of role -> non-empty list of
     project-relative path strings; reject non-mapping, empty list, non-string, or path leaving project with
     `isProjectRelative`).
   - Validate in `WorkflowValidator.validate`:
     - every role in `owners` exists in `workflow.roles` and does not name the `shell` runner;
     - no two roles own the exact same normalized literal path (error naming both roles and the path).
   - Warn in `WorkflowValidator.warnings`:
     - two owner roles whose patterns/globs may overlap (by `pathsMeet`, excluding exact literal duplicates
       already reported as errors).
   - Update `editor/schema.ts` to declare top-level `owners` (and sync `packages/web/test/workflow-schema.json`).
2. **Project config (`config/project-config.ts`)**
   - Add `'ownership'` to `PROJECT_CONFIG_SECTIONS`, `DEFAULT_CONTEST_TIMEOUT_SECONDS = 900`, `ResolvedOwnership`,
     and `ProjectConfig.ownership` (`ownership.contest_timeout_seconds`, integer `>= 1`).
3. **SystemTimer (`observability/system.ts`)**
   - Implement `SystemTimer implements Timer` (lives in `DETERMINISTIC_EDGE_FILES`, clears `setTimeout` on abort).
4. **Diff splitting (`workspace/diff-split.ts`, `engine/resolution.ts`)**
   - `splitDiffByPaths(diff, match)` splits git unified diffs (`diff --git ...`) into `{ matched, rest }` while
     handling quoted paths, spaces, binary diffs, additions, deletions, and renames (a rename matching either old
     or new path goes into `matched`).
   - `diffPaths(diff)` returns all unique project-relative paths touched by a diff (used by ownership checks and
     `resolution.ts`).
5. **Preflight permissions for owner-only roles (`engine/permissions.ts`, `engine/step-executor.ts`)**
   - Check owner roles declared in `workflow.owners` that have no step referencing them (AC-15) in
     `checkPermissions`, `fullAccessSteps`, `applyRunBounds`, and `mcpIssues`.
6. **Ownership runtime (`engine/ownership.ts`, `engine/coordination.ts`, `engine/resolution.ts`, `engine/step-executor.ts`, `engine/workflow-engine.ts`)**
   - **`OwnershipCoordinator` (`packages/engine/src/engine/ownership.ts`)**: encapsulates the request ledger,
     per-owner FIFO queue (in board `seq` order), running-owner tracking (at most one active call per owner),
     board posting (`change_request`, `request_answer`), structured logging (`engine.ownership`, zero agent text,
     AC-18), owner call execution (AC-10..AC-13), 1-retry scope enforcement (AC-12), owner-call landing & conflict
     resolution, contest flow with `Timer` bound (AC-09, AC-14), and withdrawal on requester cancel/fail/reset.
   - **Intent calls (`StepExecutor.intent`, `Coordination`)**:
     - Pass owned-paths instruction, settled prior outcomes, and ignored-request overflow feedback into intent
       prompts when `workflow.owners` is non-empty.
     - Strip paths owned by other roles from `intent.paths` before posting `BoardKind.Intent` and before
       `mustWait` / `meets` (AC-05).
     - Pass `mayChange` into `parseContract` in `Coordination.negotiate` (AC-05).
     - When `intent.requests` is non-empty, return `{ kind: 'requests', ... }` so `WorkflowEngine` enqueues the
       requests in topological order (AC-10), frees the step's slot, opens `indaba.step.wait`, and re-admits the
       step once all its requests settle (AC-06).
   - **Single-step and parallel landing (`WorkflowEngine`, `Resolver`)**:
     - Whenever `workflow.owners` is non-empty and `isForkable(run)`, run isolated steps in forks even when
       `limit === 1` (AC-08).
     - On first landing of a non-owner step whose diff touches owned paths (AC-07):
       - do not land anything;
       - split owned parts per owner (up to 5 owners, declaration order) via `splitDiffByPaths` and keep `ownDiff`;
       - enqueue `change_request`s, transition `Validating -> Failed -> Pending` (without consuming `max_retries`),
         free the slot, and open `indaba.step.wait`;
       - when settled, re-admit directly into the AC-07 continuation pass (fresh fork of run worktree with accepted
         changes, prompt carrying `ownDiff` + settled outcomes).
     - On an AC-07 continuation landing OR a `parallel-steps` conflict resolution (`Resolver.resolve`) that touches
       an owned path (AC-07a, AC-08): fail immediately with
       `change request to <owner> not granted: <outcome and reason>` and let `on_failure` apply.
   - **Owner admission (`WorkflowEngine` main loop)**:
     - Pass `ownerQueue: ownership.readyOwners()` into `admit(...)`.
     - Handle `{ kind: 'owner', role }` admissions by launching the owner's next queued request in `pool` under
       id `owner:<role>:<seq>` (taking a slot under `limit`).
     - On step reset (`RetryStep`), failure, or run cancellation, withdraw all open requests of affected steps
       (section 5).
7. **Trace reducer and plain view (`trace/view.ts`, `trace/plain.ts`)**
   - Track `indaba.ownership.call` spans in `reduceRun` (adding/updating `state.ownershipRequests` and attributing
     child runner costs to `state.cost`).
   - Show open and settled ownership requests in `formatPlain`.

## 3. CLI, TUI, and Web views (`indaba`, `@indaba/tui`, `@indaba/web`)

1. **CLI (`packages/cli/src/engine-factory.ts`, `packages/cli/src/main.ts`, `packages/cli/src/plan-explain.ts`)**
   - Pass `timer: new SystemTimer()`, `contestTimeoutSeconds` (from `readProjectConfig`), and `logger` to
     `WorkflowEngine`.
   - Show declared `owners` in `plan` / `plan --explain` output when present.
2. **TUI (`packages/tui/src/board-state.ts`, `packages/tui/src/board-screen.ts`, `packages/tui/src/screen.ts`)**
   - Add `'change_request'` and `'request_answer'` to `BOARD_KINDS` and `KIND_MARKS` (unique Unicode glyph and
     unique ASCII character!).
   - Show open/settled ownership requests on steps in `screen.ts`.
3. **Web (`packages/web/src/messages.ts`, `packages/web/src/ui/RunScreen.ts`, `packages/web/src/ui/StepPanel.ts`, `packages/web/test/workflow-schema.json`)**
   - Render open and settled ownership requests on the run panel and step panel, and update the schema snapshot.

## 4. Example, docs, and verification

1. Add runnable example `examples/path-ownership.workflow.ai.yml`.
2. Update `docs/workflow-format.md`, `docs/parallel-steps.md`, `docs/roadmap.md`, `CHANGELOG.md`,
   `specs/DEPENDENCY_MAP.md`, and rebuild site (`pnpm site`).
3. Run `pnpm qa`, `pnpm build`, `node scripts/check-workflow.mjs`, `node scripts/security-audit.mjs --source`,
   `node scripts/build-site.mjs --check`, `node --test scripts/*.test.mjs`, and fill `specs/path-ownership/review.md`.

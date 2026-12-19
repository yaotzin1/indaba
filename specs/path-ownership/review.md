# Self-review: Path ownership

> **Status**: completed on `feat/path-ownership` (2026-12-19, Windows 11, Node 22, pnpm 9).

## 1. Boundary and layering

Nothing under `packages/core/src` imports a `node:` module, a third-party package, or another Indaba package
(`packages/core/test/architecture.test.ts` passed). Owned-path matching (`ownerOf`, `roleOwnsPath`, `mayRoleChangePath`),
the `REQUEST`/`REJECT`/`INSTEAD`/`CONTEST` parsers (`parseIntent`, `parseOwnerAnswer`, `parseContestDecision`,
`ownershipIntentInstruction`), `BoardKind.ChangeRequest` and `BoardKind.RequestAnswer` (`ENGINE_ONLY_KINDS`), the
`Timer` interface, and `OwnershipRequestView` all live in `@indaba/core`. Filesystem, worktree, diff splitting
(`splitDiffByPaths`), `SystemTimer`, `ProjectConfig.ownership`, `OwnershipCoordinator`, and tracing live in
`@indaba/engine` (`packages/engine/test/layers.test.ts` passed). Concrete runner wiring stays in `packages/cli`
(`packages/cli/test/layers.test.ts` passed), and no built-in received privileged access unavailable to plugins.

## 2. Determinism and failure isolation

Decision logic never reads the wall clock, randomness, or `process.env`. Contest timeouts use the injected `Timer`
interface (`WorkflowEngineOptions.timer`, defaulting to `SystemTimer` in `packages/engine/src/observability/system.ts`,
which is in `DETERMINISTIC_EDGE_FILES`); `ownership-engine.test.ts` verifies timeout handling deterministically with a
`FakeTimer`. Ties and queues are deterministic: `ownerOf` checks roles in `owners` declaration order; multi-owner
landing splits follow `owners` declaration order; same-turn parallel intent requests are written in topological order
of requesting steps; owner calls run one at a time per owner in board `seq` order via `admit`'s `ownerQueue`. Every
bound is enforced: at most 5 requests per call (`MAX_REQUESTS_PER_CALL`), at most 1 retry on owner out-of-scope edits
(AC-12), at most 1 contest per rejected request (AC-14) with a non-contestable second owner call, and 1 AC-07
continuation per landing (touching owned paths again fails under AC-08). Every forked worktree (step forks and owner
forks) is removed in `finally`, and `SystemTimer` clears its timer handle on `AbortSignal`.

## 3. Public surface and semver

Classification: **minor** (below 1.0), recorded in [`api-surface.md`](api-surface.md) and [`CHANGELOG.md`](../../CHANGELOG.md).
Workflows without `owners` parse, validate, and run identically to before (AC-02). Every new type in a public signature
is exported from its package barrel (`@indaba/core`: `ownerOf`, `roleOwnsPath`, `mayRoleChangePath`, `RequestOutcome`,
`OwnerAnswer`, `parseOwnerAnswer`, `ContestDecision`, `parseContestDecision`, `MAX_REQUESTS_PER_CALL`,
`ownershipIntentInstruction`, `ParseIntentOptions`, `BoardKind.ChangeRequest`, `BoardKind.RequestAnswer`,
`ENGINE_ONLY_KINDS`, `Timer`, `OwnershipRequestView`; `@indaba/engine`: `splitDiffByPaths`, `diffPaths`, `SystemTimer`,
`ResolvedOwnership`, `resolveOwnership`, `DEFAULT_CONTEST_TIMEOUT_SECONDS`, `PROJECT_CONFIG_SECTIONS` gaining
`'ownership'`, `WorkflowEngineOptions.timer`/`contestTimeoutSeconds`/`logger`). The two new `BoardKind` members and
`PROJECT_CONFIG_SECTIONS` entry are named in `CHANGELOG.md`.

## 4. Security

No untrusted data reaches a shell, path, URL, or log. `owners` paths are validated at parse time with
`isProjectRelative` (rejecting empty, absolute, drive-letter, and `..` paths) and owner roles using the `shell` runner
are refused. `splitDiffByPaths` parses git diff text purely without invoking git or touching disk, and routes any
rename touching an owned path on either side into `matched`. Requests, diffs, `REJECT`/`INSTEAD` replies, contest
reasons, and owner summaries are cleaned, bounded (`MAX_INTENT_CHARS` / `MAX_DIFF_CHARS` / `MAX_REQUEST_NOTE_CHARS`),
redacted through the run's redactor, and `| `-fenced whenever entering a prompt. Structured `engine.ownership` logs
carry fixed sentences with `{ taskId, stepId, owner, request, outcome }` only and zero agent text (tested with a
planted secret in `ownership-engine.test.ts`). Owner-only roles are checked by preflight permissions and MCP checks
before any run starts (AC-15).

## 5. Observability and honest numbers

Owner calls emit `indaba.ownership.call` spans under the root span with `indaba.ownership.owner`,
`indaba.ownership.request`, `indaba.ownership.requester`, optional `indaba.ownership.requester_span_id`, and
`indaba.ownership.outcome` (AC-17). Child runner spans under `indaba.ownership.call` feed into `RunState.cost` using
measured prices or unknown-call counts (never invented zeroes). Open and settled requests appear on `RunBoard`
(`change_request` and `request_answer`, engine-only and cap-exempt), in `watch --plain`, in the TUI dashboard detail
and board panes, and in the web run screen and step panel (AC-16). Failure messages name the owner, outcome, and
reason (`change request to <owner> not granted: ...`).

## 6. Dependencies and packaging

No runtime, optional, or dev dependency was added (`package.json` and `pnpm-lock.yaml` are unchanged). `specs/`,
`examples/`, `.agents/`, and `.indaba/` remain excluded from published package tarballs by each package's `files`
allowlist. `pnpm build` succeeded across all packages (including `@indaba/web`), and the built `indaba` CLI validated
and explained `examples/path-ownership.workflow.ai.yml` cleanly.

## 7. Verification

Verified natively on Windows 11 (Node 22, pnpm 9). Linux and macOS runs will execute in CI on the pull request.
New tests covering every AC live in `packages/core/test/ownership.test.ts`, `packages/engine/test/diff-split.test.ts`,
`packages/engine/test/ownership-config.test.ts`, `packages/engine/test/ownership-engine.test.ts`,
`packages/cli/test/main.test.ts`, `packages/tui/test/screen.test.ts`, and `packages/web/test/ui.test.ts`.

```text
$ pnpm lint && pnpm typecheck
Checked 609 files in 1080ms. Fixed 1 file. Found 35 warnings. Found 1 info.
tsc -p tsconfig.json --noEmit && tsc -p packages/web/tsconfig.json -> exit 0

$ pnpm vitest run --coverage --testTimeout 60000 --maxWorkers 4
Test Files  266 passed (266)
     Tests  4953 passed | 6 skipped (4959)
All files          |   95.93 |    91.13 |   96.47 |   96.11 |

$ node scripts/validate-skills.mjs
All 23 skills validated successfully! (0 Security Threats / 0 Syntax Errors)
$ node scripts/sync-claude-skills.mjs --check
.claude/skills is in sync (23 skills)
$ node scripts/sync-agent-docs.mjs --check
AGENTS.md, GEMINI.md and the cycle file are in sync (4 tracks, 8 stages, 23 skills, 9 gates, 20 rules)
$ node scripts/check-workflow.mjs
workflow.ai.yml matches the repository
$ node scripts/security-audit.mjs --source
security audit: no findings (source, manifests, tsconfig, biome.json)
$ node scripts/build-site.mjs --check
site: every page of docs/ is on the site (32 in the navigation)
$ node --test scripts/*.test.mjs
# tests 136 / # pass 135 / # fail 0 / # skipped 1

$ pnpm build && node packages/cli/dist/bin.js validate examples/path-ownership.workflow.ai.yml
path-ownership is valid (3 steps, 2 roles).
$ pnpm audit --audit-level low
No known vulnerabilities found
$ pnpm smoke
smoke-pack: 6 packages packed and audited; indaba 0.8.0-alpha.0 carries @indaba/tui, boots without @indaba/server, and the installed server finds its page
```

## Known gaps

- Interactive owner-request waivers or approvals across runs remain out of scope (non-goal section 4 of `spec.md`), and
  Linux/macOS matrix verification runs in GitHub Actions once the pull request is opened.

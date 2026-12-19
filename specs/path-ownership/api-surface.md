# API surface contract: Path ownership

> **Stage 3 contract (frozen for implementation).** Confirmed against [`spec.md`](spec.md) (C-01 to C-04 confirmed
> 2026-10-27) and the existing codebase (`parallel-steps`, `run-blackboard`, `workflow-engine`, `tui`, `web`).

## Semver classification

**minor** (below 1.0).

Reasoning: `owners` is optional and a workflow without it parses, validates, and runs identically to today (AC-02).
`Intent.requests` is already declared optional by `parallel-steps`. `Timer`, `SystemTimer`, `ownerOf`, `parseOwnerAnswer`,
`parseContestDecision`, `splitDiffByPaths`, `WorkflowEngineOptions.timer`, `WorkflowEngineOptions.contestTimeoutSeconds`,
`WorkflowEngineOptions.logger`, `OwnershipRequestView`, and `RunState.ownershipRequests` are additive. The two new
`BoardKind` members (`change_request`, `request_answer`) and `PROJECT_CONFIG_SECTIONS` member (`ownership`) are minor
additions below 1.0 and are named in `CHANGELOG.md`.

## Public symbols added

| Export (package, module) | Kind | Signature |
| :--- | :--- | :--- |
| `@indaba/core` (`workflow/model.ts`) | field | `WorkflowDefinition.owners?: Readonly<Record<string, readonly string[]>>` (role to project-relative paths or globs) |
| `@indaba/core` (`workflow/ownership.ts`) | function | `ownerOf(path: string, owners: Readonly<Record<string, readonly string[]>>): string \| undefined` |
| `@indaba/core` (`workflow/ownership.ts`) | function | `roleOwnsPath(role: string \| undefined, path: string, owners: Readonly<Record<string, readonly string[]>>): boolean` |
| `@indaba/core` (`workflow/ownership.ts`) | function | `mayRoleChangePath(role: string \| undefined, path: string, owners: Readonly<Record<string, readonly string[]>>): boolean` |
| `@indaba/core` (`mesh/ownership.ts`) | constant | `MAX_REQUESTS_PER_CALL = 5` |
| `@indaba/core` (`mesh/ownership.ts`) | type | `RequestOutcome = 'accepted' \| 'rejected' \| 'failed' \| 'withdrawn'` (spec AC-04) |
| `@indaba/core` (`mesh/ownership.ts`) | type | `OwnerAnswer = { readonly kind: 'rejected'; readonly reason: string; readonly instead: string } \| { readonly kind: 'changed' } \| { readonly kind: 'unreadable' }` |
| `@indaba/core` (`mesh/ownership.ts`) | function | `parseOwnerAnswer(text: string): OwnerAnswer` (AC-11 to AC-13) |
| `@indaba/core` (`mesh/ownership.ts`) | type | `ContestDecision = { readonly contest: false } \| { readonly contest: true; readonly reason: string }` |
| `@indaba/core` (`mesh/ownership.ts`) | function | `parseContestDecision(text: string): ContestDecision` (AC-14) |
| `@indaba/core` (`mesh/ownership.ts`) | function | `ownershipIntentInstruction(owners: Readonly<Record<string, readonly string[]>>, stepRole?: string): string` (AC-05) |
| `@indaba/core` (`mesh/board.ts`) | enum members | `BoardKind.ChangeRequest = 'change_request'`, `BoardKind.RequestAnswer = 'request_answer'`, engine-written only (AC-16) |
| `@indaba/core` (`mesh/board.ts`) | constant | `ENGINE_ONLY_KINDS: readonly BoardKind[]` (`intent`, `contract`, `change_request`, `request_answer`) |
| `@indaba/core` (`support/index.ts`) | interface | `Timer { after(ms: number, signal: AbortSignal): Promise<void> }` (AC-09) |
| `@indaba/core` (`web-contract/run.ts`) | interface | `OwnershipRequestView { readonly id: string; readonly stepId: string; readonly owner: string; readonly status: 'open' \| RequestOutcome; readonly startedAt: string; readonly endedAt?: string \| undefined }` |
| `@indaba/core` (`web-contract/run.ts`) | field | `RunState.ownershipRequests?: readonly OwnershipRequestView[]` |
| `@indaba/engine` (`config/project-config.ts`) | constant | `DEFAULT_CONTEST_TIMEOUT_SECONDS = 900` |
| `@indaba/engine` (`config/project-config.ts`) | interface | `ResolvedOwnership { readonly contestTimeoutSeconds: number }` |
| `@indaba/engine` (`config/project-config.ts`) | field | `ProjectConfig.ownership: ResolvedOwnership`, always present, default filled |
| `@indaba/engine` (`config/project-config.ts`) | constant change | `PROJECT_CONFIG_SECTIONS` gains `'ownership'` |
| `@indaba/engine` (`observability/system.ts`) | class | `SystemTimer implements Timer` |
| `@indaba/engine` (`engine/workflow-engine.ts`) | fields | `WorkflowEngineOptions.timer?: Timer`, `WorkflowEngineOptions.contestTimeoutSeconds?: number`, `WorkflowEngineOptions.logger?: Logger` |
| `@indaba/engine` (`workspace/diff-split.ts`) | function | `splitDiffByPaths(diff: string, match: (path: string) => boolean): { readonly matched: string; readonly rest: string }` |
| `@indaba/engine` (`workspace/diff-split.ts`) | function | `diffPaths(diff: string): readonly string[]` |

## Public symbols changed

| Name | Before | After | Impact |
| :--- | :--- | :--- | :--- |
| `Intent` (`@indaba/core`) | `requests?` declared, always absent | filled from `REQUEST <owner>: <text>` lines when `owners` are passed to `parseIntent` | none: the field is part of the `parallel-steps` contract |
| `parseIntent` (`@indaba/core`) | `parseIntent(stepId, text)` returning `{ intent, ignored }` | optional 3rd parameter `options?: ParseIntentOptions` (`{ owners?: readonly string[]; stepRole?: string; maxRequests?: number }`); returns `{ intent, ignored, ignoredRequests?: number }` | additive; 2-argument calls behave identically |
| `SpanOwner.kind` (`@indaba/core`) | `'root' \| 'step' \| 'runner' \| 'wait' \| 'other'` | adds `'ownership'` (internal reducer bookkeeping) | additive |

## Removed or deprecated

None.

## Workflow schema, CLI, events and attributes

| Surface | Name | Change |
| :--- | :--- | :--- |
| workflow file | top-level `owners` | added (`Record<role, string[]>`) |
| `indaba.config` | `ownership.contest_timeout_seconds` | added (integer >= 1, default `900`) |
| JSON schema | `owners`, `board.read.kinds` | added `owners` property; `BoardKind` gains `change_request`, `request_answer` |
| prompt | `REQUEST`, `REJECT`, `INSTEAD`, `CONTEST`, owned-paths section of intent instruction | added |
| span | `indaba.ownership.call` under root span with `indaba.ownership.owner`, `indaba.ownership.request`, `indaba.ownership.requester`, `indaba.ownership.requester_span_id` (when available), `indaba.ownership.outcome` | added |
| board | `change_request`, `request_answer` | added; engine-written only, excluded from digests and agent entry/char caps |
| log records | `engine.ownership` (`info`) on each request, answer, and contest with `taskId`, `stepId`, `owner`, `request`, `outcome` and zero agent text (AC-18) | added |

## Defaults introduced or changed

| Option | Old default | New default |
| :--- | :--- | :--- |
| contests per request | (none) | 1 (spec C-04) |
| requests per intent call or landing | (none) | 5 (`MAX_REQUESTS_PER_CALL`, spec AC-09) |
| `ownership.contest_timeout_seconds` | (none) | 900 (`DEFAULT_CONTEST_TIMEOUT_SECONDS`, spec AC-09) |

## Checks

- [x] Every type appearing in a new public signature is itself public (or deliberately marked `@internal` and not re-exported from the package index)
- [x] Implementations are not exported for subclassing; the extension point is an interface
- [x] Collections are typed precisely and read-only where they are not mutated (`readonly T[]`, `Readonly<Record<string, V>>`)
- [x] `pnpm qa` (Biome, `tsc` strict, Vitest) passes with no suppression comment

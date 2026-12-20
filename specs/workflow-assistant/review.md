# Self-review: Workflow assistant

> **Status**: self-review done on 2026-12-21, by the author of the change (not a separate reviewer).

## 1. Boundary and layering

The pure parts are in `@indaba/core` (`parseAssistantReply`, `classifyEdit`, the contract types and the limits) and import nothing outside it. The behaviour is in `@indaba/engine` (`AssistantSession`, the pack, the profiles parse, `applyAll`, `selectAccepted`, `explainGuard`), which the page does not import, so a terminal view or the command line could call the same functions (AC-20). The server only knows the `AssistantControl` interface; the control, the profiles file lookup, the confined file reads and the temporary folders are in `indaba` (`packages/cli/src/run-control/assistant*.ts`). The page owns words and confirmation steps. The layers tests of every package pass, including the rule that the page imports only types and pure functions of core.

## 2. Determinism and failure isolation

The session gets its runners, tracer, logger and checker injected and reads no clock, random value or environment variable; ids come from an injected function. A malformed reply, a failed repair, a timeout and a cancellation each end the turn with a refusal or an error and never throw out of `send`; the draft is the page's and is never touched by a failed call. The repair call carries only the failure, never the earlier attempts. A sixth question in one request is a refusal.

## 3. Public surface and semver

Minor: new exports, new optional server option and resources, a new optional per-user file, new span attributes, a new `files` entry of the `indaba` package; nothing that exists changes behaviour. The as-shipped differences from the first `api-surface.md` are listed in its last section. The spec edits that belong to other specs (`web-app` C-19, `web-app-actions` C-03) are listed there and were not made here, because those specs belong to the web-app work.

## 4. Security

The model's output is parsed against closed shapes and its errors are fixed sentences that never quote it; the page shows every reply as text. The model runs at `read`, in an empty temporary folder, and only a runner that declares `read` through `PermissionCapable` is offered (AC-21, with a test). A high-impact edit is decided from the edit and the draft, never from the model's reason, and is accepted by itself; the server refuses an accept that names a high-impact edit as part of a group. Added files are read after `realpath` confinement to the served root and are refused if absolute, containing `..`, linked out, a folder, binary or over 512 KiB. A profile key that looks like a credential is a problem that names the key and never repeats the value. The profiles file is per user, so a project cannot carry a profile. `node scripts/security-audit.mjs --source` passes with no suppression. Over the real server I checked: a missing token gives 401, a write without the page's origin is refused, an unconfirmed start gives 409, `../etc/passwd` as a document gives 422, and a profile whose runner does not declare `read` is left out and named in the problems.

## 5. Observability and honest numbers

Spans carry counts and the kind of the profile only; a test uses a sentinel string in the draft, the message and a document and checks that it appears in no span and no log record. Tokens and cost are summed over the calls of a turn and are unknown (absent, shown as "unknown") if any call did not report them; none is estimated. The panel shows both.

## 6. Dependencies and packaging

No dependency added. The documentation pack is built from `docs/workflow-format.md` and two examples that `scripts/stage-assistant-docs.mjs` stages into the `indaba` tarball at `prepack`; `pnpm smoke` fails if `assistant-docs/workflow-format.md` is missing from the packed tarball. `@indaba/server` ships the page, which now includes the panel.

## 7. Verification

Run on the branch `feat/workflow-assistant` after the last code change, with Node 22 and pnpm 9 on Linux:

```
pnpm qa            exit 0   Test Files 293 passed (293); Tests 5414 passed | 8 skipped (5422)   (coverage floor met)
pnpm e2e           exit 0   Test Files 18 passed (18); Tests 53 passed (53)
pnpm smoke         exit 0   smoke-pack: 6 packages packed and audited
node scripts/validate-skills.mjs            exit 0
node scripts/sync-claude-skills.mjs --check exit 0
node scripts/sync-agent-docs.mjs --check    exit 0
node scripts/check-workflow.mjs             exit 0
node scripts/security-audit.mjs --source    exit 0
node scripts/build-site.mjs --check         exit 0
node --test scripts/*.test.mjs              pass 140, fail 0
```

Also done by hand: the built `indaba ui` was started with an `assistant.yml` in a temporary configuration folder and the routes listed under section 4 were called with `curl`.

## Known gaps

- No real model call was made: there was no `OPENROUTER_API_KEY` and no logged-in agent in the environment where this was built, so the session was tested over fake runners and the routes were exercised up to the start of a session. The first real use is the maintainer's check.
- The page was tested with a DOM test (happy-dom) and not looked at in a browser by a person; the keyboard path relies on native controls (buttons, checkboxes, labelled fields) plus Ctrl+Enter to send.
- A document added by path is measured by the server only after it starts a session, so the confirmation shown before the start names the path but not its size; the answer to the start repeats the disclosure with sizes.
- `gate_approves` and the amendments to `web-app` and `web-app-actions` wait for `review-gate` and for those specs' owners.

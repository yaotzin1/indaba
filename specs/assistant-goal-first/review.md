# Self-review: assistant-goal-first

> **Status**: self-review and independent review done, 2026-12-21

Two Indaba reviews (`claude-code`, security and correctness) rejected the first version with five findings, and a live run
showed a sixth. All are fixed with tests; the fixes were not reviewed again.

## 1. Boundary and layering

The name rule and the first draft are pure functions of `@indaba/core`. The file is made in `indaba`; the server passes on
a name and a text and chooses no folder.

## 2. Determinism and failure isolation

A file that was written and cannot be listed is removed again. An answer that arrives after the person left the screen
moves them nowhere.

## 3. Public surface and semver

New exports, a new resource and an optional method of `WorkflowStore`: minor. Contract 1.11.

## 4. Security

The new route sits behind the token, host and origin checks. The name admits no separator, dot or device name; nothing is
written over, and a link that leads nowhere is refused before the write. Model and destination are confirmed as before.

## 5. Observability and honest numbers

No span or attribute is new. The CLI logs the file's name and the number of problems.

## 6. Dependencies and packaging

No dependency is added.

## 7. Verification

```
pnpm qa
 Test Files  300 passed (300)
      Tests  5513 passed | 6 skipped (5519)
All files          |   95.98 |    91.23 |   96.41 |    96.2 |                   

node scripts/check-workflow.mjs, security-audit.mjs, build-site.mjs --check
passed
```

Live, in Chrome with `claude`: a new draft, a goal, a proposal, four changes accepted and saved; the file held three
steps and no problem. The docked assistant and the expanded canvas were looked at in the same browser.

## Known gaps

- The layout was looked at at one window width (1268 pixels) and not in a narrow window.
- On Windows a link that leads nowhere could not be tried where the account may make no link; the test then passes without
  testing it.
- The waiting indicator was seen live; the tab mark is tested with a fake document only.

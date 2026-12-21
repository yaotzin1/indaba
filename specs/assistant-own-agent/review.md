# Self-review: assistant-own-agent

> **Status**: self-review, 2026-12-21

## Security

The command is typed by the person at their own terminal, shown in full, confirmed, and started without a shell. The page
cannot add one. A bare name is resolved outside the served folders. Permission requests of an ACP agent are refused; what
such an agent does without asking is not held back, and the question says so.

## Verification

`pnpm qa` and the node gates passed. GitHub Copilot CLI was tried as listed in `spec.md`. No independent review was run.

## Known gaps

- The command's questions were not typed at a real terminal; the profile of the live try was written as it writes one.
- Copilot reads files without asking, outside the project too.

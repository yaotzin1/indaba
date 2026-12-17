# Self-review: work-graph-web

> **Status**: reviewed 2026-12-17

Stages run: specify, a two-agent design debate in place of separate clarify and analyze passes, plan, tasks, implement,
verify and review. A two-agent review (run `quick_235d8024`) agreed on nine defects in the screen, the server's cleaning
of names and the command's logging, and all nine are fixed.

1. **Boundary and layering.** The summary and layout are pure functions in `@indaba/core` with no import from `node:` or
   another package. Git runs only through the command line's provider, and the server starts no process.
2. **Determinism and failure isolation.** The layout reads no clock or randomness, and ties are broken by name. Requests
   for one folder that arrive together share one read.
3. **Public surface and semver.** The change adds exports, one `GET` resource, the `--open` option and contract 1.7.0.
   All are additions, so the release is a minor. `api-surface.md` and `CHANGELOG.md` record them.
4. **Security.** The resource needs the token, accepts a root only as an index into the served folders, and cleans every
   name from the repository. The screen draws repository text only as React text.
5. **Observability and honest numbers.** A guessed feature is marked as guessed. The payload size named in
   `api-surface.md` is an estimate and was not measured.
6. **Dependencies and packaging.** No dependency is added. The packed install was not tried for this change.
7. **Verification.** `pnpm qa` passed on Windows with 4700 tests and 5 skipped, and the security audit had no findings.
   The screen was looked at in headless Chrome on Windows in both themes. Wheel zoom, drag, touch and screen readers were
   not tried in a real browser, and Linux and macOS are left to CI.

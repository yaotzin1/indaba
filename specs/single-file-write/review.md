# Self-review: single-file-write

> **Status**: completed

## 1. Boundary and layering

`packages/core/src/workflow/write-file.ts` is pure and imports nothing. Hashing and files are in
`packages/engine/src/engine/write-file.ts`. The runner only reports `truncated`. Nothing outside the CLI names a concrete
runner, and a plugin runner takes part by declaring `ToolFreeCapable`.

## 2. Determinism and failure isolation

The decisions read no clock and no environment. A random id only names the temporary file. Retries stay bounded by
`max_retries`, and a retry gets the last failure of a test and at most one fixed line, never a refused reply. The
temporary file is removed on success and failure; a killed process may leave it. The call honours the timeout and the
`AbortSignal`, and a cancelled run writes nothing.

## 3. Public surface and semver

Minor below 1.0, listed in `api-surface.md` and `CHANGELOG.md`.

## 4. Security

The packet and the reply are untrusted. The reply names no path. The target is checked against fixed forbidden segments,
`fs.write`, the ratchet lock, `frozen` guards and symlinks, before and after the call. The window between the last check
and the write remains, and another process of the same user could use it. A packet the redactor would change is never
sent. The tests of a workflow run model-written code on the host.

## 5. Observability and honest numbers

The step span gains `indaba.write.outcome`, `path`, `packet_sha256` and `bytes`. No count or cost is invented, and
`bytes` is absent when nothing was written.

## 6. Dependencies and packaging

No new dependency.

## 7. Verification

The output of `pnpm qa`, `pnpm e2e`, `pnpm smoke` and the node gates is reported in the pull request. The tests ran on
Linux here; CI runs Windows and macOS. No real model was called: the tests use a fake text runner.

# Self-review: turning the work graph

## 1. Boundary and layering

The change stays in `@indaba/web`: pure functions in `work-model.ts` and input handling in `WorkCanvas.ts`.

## 2. Determinism and failure isolation

`turnLayout` and `turnTowards` are pure. Nothing reads a clock or a random number.

## 3. Public surface and semver

Minor. No published export changes.

## 4. Security

No new input reaches the server, a file or a process.

## 5. Observability and honest numbers

Not affected.

## 6. Dependencies and packaging

No dependency is added.

## 7. Verification

Lint, the type check, the web tests, `pnpm qa` through the commit hook and the node gates.

## Known gaps

The change was tested in the test DOM and was not tried in a real browser. No independent review was run.

# Self-review: `tui-run-inputs`

> **Status**: Reviewed on 2026-12-29. Stages 6 to 8 were run after sections 1 to 8 of the specification were confirmed.

## 1. Boundary and layering

`@indaba/core` gains only types, and the web contract declares its own `WorkflowInputView`, because an existing test
allows that folder no import from outside it. The command line alone checks the values. The server checks their shape and
bounds, and the two views only draw the form. No new dependency direction exists.

## 2. Determinism and failure isolation

The terminal flow stays a pure function of state and event. A refused value writes no file and saves no confirmation. A
late reply of the web list is dropped when the person has moved on. The form has no retry loop of its own.

## 3. Public surface and semver

The change is a minor. It is recorded in `api-surface.md` and in the changelog. `openStart` now returns a picking state,
and it is not exported from `@indaba/tui`. The web contract is 1.13. `POST /api/v1/runs` accepts a larger body.

## 4. Security

Values are untrusted and are checked in the command line with `resolveInputs` against the real folder of the project.
They reach the child as separate `--input` arguments without a shell. The server bounds the body, the names and the
lines. No value is written to a log, and tests assert this for the command line and the server.

## 5. Observability and honest numbers

No span, attribute or cost changes.

## 6. Dependencies and packaging

No dependency is added. The packed-install smoke test passed with the six packages.

## 7. Verification

The last full run, on Windows 11 with Node 22 and `VITEST_MAX_WORKERS=4`:

```
Test Files  320 passed (320)
     Tests  5909 passed | 7 skipped (5916)
All files  |  95.89 |  90.85 |  96.2 |  96.12 |
smoke-pack: 6 packages packed and audited
```

Two runs with the default number of workers failed with 60 and 54 tests, almost all of them timeouts after 30 seconds in
tests that start git or wait for a screen. They ran while the machine was unattended, and ten small git operations then
took 3.2 seconds. Earlier runs of the same day passed with the default workers. The cause of the slowness was not proved.

The web path was also tried by hand before the review fixes: `indaba ui` listed the inputs, refused a missing value with
422, asked for the confirmation and completed the run. The terminal Home and the page in a browser were not tried by hand.

An Indaba run reviewed the change: `claude-code` for security and for use, `antigravity` for logic, and `claude-code` as
the verifier. The cost reported for the three `claude-code` calls was 2.03 USD; the cost of the `antigravity` call is
unknown. An earlier attempt failed because a file was edited while it ran, and its one call cost 0.69 USD. All confirmed
findings were fixed:

- a restored line of a list could not be erased in the terminal, and the reason could scroll off the screen;
- the terminal and the page could ask again from declarations that were out of date, and a late reply could replace a
  newer view;
- a refusal that had nothing to do with the inputs lost what was typed on the page;
- the argument bound ignored the quoting of Windows, problems were not grouped by input, and the check used the
  unresolved folder;
- the server did not bound the number of names, and answered a long list with a message that named no field.

## Known gaps

Answers are not remembered between runs, and a path is typed rather than picked, as the non-goals say. The terminal form
asks a refused choice with the choices it had when the form was opened; the run checks it again and refuses it with the
new list.

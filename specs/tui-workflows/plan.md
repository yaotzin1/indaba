# Plan: tui-workflows

> Stage 3. The contract is `api-surface.md`; the decisions are `spec.md` section 8.

## Shape

The same split as `tui-run-control`, so a reader of one reads the other:

1. **`workflows-flow.ts`** (pure): `ManageState`, `reduceManage`, the validation of what the person typed, the refusal text.
   No I/O, no clock. An effect is a value in the state; `seq` rises each time one is asked for, so the component runs each once.
2. **`workflows-screen.ts`** (pure): `buildManageScreen` turns a state into the `Screen` rows the existing `ScreenView`
   draws, with the same `clip`, `safe` and ASCII rules as the run flow.
3. **`ink/home-app.ts`**: one more `useEffect` keyed on `state.manage?.seq` that runs the effect against the port, logs one
   record, and sends the answer back as `{ manage: event }`. A late answer is dropped, as for the run flow.
4. **`home-state.ts`**: `w` opens `openManage()` when `canManage`; while `manage` is set, keys go to `reduceManage`;
   a closed screen returns `manage: undefined`. `manage` and `flow` are never set together. Quitting while a call is in
   flight is refused with a line, as for a start.
5. **`indaba`**: `homeRegistryControl` wraps `UiRegistryControl` (redaction, as `homeRunControl`); `homeControl` also builds
   `uiBackendsFor(io).registry([io.cwd])`. A failure to build it is logged and Home just has no `w`.

## Why no new state in the registry

Everything the screen does is a call the web view already makes: AC-01 is a test with a fake port that records calls, and
AC-04 follows because the TUI has no way to write a file (it holds a port, not a path).

## Failure and bounds

- A call that rejects: the screen goes back to the list with one line (AC-05 of the web view's wording), never stuck busy.
- No polling and no timer: every call is a single request, so there is nothing unbounded.
- Lists are drawn in a window around the selection; text is `plain()`-ed and clipped at draw time.

## Documents

`docs/tui.md` (or the page that names Home's keys) gains a Workflows section; both playbooks and the keys table in
`docs/` if one exists; `README.md`; `CHANGELOG.md` Unreleased; `specs/DEPENDENCY_MAP.md` (TUI-5 done, epic status);
`specs/tui-epic/spec.md` status.

## Analysis (stage 5)

- Semver: additive and optional; Home without the port is unchanged (tested). No breaking signature.
- No `node:` import in `@indaba/tui` (the layers test); no runtime dependency added.
- Untrusted data: a typed path or name goes only to the control as a value, never to a shell or a path of this package; the
  registry confines it. Everything drawn is `plain()`-ed and clipped; logs carry ids only.
- Determinism and bounds: no clock, no randomness, no polling, no retry.

# Self-review: tui-workflows

> **Status**: self-review by the author. No human and no second model has reviewed this yet, and no one has used the screen on a real terminal; see section 7.

See [`.agents/rules/review.md`](../../.agents/rules/review.md).

## 1. Boundary and layering

`workflows-flow.ts` (the reducer) and `workflows-screen.ts` (a screen per state) are pure and import only `@indaba/engine` and other files of `@indaba/tui`; Ink is reached through `ink/home-app.ts`, which runs the effects. `@indaba/tui` declares its own `RegistryControlPort` from wire types that `@indaba/engine` now re-exports, and imports no CLI or server module; `home-control.test.ts` assigns the CLI's adapter to that port, so a drift is a compile error. Nothing under `packages/core` changed. A built-in gets nothing a plugin could not: the screen holds a port, not a registry.

## 2. Determinism and failure isolation

No clock, randomness or environment is read. Every call is one request with no polling and no retry. Each state carries a `seq` and the one effect to run; the component runs an effect once per `seq` and drops an answer that arrives after the state moved on (tested: an answer of another kind or for a screen that moved on is ignored). A call that rejects returns to the list with one line and is never left busy. Ctrl+C is ignored while a call is in flight, so Home does not close under a half-made change; leaving is possible as soon as the answer comes.

## 3. Public surface and semver

Minor below 1.0, all additive and optional (`api-surface.md`, `CHANGELOG.md`). New in `@indaba/tui`: `RegistryControlPort`, `RegistryControlRefusal`, `isRegistryControlError`, `openManage`, `reduceManage`, `visibleRegistryEntries`, `buildManageScreen`, the limits and the state and event types, `HomeOptions.workflows`, `KeyDef.id` `'workflows'`. New in `@indaba/engine`: type re-exports. `HomeState` gains `manage`, which a consumer building a `HomeState` by hand would have to set (the type is exported; `initialHome` sets it). Home without a registry control is unchanged, key line and `?` overlay included (tested). One plan name changed on the way: `visibleEntries` is taken by the board, so the registry's is `visibleRegistryEntries`.

## 4. Security

A path or a name the person types goes only to the control as a value; this package builds no path and starts no process. The folder the person types is shown back as the registry resolved it and is added only after `y`, and the add sends the resolved folder, not the typed text. Every string the control returns is cleared of credentials at one boundary (`homeRegistryControl`, which shares its guard with `homeRunControl`: results, and a refusal made again with its message cleared), then of control sequences by `plain` and bounded by `clip` before it is drawn (tested with an escape sequence in a refusal). Logged: the kind of change and ids (entry id, folder id); never a name, tag, path or message (tested). A refusal with a known code shows the screen's own words. Nothing is written to a workflow file by this package; taking an entry off the list says the file is untouched, and the registry's `remove` never deletes one.

## 5. Observability and honest numbers

One `info` record per change under `tui.workflows` (`annotate`, `copy`, `remove`, `scan`, `addRoot`). No number is shown that was not given; a scan's sums are the registry's reports added, and a folder a limit stopped says the list may be incomplete.

## 6. Dependencies and packaging

None added. The packed install is checked by `pnpm smoke` (below).

## 7. Verification

See the pull request for the final output of `pnpm qa` and the node gates. What no gate can show, and no one has done: the screen on a real terminal (Windows Terminal, and one on Linux or macOS), with a real registry over a real folder. The tests drive a fake terminal and a fake control, and the CLI test checks the adapter, but not the control `indaba ui` builds against files.

| AC | Test |
| :--- | :--- |
| AC-01 | `home-workflows.test.ts` (every action through a fake port that records its calls; a refusal in plain words), `cli/test/home-control.test.ts` (the adapter satisfies the port) |
| AC-02 | `workflows-screen.test.ts` (control characters out, widths, ASCII), `workflows-flow.test.ts` (limits, the copy name); the resolved path is shown back before an add |
| AC-03 | `workflows-flow.test.ts`, `workflows-screen.test.ts` (hidden off at the start, `h` toggles, the count is in the key line) |
| AC-04 | by construction: the screen holds a port, not a path; `home-workflows.test.ts` lists the calls it made |
| AC-05 | `home-workflows.test.ts` (one record per change, ids and no free text) |

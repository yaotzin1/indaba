# Tasks: tui-workflows

- [ ] T-01 `@indaba/engine` re-exports the registry wire types.
- [ ] T-02 `workflows-flow.ts` and its test: list and filter, hidden off by default (AC-03), edit sends only what changed and `null` for a cleared name or project, tag and length limits, copy (root, then name), add in two steps, remove only when `removable`, refusal text by code, a late or unexpected event is ignored.
- [ ] T-03 `workflows-screen.ts` and its test: widths, ASCII, `hidden` and `missing` as words, paths and control characters sanitised (AC-02), too-small terminal.
- [ ] T-04 `keymap.ts`, `home-state.ts`, `home-screen.ts`: key `w`, `manage` state, quit rules, key line and `?` overlay unchanged without the port; the keymap test.
- [ ] T-05 `ink/home-app.ts` runs the effects, one `info` record each, ids only (AC-05); the fake-terminal test with a fake port records every call (AC-01, AC-04).
- [ ] T-06 `indaba`: `homeRegistryControl` (redaction, refusals re-made), `HomeSettings.registry`, `homeControl`, the loader types; the cli tests.
- [ ] T-07 Docs: the TUI page, both playbooks, README, CHANGELOG, DEPENDENCY_MAP, `tui-epic` status; the site build.
- [ ] T-08 `pnpm qa`, the node gates, the packed-install smoke, an independent review, `review.md`.

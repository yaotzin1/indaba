# API surface: message-rendering (provisional)

> **Status**: provisional, written at stage 1. Stage 3 replaces this file with signatures before any code; until then no
> symbol here is a contract. **Semver impact**: minor below 1.0 (see `spec.md`).

What the feature adds, by package. Nothing existing is removed or changes meaning.

| Package | Addition | Kind |
| :--- | :--- | :--- |
| `@indaba/core` | a Markdown reader of the subset in `spec.md` section 4, and its document types (blocks and inline runs) | new exports |
| `@indaba/core` | optional output blocks on `StepView` (one per runner call, naming its span) and a count of dropped blocks | new optional fields |
| `@indaba/engine` | the span attributes `indaba.mesh.round` and `indaba.mesh.participant` on a debate call's `invoke_agent` span | new span attributes |
| `@indaba/engine` | the run view reducer fills the new `StepView` fields | behaviour of an existing export, additive |
| `@indaba/tui` | the `m` key (rendered or source); the board's full-note view | new key binding |
| `@indaba/web` | "Show source" control; rendered output, discussion and board | private package, shipped inside `@indaba/server` |

## Checks

- [ ] Every type in a new public signature is public or marked `@internal`
- [ ] The Markdown reader has no `node:` import and no dependency
- [ ] `watch --plain`, transcripts and files are unchanged (spec AC-15)

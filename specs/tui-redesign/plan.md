# Plan

## Shell
- `layout.ts` takes per-screen proportions (`listRatio`, `maxListWidth`, `stripRows`) and reports `framed`,
  `dialogWidth` and `dialogRows`. Builders return border-free rows; `ink/view.ts` draws frames and pads every pane to
  its height, so a frame is exactly the terminal's rows.
- Ink 8.0.0 `render({ alternateScreen })` enters and leaves the buffer on unmount. On Windows, Ink clears and redraws a
  frame that fills the screen instead of diffing it; the footer stays under `columns - 1` so the last cell is never written.

## Models (pure, clock injected)
- `text.ts`: ASCII folding, word wrap, money and cost sentences, the key bar.
- `runs-model.ts` mirrors `web/src/runs-model.ts`; `run-model.ts` mirrors `web/src/run-model.ts` and `cost.ts`.
  The web package cannot be imported, so tests pin the same cases.
- The wall clock is read only in `home.ts`, `index.ts` and `ink/` through an injectable `clock`.

## Screens
- Home: state gains filters and search; `selected` indexes the filtered list.
- Dashboard: UI state gains attempt, wrap, search and the cost panel.
- Workflows and picker: filters, two-line entries, checked rows and a bulk effect run one annotation at a time.

## Analyze (stage 5)
- No `node:` import, `@indaba/core` change, engine re-export or dependency is added.
- Untrusted text (goal, labels, paths, tags, search) goes through `sanitize` or the printable filter before drawing.
- Bulk edits are bounded at 50; the strip at 500 runs; output by the reducer's existing caps.
- Union members are added to exported types: recorded in api-surface.md as breaking under 0.x.

# Plan: Run details redesign

| File | Change |
| :--- | :--- |
| `packages/web/src/ui/RunScreen.ts` | header with the actions, two columns, sticky right column |
| `packages/web/src/ui/RunGraph.ts` | collapse, height by rows, sub-labels, retry labels |
| `packages/web/src/ui/StepPanel.ts` | the step header, command table, attempt tabs, failure policy line |
| `packages/web/src/ui/OutputViewer.ts` (new) | the bounded box with search, wrap, copy and expand |
| `packages/web/src/ui/CostTable.ts` | the card, the **(i)** explanation and the share bars |
| `packages/web/src/run-model.ts` (or the file that holds the run helpers) | the pure helpers of the contract |
| `packages/web/src/messages.ts`, `styles.css`, `docs/`, `CHANGELOG.md` | texts, styles, the page that describes the screen |

**Seams.** Everything that decides something (which attempt is shown, what a command row says, the cost shares, the policy
sentence, which lines are cut) is a pure function with a test. The viewer is the only component with state of its own (the
query, the wrap, the expanded dialog).

**Trade-offs.** Search runs in the page over at most 5,000 lines, so it needs no index; a larger output is cut and says so.
Attempts in tabs trade seeing everything at once for a page that fits the screen, which is the point of the brief.

## T-01 finding: what the trace keeps per command (C-03)

Read on 181 trace files of this repository (`.indaba/traces`, 18,793 output records) on 2026-12-22.

- **Output per command: kept.** Every `output` record carries the `span_id` of the runner span that wrote it, and the run
  view already builds one `OutputBlockView` per runner span in `StepView.blocks`. In the traces read, 8,928 output records
  belong to `execute_tool` spans and 9,864 to `invoke_agent` spans. Selecting a command can therefore scroll to its block
  without any contract change, and an attempt's output is the blocks whose runner started inside the attempt's window
  (`AttemptView.startedAt` to `endedAt`). C-03 needs no new field for output.
- **Command text: recorded but not in the view.** The `execute_tool` span carries the redacted command in
  `indaba.label` (for example `pnpm install --frozen-lockfile --prefer-offline`), but `RunnerView` has no field for it, so
  the page cannot show it. AC-10 asks for the command text. The contract in `api-surface.md` is immutable during
  implementation, so the page showed the runner name where the text would be and the gap was reported for stage 3. **Resolved
  at stage 3 (maintainer approval):** an optional `label?: string | undefined` on `RunnerView`, filled from `indaba.label`
  in `packages/engine/src/trace/view.ts`, cleaned and cut at 200 characters, drawn by the page as the command preview.

# Tasks: message-rendering

> Stage 4. Core first, then the engine, the front ends, and documentation last, per slice. Each task is checked by the
> tests named with it. `[ ]` open, `[x]` done.

## Slice 1: message blocks (one pull request)

- [x] T-01 core: `OutputBlockView`, `StepView.blocks`, `StepView.blocksDropped`, `RunnerView.round`,
  `RunnerView.participant` (AC-01). Type-only; the web-contract source test lists them.
- [x] T-02 core: export the reply-tag rule from `mesh/message.ts`; `outputBlockHeaders`, `formatOutputBlockHeader`,
  `outputBlockBody` in `web-contract/output-blocks.ts` (AC-03, AC-04). Tests: one call gives no header; two calls give
  two; a missing runner gives `?`; each protocol word, lower case, no colon, and a reply with no tag.
- [x] T-03 core: `ParticipantCall` and the third argument of `invoke` (AC-03). Test: the hook receives each round and
  role in order, across rounds and a skipped participant.
- [x] T-04 engine: `ATTR_MESH_ROUND`, `ATTR_MESH_PARTICIPANT`, `callAttributes` through `chainRunner`; set in
  `deliberateStep` only (AC-03). Tests: a debate's spans carry both; a plain agent step's span carries neither.
- [x] T-05 engine: the run view's blocks, the runner's round and participant, both bounds and `blocksDropped`
  (AC-01, AC-02). Tests: two calls make two blocks; the flat `output` is unchanged for the same records; 600 lines over
  3 blocks keep the newest 500; 120 calls keep 100 and report 20; an older trace has no round.
- [x] T-06 tui: headers in the output pane; scroll limit counts them (AC-01, AC-04). Tests: a one-call step renders
  exactly as before; a debate renders a header per block; `NO_COLOR` and ASCII headers.
- [x] T-07 web: blocks and headers in `StepPanel` (AC-05). Tests in happy-dom: headers appear for a debate and not for a
  single call; agent text stays text.
- [x] T-08 docs (`terminal.md`, `web-view.md`, `web-view-development.md` for the import rule, `events.md` for the attributes, `CHANGELOG.md`; `whats-new.md` waits for the release): `terminal.md`, `web-view.md`, the attributes in `workflow-format.md`, `CHANGELOG.md`, `whats-new.md`;
  `build-site --check`. Manual: one `indaba quick --tui` debate, and the same run in `indaba ui`.

## Slice 2: Markdown

- [x] T-20 core: `readMarkdown`, `markdownRunsText` and the types (AC-06 to AC-08). Tests: each block and run kind;
  unclosed marks; nested lists; a fence that never closes; the lossless property over a set of fixtures; a 1 MiB hostile
  input (`*` and `[` repeated, deep indentation) finishes and the time grows linearly between 256 KiB and 1 MiB. The
  timing test is a `*.timing.test.ts` so the mutation run leaves it out.
- [x] T-21 tui: `RowSegment`, `Row.segments`, Ink drawing of segments; `markdownRows` (AC-09, AC-10). Tests: hanging
  indent, code not wrapped mid-word, heading underline with `NO_COLOR`, link shows its address, a pane of 3 columns.
- [x] T-22 tui: rendered output blocks (`outputBlockBody` through `readMarkdown`), `UiState.source` and the `m` key,
  footer and help (AC-13). Tests: `m` toggles; the source rows equal today's rows.
- [x] T-23 web: `Markdown` component; used in output blocks and `Discussion`; "Show source" (AC-11, AC-13). Tests: no
  element gets HTML from agent text (a `<script>` and an `<img onerror>` in a reply appear as text); a `javascript:` link
  is not a link; an `https:` link has `rel` and `target`.
- [x] T-24 docs: `terminal.md` (`m`, rendering), `web-view.md` (Show source), `CHANGELOG.md`; `whats-new.md` waits for the release, as for slice 1.

## Slice 3: the board in full

- [ ] T-30 tui: board detail rendered unless `source`; PgUp and PgDn scroll in detail mode; the position row (AC-12).
  Tests: a note taller than the pane scrolls to its end and back; list mode keeps paging by entries.
- [ ] T-31 docs: `terminal.md` (board keys), `CHANGELOG.md`.

## Slice 4: Mermaid

- [ ] T-40 web: add `mermaid@11.17.2` exactly; re-run the licence walk on the lockfile's tree and update `research.md`
  R-01 if it differs (AC-21).
- [ ] T-41 web: the notices plugin in `vite.config.ts`; the smoke test checks `page/THIRD_PARTY_NOTICES.txt` is in the
  server's tarball and names `mermaid`, `react` and `dompurify` (AC-21).
- [ ] T-42 web: `MermaidDiagram` with the dynamic import, strict mode, size limit, the `<img>` from a `Blob`, the
  fallback (AC-16 to AC-18). Tests with the import mocked: a page with no diagram never imports; a parse error shows the
  source; a block over the limit is not passed to the library; the result is an `img` and nothing is inserted as HTML; a
  hostile diagram (a `<script>`, an `onclick`, a `javascript:` link) is a test against the real library in the build's
  smoke run.
- [ ] T-43 tui: the `mermaid` code block's header row (AC-19).
- [ ] T-44 core: `DIAGRAM_INSTRUCTION` in the reply protocol and `QUICK_DEBATE_INSTRUCTION` (AC-20). Tests: the prompt
  of a debate contains it; a plain agent step's prompt does not; the quick-run preview shows it.
- [ ] T-45 docs: `web-view.md` (diagrams), `workflow-format.md` (the protocol), `upgrading.md` (breaking: the sentence),
  `CHANGELOG.md` (labelled breaking), `whats-new.md`, `README.md` (the notices file).
- [ ] T-46 verify: `pnpm build` reports the Mermaid chunks apart from the entry; record the sizes in `review.md`.
  Manual: a debate asked for a diagram, seen in `indaba ui`.

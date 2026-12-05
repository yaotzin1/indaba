# Specification: readable agent messages in the dashboard and the web view (`message-rendering`)

> **Status**: Draft. Stages 1 and 2 written; the decisions in section 8 are recommended and wait for the maintainer.
> **Stage entry**: 1
> **Semver impact**: minor (provisional; confirmed in `api-surface.md`): new optional fields on the run view, one new span
> attribute, new exports; nothing existing changes meaning. Below 1.0.
> **Builds on**: [`tui`](../tui/spec.md) (the run view and the sanitizer), [`tui-agent-panes`](../tui-agent-panes/spec.md)
> (the detail panel), [`run-blackboard`](../run-blackboard/spec.md) (the board), [`web-app`](../web-app/spec.md) (the Run
> screen and its discussion section), [`agent-mesh`](../agent-mesh/spec.md) (rounds). All implemented.
> **Slices**: **1** message blocks (US-01, US-04 for the output), **2** Markdown (US-02, US-04), **3** the board in full
> (US-03, US-04 for the board). Each ships alone, in that order.

---

## 1. The problem

Agents answer in Markdown, and in a debate several of them answer in turn. Seen with `indaba quick --tui` and two
`claude-code` agents on 2026-12-05:

1. **The replies of a debate are one undivided text.** The detail pane shows every call's output as one list of lines.
   Nothing says where one agent's reply ends, who wrote the next one, or in which round. The `PROPOSAL:` and
   `AGREEMENT:` words are the only boundary, and they sit in the middle of a line.
2. **Markdown is shown as its source.** `**bold**`, `` `code` ``, `#` headings and numbered lists arrive as their marks,
   and a wrapped list item starts again at the margin, under its number.
3. **The board shows each note on one cut line.** A note longer than the pane loses its end; the full text is not
   reachable from the dashboard.
4. **The web view has the same three problems**: its output is plain text, its discussion section shows each message as
   plain text, and its board does too.

## 2. User stories

- **US-01.** As a person watching a debate in the dashboard or the web view, I see each agent call's output as a block of
  its own, under a header that names the participant, its runner and model, the round when there is one, and the kind of
  message (`PROPOSAL`, `AGREEMENT`, `DISAGREEMENT`) when the reply starts with one.
- **US-02.** As a person reading an agent's reply, the common Markdown is drawn instead of shown as its marks: headings,
  bold, italic, inline code, bullet and numbered lists with a hanging indent, quotes, fenced code blocks, links and rules.
  Anything else is shown as it was written.
- **US-03.** As a person reading the board, I can read a note in full, wrapped and rendered like an agent's reply, not cut
  to one line.
- **US-04.** As a person who wants the exact text, one key in the dashboard and one control in the web view show the
  source as the agent sent it, and back.

## 3. Acceptance criteria

Slice 1, message blocks:

- [ ] AC-01 (US-01) The run view keeps a step's output as blocks, one per agent or shell call, in the order the calls
  started; each block names its call's span. Output of a call that started after another ended never joins the earlier
  block's last line. The existing flat `output` and `partialLine` stay, with their meaning, for every consumer that reads
  them.
- [ ] AC-02 (US-01) The blocks are bounded like the output is today: the same number of lines in all, the oldest dropped
  first, and the number of blocks bounded too. A run with more calls than the bound keeps the newest and says how many
  were dropped.
- [ ] AC-03 (US-01) In a debate, each agent call's span carries the round it was made in, and its participant's name.
  The header is built from the run view only: participant, runner, model (when known), round (when there is one), and
  the message kind read from the first word of the reply.
- [ ] AC-04 (US-01) A step with one call (an ordinary agent step, a shell step) shows no header, so the pane looks as it
  does today. A trace written before this feature, with no round on its spans, shows headers without a round.
- [ ] AC-05 (US-01) The web view's step output shows the same blocks with the same headers, from the same run view.

Slice 2, Markdown:

- [ ] AC-06 (US-02) One pure function in `@indaba/core` reads a reply into a document of blocks (heading, paragraph,
  list item with its depth and marker, quote, code block, rule) and inline runs (plain, bold, italic, code, link). Both
  front ends draw that document; neither parses Markdown itself.
- [ ] AC-07 (US-02) Anything the function does not recognise is plain text, exactly as written, and nothing is dropped:
  joining the text of every run gives back every visible character of the source except the Markdown marks it consumed.
  An unclosed mark (`**bold`) is plain text.
- [ ] AC-08 (US-02) The function is total and bounded: it never throws, it takes time linear in the length of its input
  (no backtracking on adversarial input), and a test with a long hostile input checks both.
- [ ] AC-09 (US-02) In the dashboard, a wrapped list item continues under its text, not under its marker; a code block is
  indented and never re-wrapped inside a word unless it is wider than the pane; bold, italic and code are styled; a link
  shows its text and then its address.
- [ ] AC-10 (US-02) With `NO_COLOR`, or in a terminal with no styles, every block is still readable: headings and code
  keep a visible mark (an underline row, an indent), and no meaning depends on a style.
- [ ] AC-11 (US-02) In the web view, the same document becomes React elements. No text from an agent is ever inserted as
  HTML; a link is shown with its address and opens only `http:` and `https:` addresses, in a new tab, with no referrer.

Slice 3, the board:

- [ ] AC-12 (US-03) The dashboard's board pane can show the selected note in full, wrapped and rendered as in AC-09, and
  return to the one-line list. The web view's board shows each note in full, rendered as in AC-11.

Every slice:

- [ ] AC-13 (US-04) `m` in the dashboard and a "Show source" control in the web view switch between the rendered text and
  the source, for the output, the board and the discussion. The source is what is shown today.
- [ ] AC-14 Agent text is sanitised before it is parsed, as today (no control sequence from an agent reaches a terminal);
  the parser's output is never a way around that filter.
- [ ] AC-15 `watch --plain`, the transcript file, the board file, the logs and the trace are unchanged, except for the
  new span attribute of AC-03.

## 4. Non-goals

- Full CommonMark or GitHub-flavoured Markdown. Tables, images, footnotes, HTML, nested quotes beyond one level and
  reference links are shown as written. A table may come later as its own story.
- Syntax highlighting of code blocks.
- Rendering Markdown in `watch --plain`, transcripts, logs or anything written to a file.
- Changing what agents are asked to write, or rewriting their text.
- A Markdown library: the subset is small, and no runtime dependency is added (section 8, C-02).
- Rendering the reasoning channel. It stays plain text (section 8, C-06).

## 5. Behaviour on failure

| Situation | Expected behaviour |
| :--- | :--- |
| a reply is not Markdown, or is broken Markdown | shown as plain text, nothing dropped (AC-07) |
| a reply is huge, or built to make a parser slow | linear time, bounded by the output limits already in place (AC-08, AC-02) |
| a call fails or is cancelled mid-reply | its block ends where its output ended; the header still shows; the step's state says why, as today |
| a trace has no round or participant on its spans (older trace, a plugin runner) | header without them; a single call has no header (AC-04) |
| the output allowance runs out | the blocks end where storage stopped, with today's "output cut" notice |
| the terminal is narrower than an indent | the indent shrinks to one column; text is never hidden |

## 6. Security and data handling

- Agent text is untrusted. It is sanitised for the terminal before parsing (AC-14), and the web view never turns it into
  HTML (AC-11). The parser produces data, not markup.
- A link's address is shown in full before it can be followed, and the web view follows only `http:` and `https:`
  (AC-11). The dashboard never opens a link.
- The parser is linear and bounded (AC-08): hostile output cannot stall the dashboard or the page.
- The new span attribute holds a round number and a role name from the workflow; no secret, no agent text.

## 7. Where it lives

- `@indaba/core`: the Markdown reader (pure, no dependency, no `node:` import) and its document types; the new optional
  fields of the run view contract (`web-contract`).
- `@indaba/engine`: the run view reducer builds the blocks; the step executor sets the round and participant on a
  debate call's span.
- `@indaba/tui`: drawing the blocks, headers and document; the row model grows styled segments; the `m` key; the board
  note view.
- `@indaba/web`: drawing the same document as React elements in the output, the discussion section and the board; the
  "Show source" control. It reaches the user through `@indaba/server`, whose tarball carries the page.
- `indaba`: nothing, beyond the help text of the dashboard keys.

## 8. Clarifications

Recommended; the maintainer confirms or changes each one before stage 3.

- **C-01 Where the boundary of a message comes from.** From the span of each runner call, which the run view already
  records, not from parsing `PROPOSAL:` in the text. The kind word is read only for the header. *Why:* the span is the
  engine's own record of who spoke; text can be anything.
- **C-02 No Markdown library.** A reader of the subset in section 4, written in `@indaba/core`. *Why:* core takes no
  dependency; the subset is small; a library would bring HTML output that the web view must not use and a dependency
  decision for the TUI.
- **C-03 The round and participant on the span.** Two new attributes on a debate call's `invoke_agent` span:
  `indaba.mesh.round` (integer, from 1) and `indaba.mesh.participant` (the role name). Today the role is only in
  `indaba.label`, which is a display label. *Why:* rounds are not recoverable from call order when a participant is
  skipped or a debate ends early.
- **C-04 Rendering is on by default, with the source one key away.** Every existing consumer of the flat output keeps
  it. *Why:* readability is the point; the source must stay reachable for checking what an agent actually sent.
- **C-05 The same reader for the board and the discussion.** A board note and a discussion message are agent text like a
  reply. *Why:* one behaviour everywhere.
- **C-06 Reasoning stays plain.** Models stream reasoning as rough notes, often cut mid-mark. *Why:* rendering half-sent
  marks would flicker and mislead; it can become its own story.
- **C-07 Slices ship in order 1, 2, 3**, each as its own pull request with its own CHANGELOG entry. *Why:* slice 1 alone
  fixes most of what was hard to read.

## Artifacts not written

- `events.md`: no new event; the one new pair of span attributes is listed in `api-surface.md`.
- `research.md`: nothing to research outside the repository; the Markdown subset is decided in section 4.
- `data-model.md`: the run view's new fields and the document types are signatures, written in `api-surface.md`.
- `plan.md`: written at stage 3, after section 8 is confirmed.
- `tasks.md`: written at stage 4, after the plan.

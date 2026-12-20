import {
  attemptLines,
  formatHeader,
  formatModelNotice,
  formatOutputBlockHeader,
  modelNotices,
  type OwnershipRequestView,
  outputBlockHeaders,
  type RunState,
  readMarkdown,
  runnerLines,
  type StepView,
  sanitize,
  stepMark,
  toolsText,
} from '@indaba/engine';
import { type BoardPane, boardHelpRows, boardRows } from './board-screen.js';
import { clip, fit, type Layout, MIN_COLUMNS, MIN_ROWS, wrap } from './layout.js';
import { markdownRows } from './markdown-rows.js';
import { flatLine, paneBlockRows, panesFor } from './panes.js';
import { areaOrder, type UiState } from './ui-state.js';

/** How a row is drawn when colour is on. State is never shown by tone alone: every row also has a glyph and a word. */
export type Tone = 'normal' | 'dim' | 'good' | 'bad' | 'warn' | 'info' | 'accent';

/** How a piece of a drawn Markdown row is styled. A style is an addition: the text says the same without it. */
export type SegmentStyle = 'plain' | 'strong' | 'emphasis' | 'code' | 'link' | 'heading' | 'quote';

/** A piece of a row with one style (specs/message-rendering, AC-09). */
export interface RowSegment {
  readonly text: string;
  readonly style: SegmentStyle;
}

export interface Row {
  /** The whole row as plain text. When the row has segments, this is their text joined. */
  readonly text: string;
  readonly tone: Tone;
  /** The row is the selected step: drawn inverse. */
  readonly selected: boolean;
  /** Pieces of the row with their own styles; a row without them is drawn as one piece, as before. */
  readonly segments?: readonly RowSegment[];
}

export interface ScreenOptions {
  readonly ascii: boolean;
  /** The screen started the run, so quitting asks what to do with it. */
  readonly attached: boolean;
}

export interface Screen {
  readonly header: Row;
  readonly list: readonly Row[];
  readonly detail: readonly Row[];
  /** The board docked beside the detail pane; empty unless the layout docks it. */
  readonly dock: readonly Row[];
  readonly footer: Row;
  /** Lines of output the selected step has, for the scroll limit. */
  readonly outputLines: number;
  /** The panes of the running steps, drawn above the detail pane; empty when there is no room or nothing runs. */
  readonly panes?: readonly Row[];
  /** Lines of reasoning the shown step has, as drawn (wrapped), for the scroll limit. */
  readonly reasoningLines?: number;
  /** The title row of each area, present when the layout has room for them (`layout.titleRows`). */
  readonly titles?: Titles;
}

/** One title row for each area: its name, and the focused one marked so that colour is not needed to see it. */
export interface Titles {
  readonly list: Row;
  readonly detail: Row;
  /** Only drawn when the board is docked. */
  readonly dock: Row;
}

const row = (text: string, tone: Tone = 'normal', selected = false): Row => ({ text, tone, selected });

/** Text that came from an agent or a command, safe for a terminal and on one line. */
function safe(text: string): string {
  return sanitize(text).replaceAll('\n', ' ').trim();
}

export function stepTone(status: string): Tone {
  switch (status) {
    case 'COMPLETED':
      return 'good';
    case 'FAILED':
      return 'bad';
    case 'ESCALATED':
      return 'accent';
    case 'CANCELLED':
    case 'VALIDATING':
      return 'warn';
    case 'RUNNING':
      return 'info';
    case 'PENDING':
      return 'dim';
    default:
      return 'normal';
  }
}

function runTone(status: RunState['status']): Tone {
  switch (status) {
    case 'completed':
      return 'good';
    case 'failed':
      return 'bad';
    case 'escalated':
      return 'accent';
    case 'cancelled':
    case 'unknown':
      return 'warn';
    case 'running':
      return 'info';
  }
}

/**
 * One row of the step list. A step that an expansion added (`expandedFrom`, specs/step-fanout AC-07) is marked as a branch of
 * the step that was expanded and names it.
 */
export function stepLine(step: StepView, ascii: boolean, expandedFrom?: string): string {
  const { glyph, word } = stepMark(step.status, ascii);
  if (expandedFrom !== undefined) {
    const attempt = step.attempts > 1 ? ` x${step.attempts}` : '';
    const waiting = step.waitingFor === undefined ? '' : `  waiting for ${safe(step.waitingFor)}`;
    return `${glyph} ${ascii ? '`-' : '└'} ${safe(step.id)}  ${word}${attempt}${waiting}  from ${safe(expandedFrom)}`;
  }
  const attempt = step.attempts > 1 ? ` x${step.attempts}` : '';
  const waiting = step.waitingFor === undefined ? '' : `  waiting for ${safe(step.waitingFor)}`;
  return `${glyph} ${safe(step.id)}  ${word}${attempt}${waiting}`;
}

/** The notice that stands in for the panes on a terminal that is too small to draw them. */
export function tooSmallRows(layout: Layout): Row[] {
  return [
    row('Terminal too small', 'warn'),
    row(`need ${MIN_COLUMNS}x${MIN_ROWS}, have ${layout.columns}x${layout.rows}`, 'dim'),
    row('indaba watch --plain works at any size', 'dim'),
  ];
}

function listRows(run: RunState, ui: UiState, layout: Layout, options: ScreenOptions): Row[] {
  const height = layout.listRows;
  if (run.steps.length === 0) {
    return [row(fit('waiting for steps...', layout.listWidth, options.ascii), 'dim')];
  }
  // a window that keeps the selected step in view, roughly in the middle
  const start = Math.min(
    Math.max(0, ui.selected - Math.floor(height / 2)),
    Math.max(0, run.steps.length - height),
  );
  return run.steps.slice(start, start + height).map((step, i) => {
    const index = start + i;
    const marker = index === ui.selected ? (options.ascii ? '>' : '▸') : ' ';
    return row(
      fit(
        `${marker} ${stepLine(step, options.ascii, run.structure?.find((s) => s.id === step.id)?.expandedFrom)}`,
        layout.listWidth,
        options.ascii,
      ),
      stepTone(step.status),
      index === ui.selected,
    );
  });
}

function infoRows(
  step: StepView,
  width: number,
  ascii: boolean,
  requests: readonly OwnershipRequestView[] = [],
): Row[] {
  const rows: Row[] = [];
  const add = (text: string, tone: Tone = 'normal'): void => {
    rows.push(row(clip(text, width, ascii), tone));
  };
  for (const line of attemptLines(step)) {
    add(line, 'warn');
  }
  for (const line of runnerLines(step)) {
    add(line);
  }
  for (const skipped of step.skipped) {
    const why = safe(skipped.reason);
    add(`skipped: ${safe(skipped.runner)}${why === '' ? '' : ` (${why})`}`, 'warn');
  }
  const tools = toolsText(step);
  if (tools !== undefined) {
    add(tools);
  }
  const thought = step.thoughts.length + (step.partialThought === '' ? 0 : 1);
  if (thought > 0) {
    // Kept out of the pane on purpose: reasoning is not output, and the pane has no room for both.
    add(`reasoning: ${thought} line(s); indaba watch --plain --thoughts prints them`, 'dim');
  }
  if (step.consensus !== undefined) {
    add(`consensus: ${safe(step.consensus.outcome)} after ${step.consensus.rounds} round(s)`, 'accent');
  }
  for (const req of requests) {
    const tone: Tone = req.status === 'accepted' ? 'good' : req.status === 'open' ? 'info' : 'warn';
    add(`change request ${safe(req.id)} -> owner ${safe(req.owner)}: ${safe(req.status)}`, tone);
  }
  for (const line of reasonLines(step)) {
    add(`reason: ${line}`, 'bad');
  }
  return rows;
}

/**
 * The reason a step failed, at most three lines. A failed command's error text is also in the output pane, so the
 * lines the pane already shows are left out here, except the first, which says what happened.
 */
function reasonLines(step: StepView): string[] {
  if (step.reason === undefined || step.reason === '') {
    return [];
  }
  const shown = new Set(step.output.map((line) => sanitize(line).trim()));
  return sanitize(step.reason)
    .split('\n')
    .filter((line, i) => i === 0 || !shown.has(line.trim()))
    .slice(0, 3);
}

const FINISHED = new Set(['COMPLETED', 'FAILED', 'ESCALATED', 'CANCELLED']);

/** The step the detail pane is about: the focused pane's step while it is enlarged, else the selected one. */
export function shownStep(run: RunState, ui: UiState): StepView | undefined {
  return ui.enlarged && ui.pane !== undefined
    ? run.steps.find((s) => s.id === ui.pane)
    : run.steps[ui.selected];
}

/** The model's reasoning of a step as drawn: complete lines and the one being written, cleaned and wrapped. */
function reasoningWrapped(step: StepView, width: number): string[] {
  const lines = [...step.thoughts, ...(step.partialThought === '' ? [] : [step.partialThought])];
  return lines.flatMap((line) => wrap(flatLine(line), width));
}

/**
 * The output of a step as drawn: each line wrapped to the width, so scrolling counts rows and not lines. A step of
 * several calls shows each call under a header row (specs/message-rendering, AC-01); a step of one call is drawn as it
 * always was (AC-04).
 */
function outputWrapped(step: StepView, width: number, ascii = false, source = true): Row[] {
  // an agent's Markdown is drawn unless the person asked for the source (`m`); a shell step's output never is
  const drawn = !source && step.runners.some((runner) => runner.operation === 'invoke_agent');
  const lineRows = (lines: readonly string[]): Row[] =>
    drawn
      ? markdownRows(readMarkdown(lines.map((line) => sanitize(line)).join('\n')), width, ascii)
      : lines.flatMap((line) => wrap(flatLine(line), width)).map((text) => row(text, 'normal'));
  const headers = outputBlockHeaders(step);
  const blocks = step.blocks ?? [];
  // Indaba's own words, never the agent's: a call whose tool ran another model (specs/model-mismatch-notice, C-02).
  const notices = modelNotices(step);
  const noticeRows = (spanIds: ReadonlySet<string> | undefined): Row[] =>
    notices
      .filter((notice) => spanIds === undefined || spanIds.has(notice.spanId))
      .flatMap((notice) => wrap(`! ${safe(formatModelNotice(notice))}`, width))
      .map((text) => row(text, 'warn'));
  if (headers.every((header) => header === undefined)) {
    const output = lineRows([...step.output, ...(step.partialLine === '' ? [] : [step.partialLine])]);
    // A call with a notice and no output still says it printed nothing, and how it exited.
    const empty = notices.length > 0 && output.length === 0 ? [row(emptyOutputText(step), 'dim')] : [];
    return [...noticeRows(undefined), ...output, ...empty];
  }
  const mark = ascii ? '-' : '─';
  const dropped = step.blocksDropped ?? 0;
  const shown = new Set(
    blocks
      .filter(
        (block, index) =>
          headers[index] !== undefined && [...block.lines, block.partialLine].some((l) => l.trim() !== ''),
      )
      .map((block) => block.spanId),
  );
  // A notice whose call has no block on screen is shown above the blocks, so none is lost.
  const unplaced = new Set(notices.map((notice) => notice.spanId).filter((id) => !shown.has(id)));
  const rows: Row[] = [
    ...noticeRows(unplaced),
    ...(dropped > 0
      ? [row(clip(`(${dropped} earlier call${dropped === 1 ? '' : 's'} not kept)`, width, ascii), 'dim')]
      : []),
  ];
  blocks.forEach((block, index) => {
    const header = headers[index];
    const lines = [...block.lines, ...(block.partialLine === '' ? [] : [block.partialLine])];
    if (header === undefined || lines.every((line) => line.trim() === '')) {
      return;
    }
    const title = `${mark}${mark} ${safe(formatOutputBlockHeader(header, ascii))} `;
    rows.push(
      row(clip(title + mark.repeat(Math.max(0, width - Array.from(title).length)), width, ascii), 'accent'),
    );
    rows.push(...noticeRows(new Set([block.spanId])));
    rows.push(...lineRows(lines));
  });
  return rows;
}

/** How many rows the output of the shown step takes at this width, for the scroll limit. */
export function outputLinesOf(run: RunState, ui: UiState, width: number, ascii = false): number {
  const step = shownStep(run, ui);
  return step === undefined ? 0 : outputWrapped(step, width, ascii, ui.source).length;
}

/** How many rows the reasoning of the shown step takes at this width, for the scroll limit. */
export function reasoningLinesOf(run: RunState, ui: UiState, width: number): number {
  const step = shownStep(run, ui);
  return step === undefined ? 0 : reasoningWrapped(step, width).length;
}

/** What stands in the output pane of a step that has not printed anything. */
function emptyOutputText(step: StepView): string {
  if (!FINISHED.has(step.status)) {
    return '(no output yet)';
  }
  const exit = [...step.runners].reverse().find((r) => r.exitCode !== undefined)?.exitCode;
  return exit === undefined ? '(no output)' : `(no output, exit code ${exit})`;
}

function detailRows(
  run: RunState,
  ui: UiState,
  layout: Layout,
  options: ScreenOptions,
): { rows: Row[]; outputLines: number; reasoningLines: number } {
  const step = shownStep(run, ui);
  const width = layout.detailWidth;
  if (step === undefined) {
    const waiting =
      run.status === 'running' ? 'Waiting for the run to start...' : 'Nothing was recorded for this run.';
    return { rows: [row(clip(waiting, width, options.ascii), 'dim')], outputLines: 0, reasoningLines: 0 };
  }

  const { glyph, word } = stepMark(step.status, options.ascii);
  const attempt = step.attempts > 1 ? `  attempt ${step.attempts}` : '';
  const waiting = step.waitingFor === undefined ? '' : `  waiting for ${safe(step.waitingFor)}`;
  const large = ui.enlarged ? '  (enlarged, Esc to return)' : '';
  const title = row(
    clip(`${glyph} ${safe(step.id)}  ${word}${attempt}${waiting}${large}`, width, options.ascii),
    stepTone(step.status),
  );

  // keep at least two rows for the output, so a long list of facts never hides it
  const room = Math.max(0, layout.detailRows - 3);
  const stepRequests = (run.ownershipRequests ?? []).filter((req) => req.stepId === step.id);
  const info = infoRows(step, width, options.ascii, stepRequests).slice(0, room);

  // a long line is wrapped over several rows, so scrolling counts rows as they are drawn
  const lines = outputWrapped(step, width, options.ascii, ui.source);
  const thinking = reasoningWrapped(step, width);
  const reasoning = ui.panel === 'reasoning';
  const shown: readonly Row[] = reasoning ? thinking.map((text) => row(text, 'normal')) : lines;
  const total = shown.length;
  const visible = Math.max(1, layout.detailRows - 1 - info.length - 1);
  const limit = Math.max(0, total - visible);
  const scroll = Math.min(reasoning ? ui.reasoningScroll : ui.scroll, limit);
  const end = total - scroll;
  const window = shown.slice(Math.max(0, end - visible), end);

  const mark = options.ascii ? '-' : '─';
  const state =
    scroll > 0
      ? ` (${scroll} line${scroll === 1 ? '' : 's'} back${reasoning ? '' : ', f to follow'})`
      : ui.follow || reasoning
        ? ''
        : ' (paused, f to follow)';
  const divider = row(
    clip(`${mark} ${reasoning ? 'reasoning' : 'output'}${state} `.padEnd(width, mark), width, options.ascii),
    'dim',
  );
  const output = [...window];
  if (!reasoning && step.outputTruncated && scroll === 0) {
    output.push(
      row(clip('(stored output for this run ran out; the rest is not shown)', width, options.ascii), 'dim'),
    );
  }
  if (output.length === 0) {
    output.push(row(reasoning ? '(no reasoning yet)' : emptyOutputText(step), 'dim'));
  }
  return {
    rows: [title, ...info, divider, ...output].slice(0, Math.max(1, layout.detailRows)),
    outputLines: lines.length,
    reasoningLines: thinking.length,
  };
}

export function helpRows(width: number, ascii: boolean): Row[] {
  const arrows = ascii ? 'up/down' : '↑/↓';
  return [
    row('Keys', 'accent'),
    row(`${arrows}, j/k   select a step (or scroll, with tab)`, 'normal'),
    row('g / G        first / last step', 'normal'),
    row('PgUp, u      scroll the output back', 'normal'),
    row('PgDn, d      scroll the output forward', 'normal'),
    row('f            follow the newest output', 'normal'),
    row('tab          move the arrow keys between the panes', 'normal'),
    row('?            close this', 'normal'),
    row('b            the board: notes between steps', 'normal'),
    row('r / o        the reasoning / the output of the step', 'normal'),
    row('m            the replies as written / drawn', 'normal'),
    row('[ ]          move between the panes of running steps', 'normal'),
    row('Enter, z     enlarge the pane; Esc puts it back', 'normal'),
    row('q, ctrl-c    quit', 'normal'),
  ].map((r) => ({ ...r, text: clip(r.text, width, ascii) }));
}

/** The block of panes of the running steps, with the line that separates it from the detail pane under it. */
function paneBlock(run: RunState, ui: UiState, layout: Layout, options: ScreenOptions): Row[] {
  const found = panesFor(run, {
    rows: layout.paneRows,
    width: layout.detailWidth,
    focus: ui.pane,
    offset: ui.paneOffset,
    ascii: options.ascii,
  });
  const rule = options.ascii ? '-' : '─';
  // the line under the block says what the block is and which keys move in it, so it does not look like the area focus
  const label = `${rule}${rule} Running steps ${found.panes.length} of ${found.running}   [ ] move ${rule}${rule}`;
  return [
    ...paneBlockRows(found, layout.detailWidth, options.ascii),
    row(
      clip(label, layout.detailWidth, options.ascii) +
        rule.repeat(Math.max(0, layout.detailWidth - Array.from(label).length)),
      'dim',
    ),
  ];
}

const AREA_NAME: Readonly<Record<UiState['focus'], string>> = {
  list: 'Steps',
  detail: 'Detail',
  board: 'Board',
};

/** The title of one area. The focused one is inverse and starts with a marker, the rest are dim with a blank in its place. */
export function focusTitle(name: string, focused: boolean, width: number, ascii: boolean): Row {
  const marker = focused ? (ascii ? '>' : '▶') : ' ';
  return row(fit(`${marker} ${name}`, width, ascii), focused ? 'accent' : 'dim', focused);
}

function titlesFor(run: RunState, ui: UiState, layout: Layout, options: ScreenOptions): Titles {
  const docked = layout.dockWidth > 0;
  const boardInPlace = ui.board && !docked;
  const step = shownStep(run, ui);
  const detailName = ui.help
    ? 'Help'
    : boardInPlace
      ? 'Board (replaces Detail)'
      : step === undefined
        ? 'Detail'
        : `Detail: ${safe(step.id)}`;
  // the middle area is the board while it replaces the detail, so the board's keys are that area's keys
  const middleFocused = boardInPlace ? ui.focus === 'board' : ui.focus === 'detail';
  return {
    list: focusTitle(`Steps (${run.steps.length})`, ui.focus === 'list', layout.listWidth, options.ascii),
    detail: focusTitle(detailName, middleFocused, layout.detailWidth, options.ascii),
    dock: focusTitle('Board', docked && ui.focus === 'board', layout.dockWidth, options.ascii),
  };
}

function footerRow(
  run: RunState,
  ui: UiState,
  layout: Layout,
  options: ScreenOptions,
  hasBoard: boolean,
): Row {
  const arrows = options.ascii ? 'up/down' : '↑↓';
  // the question about a run is never hidden by news: d and c act on it
  if (ui.confirmQuit) {
    return row(
      clip('quit: d detach (the run keeps going)   c cancel the run   n stay', layout.columns, options.ascii),
      'warn',
    );
  }
  if (ui.notice !== undefined) {
    return row(clip(ui.notice, layout.columns, options.ascii), 'info');
  }
  const order = areaOrder({ hasBoard });
  const found = order.indexOf(ui.focus);
  const next = AREA_NAME[order[((found === -1 ? order.length - 1 : found) + 1) % order.length] ?? 'list'];
  const marker = options.ascii ? '>' : '▶';
  const follow = ui.follow ? 'f follow*' : 'f follow';
  const view = ui.source ? 'm drawn' : 'm source';
  const panes = run.steps.some((s) => s.status === 'RUNNING') ? '   [ ] running steps' : '';
  // the next stop comes first: it is what a person who is lost needs, and a narrow screen cuts the line from the right
  const keys =
    ui.focus === 'board'
      ? `Tab ${next}   ${arrows} move   b ${layout.dockWidth > 0 ? 'back to the steps' : 'close board'}   ? help   q quit`
      : ui.focus === 'list'
        ? `Tab ${next}   ${arrows} choose a step${panes}   b board   ${view}   ? help   q quit`
        : `Tab ${next}   ${arrows} PgUp/PgDn scroll   ${follow}${panes}   b board   ${view}   ? help   q quit`;
  return row(clip(`${marker} ${AREA_NAME[ui.focus]}   ${keys}`, layout.columns, options.ascii), 'dim');
}

/** Everything the screen shows, as rows. Pure: the same run, state and size always give the same rows. */
function buildBody(
  run: RunState,
  ui: UiState,
  layout: Layout,
  options: ScreenOptions,
  board?: BoardPane,
): Screen {
  const header = row(
    clip(formatHeader(run, { ascii: options.ascii }), layout.columns, options.ascii),
    runTone(run.status),
  );
  if (layout.mode === 'too-small') {
    return {
      header,
      list: [],
      detail: tooSmallRows(layout),
      dock: [],
      footer: row('', 'dim'),
      outputLines: 0,
      panes: [],
      reasoningLines: 0,
    };
  }
  const list = listRows(run, ui, layout, options);
  // The help and the board in place of the detail pane have the rows the panes would have taken: nothing is drawn there,
  // and the footer must not move up.
  const whole: Layout =
    layout.paneRows > 0
      ? { ...layout, detailRows: layout.detailRows + layout.paneRows + 1, paneRows: 0, paneCap: 0 }
      : layout;
  if (ui.help) {
    return {
      header,
      list,
      detail: [
        ...helpRows(layout.detailWidth, options.ascii),
        ...boardHelpRows(layout.detailWidth, options.ascii),
      ].slice(0, whole.detailRows),
      dock: [],
      footer: footerRow(run, ui, layout, options, board !== undefined),
      outputLines: 0,
    };
  }
  const docked = layout.dockWidth > 0;
  const dock = docked ? boardRows(board, layout.dockWidth, layout.dockRows, { ascii: options.ascii }) : [];
  if (ui.board && !docked) {
    const rows = boardRows(board, layout.detailWidth, whole.detailRows, { ascii: options.ascii });
    return {
      header,
      list,
      detail: rows,
      dock,
      footer: footerRow(run, ui, layout, options, board !== undefined),
      outputLines: 0,
    };
  }
  const { rows, outputLines, reasoningLines } = detailRows(run, ui, layout, options);
  const panes = layout.paneRows > 0 && !ui.enlarged ? paneBlock(run, ui, layout, options) : [];
  return {
    header,
    list,
    detail: rows,
    dock,
    footer: footerRow(run, ui, layout, options, board !== undefined),
    outputLines,
    reasoningLines,
    panes,
  };
}

export function buildScreen(
  run: RunState,
  ui: UiState,
  layout: Layout,
  options: ScreenOptions,
  board?: BoardPane,
): Screen {
  const screen = buildBody(run, ui, layout, options, board);
  return layout.titleRows > 0 ? { ...screen, titles: titlesFor(run, ui, layout, options) } : screen;
}

import {
  type AttemptView,
  activeSteps,
  formatDuration,
  formatModelNotice,
  formatOutputBlockHeader,
  modelNotices,
  type OwnershipRequestView,
  outputBlockHeaders,
  type RunState,
  readMarkdown,
  runMark,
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
import {
  attemptOf,
  cutCommand,
  failurePolicy,
  lineKind,
  stepOfAttempt,
  stepSpends,
  tokens,
} from './run-model.js';
import {
  asciiOnly,
  costReason,
  keyBar,
  money,
  runCostText,
  shortId,
  windowStart,
  wrapWords,
} from './text.js';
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
  /** The time, for the durations of what is running. Without it they run to the last record. */
  readonly now?: Date | undefined;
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
  /** One line of figures above the panes. */
  readonly strip?: Row;
}

/** One title row for each area: its name, and the focused one marked so that colour is not needed to see it. */
export interface Titles {
  readonly list: Row;
  readonly detail: Row;
  /** Only drawn when the board is docked. */
  readonly dock: Row;
}

const row = (text: string, tone: Tone = 'normal', selected = false): Row => ({ text, tone, selected });

/** The screen with nothing above 7 bits in it, for ASCII mode. */
export function asciiScreen(screen: Screen): Screen {
  const one = (r: Row): Row => ({
    ...r,
    text: asciiOnly(r.text),
    ...(r.segments === undefined
      ? {}
      : { segments: r.segments.map((s) => ({ ...s, text: asciiOnly(s.text) })) }),
  });
  return {
    ...screen,
    header: one(screen.header),
    list: screen.list.map(one),
    detail: screen.detail.map(one),
    dock: screen.dock.map(one),
    footer: one(screen.footer),
    ...(screen.panes === undefined ? {} : { panes: screen.panes.map(one) }),
    ...(screen.strip === undefined ? {} : { strip: one(screen.strip) }),
    ...(screen.titles === undefined
      ? {}
      : {
          titles: {
            list: one(screen.titles.list),
            detail: one(screen.titles.detail),
            dock: one(screen.titles.dock),
          },
        }),
  };
}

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

function elapsedMs(from: string | undefined, to: string | undefined): number | undefined {
  const a = from === undefined ? Number.NaN : Date.parse(from);
  const b = to === undefined ? Number.NaN : Date.parse(to);
  return Number.isFinite(a) && Number.isFinite(b) && b >= a ? b - a : undefined;
}

function tookText(attempt: AttemptView): string {
  const ms = elapsedMs(attempt.startedAt, attempt.endedAt);
  return ms === undefined ? '' : ` after ${formatDuration(ms)}`;
}

function stepDuration(step: StepView, options: ScreenOptions): string {
  const end = step.status === 'RUNNING' ? options.now?.toISOString() : step.endedAt;
  const ms = elapsedMs(step.startedAt, end);
  return ms === undefined ? '' : formatDuration(ms);
}

function listRows(run: RunState, ui: UiState, layout: Layout, options: ScreenOptions): Row[] {
  const height = layout.listRows;
  const width = layout.listWidth;
  const { ascii } = options;
  if (run.steps.length === 0) {
    return [row(fit('waiting for steps...', width, ascii), 'dim')];
  }
  const start = windowStart(run.steps.length, ui.selected, height);
  const shown = run.steps.slice(start, start + height);
  const parent = (id: string): string | undefined => run.structure?.find((s) => s.id === id)?.expandedFrom;
  const names = shown.map((step) =>
    parent(step.id) === undefined ? safe(step.id) : `${ascii ? '`-' : '└'} ${safe(step.id)}`,
  );
  const word = Math.max(...shown.map((step) => stepMark(step.status, ascii).word.length));
  const longest = Math.max(...names.map((name) => Array.from(name).length));
  // the marker, the mark, and one space before the word
  const spare = width - 4 - 1 - word;
  let tries = shown.some((step) => step.attempts > 1) ? 8 : 0;
  let time = shown.some((step) => stepDuration(step, options) !== '') ? 7 : 0;
  if (spare - tries - time < Math.min(longest, 14)) time = 0;
  if (spare - tries - time < Math.min(longest, 8)) tries = 0;
  const name = Math.max(1, Math.min(longest, spare - tries - time));
  return shown.map((step, i) => {
    const index = start + i;
    const selected = index === ui.selected;
    const marker = selected ? (ascii ? '>' : '▸') : ' ';
    const look = stepMark(step.status, ascii);
    const from = parent(step.id);
    const extra = [
      ...(step.waitingFor === undefined ? [] : [`waiting for ${safe(step.waitingFor)}`]),
      ...(from === undefined ? [] : [`from ${safe(from)}`]),
    ].join('  ');
    const head = `${marker} ${look.glyph} ${fit(names[i] ?? '', name, ascii)} `;
    const columns = [
      fit(look.word, word, ascii),
      time > 0 ? stepDuration(step, options).padStart(time) : '',
      tries > 0 ? (step.attempts > 1 ? ` ${step.attempts} tries` : ' '.repeat(tries)) : '',
    ].join('');
    let base = `${head}${columns}${extra === '' ? '' : `  ${extra}`}`.trimEnd();
    // what a step waits for, or where it came from, is worth more than its time and tries
    if (extra !== '' && Array.from(base).length > width) {
      base = `${marker} ${look.glyph} ${clip(names[i] ?? '', name, ascii)} ${look.word}  ${extra}`;
    }
    return row(clip(base, width, ascii), stepTone(step.status), selected);
  });
}

/** The most calls the table of an attempt lists; earlier ones are counted. */
const MAX_COMMAND_ROWS = 6;

/** What happened: each call of the attempt with its text, its runner, how it ended and how long it took. */
function commandRows(step: StepView, width: number, ascii: boolean): Row[] {
  const calls = step.runners;
  if (calls.length === 0) {
    return [];
  }
  const skipped = Math.max(0, calls.length - MAX_COMMAND_ROWS);
  const shown = calls.slice(skipped);
  const runnerWidth = Math.min(14, Math.max(...shown.map((r) => safe(r.name).length)));
  const text = Math.max(8, width - 4 - 2 - runnerWidth - 2 - 9 - 2 - 6);
  const out: Row[] = [row(`What happened${skipped > 0 ? ` (${skipped} earlier not shown)` : ''}`, 'dim')];
  shown.forEach((runner, index) => {
    const label = safe(cutCommand(sanitize(runner.label ?? runner.name), ascii));
    const failed = runner.exitCode === undefined ? runner.status === 'error' : runner.exitCode !== 0;
    const mark = failed ? (ascii ? 'x' : '×') : ascii ? '+' : '√';
    const exit =
      runner.exitCode !== undefined
        ? `${mark} ${runner.exitCode}`
        : runner.status === 'running'
          ? 'running'
          : `${mark} ${runner.status}`;
    const took = elapsedMs(runner.startedAt, runner.endedAt);
    const line = `${String(skipped + index + 1).padStart(2)}  ${fit(label, text, ascii)}  ${fit(safe(runner.name), runnerWidth, ascii)}  ${fit(exit, 9, ascii)}  ${took === undefined ? '-' : formatDuration(took)}`;
    out.push(row(clip(line, width, ascii), failed ? 'bad' : 'normal'));
  });
  return out;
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
  // the agents' tokens and cost; the commands are in the table under them
  for (const line of runnerLines(step).filter((text) => text.startsWith('runners:'))) {
    add(line);
  }
  for (const skipped of step.skipped) {
    const why = safe(skipped.reason);
    add(`skipped: ${safe(skipped.runner)}${why === '' ? '' : ` (${why})`}`, 'warn');
  }
  rows.push(...commandRows(step, width, ascii));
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

/** The tabs of a step with several attempts, the shown one in brackets. */
function attemptTabs(step: StepView, shown: number, width: number, ascii: boolean): Row {
  const newest = step.history[step.history.length - 1]?.attempt;
  const tabs = step.history.map((attempt) => {
    const { glyph } = stepMark(attempt.outcome, ascii);
    const latest = attempt.attempt === newest ? (ascii ? ' - latest' : ' · latest') : '';
    const text = `Try ${attempt.attempt}${latest} ${glyph}`;
    return attempt.attempt === shown ? `[${text}]` : ` ${text} `;
  });
  const line = `${tabs.join(' ')}   , . switch`;
  // with many attempts the shown one stays in view
  const at = step.history.findIndex((a) => a.attempt === shown);
  const short = `${at > 0 ? '< ' : ''}${tabs[at] ?? ''}${at < tabs.length - 1 ? ' >' : ''}   , . of ${tabs.length}`;
  return row(clip(line.length <= width ? line : short, width, ascii), 'accent');
}

/** The cost of the run: the total in words, why it is not complete, and what each step spent. */
function costRows(run: RunState, width: number, ascii: boolean): Row[] {
  const line = (text: string, tone: Tone = 'normal'): Row => row(clip(text, width, ascii), tone);
  const reason = costReason(run.cost);
  const out: Row[] = [
    line(`Total        ${runCostText(run.cost)}`, 'accent'),
    ...(reason === undefined ? [] : wrapWords(`             ${reason}`, width).map((t) => line(t, 'dim'))),
    line(`Model calls  ${run.cost.calls}`),
  ];
  const steps = stepSpends(run.steps);
  if (steps.length === 0) {
    return [...out, line('No step has called a model.', 'dim')];
  }
  const name = Math.min(20, Math.max(4, ...steps.map((s) => safe(s.id).length)));
  const bar = 10;
  const full = width >= name + 2 + 5 + 2 + 13 + 2 + 12 + 2 + bar;
  out.push(row(''));
  out.push(
    line(
      full
        ? `${fit('step', name)}  calls  ${fit('tokens in/out', 13)}  ${'cost'.padStart(12)}  share`
        : `${fit('step', name)}  calls  cost`,
      'dim',
    ),
  );
  for (const step of steps) {
    const cost =
      step.cost.calls === 0 || step.cost.unknown >= step.cost.calls
        ? 'unknown'
        : `${step.cost.unknown > 0 ? 'at least ' : ''}${money(step.cost.usd)}`;
    const running = step.running > 0 ? ` +${step.running} running` : '';
    // no bar for a step whose cost is unknown: unknown is never drawn as zero
    const filled = step.share === undefined ? undefined : Math.round(step.share * bar);
    const drawn =
      filled === undefined
        ? ''
        : `${(ascii ? '#' : '█').repeat(filled)}${(ascii ? '.' : '░').repeat(bar - filled)}`;
    const head = `${fit(safe(step.id), name, ascii)}  ${String(step.cost.calls).padStart(5)}`;
    const used = `${tokens(step.inputTokens)} / ${tokens(step.outputTokens)}`;
    out.push(
      line(
        full
          ? `${head}  ${fit(used, 13)}  ${cost.padStart(12)}  ${drawn}${running}`
          : `${head}  ${cost}${running}`,
      ),
    );
  }
  out.push(row(''));
  out.push(
    ...wrapWords('Bars show each step’s share of the known total.'.replace('’', "'"), width).map((t) =>
      line(t, 'dim'),
    ),
  );
  return out;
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

/** The step the detail pane reads: the shown step as it was in the shown attempt. */
function viewStep(run: RunState, ui: UiState): StepView | undefined {
  const step = shownStep(run, ui);
  return step === undefined ? undefined : stepOfAttempt(step, attemptOf(step, ui.attempt));
}

const KIND_TONE: Readonly<Record<ReturnType<typeof lineKind>, Tone>> = {
  added: 'good',
  removed: 'bad',
  expected: 'info',
  error: 'bad',
  plain: 'normal',
};

interface Output {
  readonly rows: readonly Row[];
  /** The index in `rows` where each line that matches the search starts. */
  readonly matches: readonly number[];
}

/**
 * The output of a step as drawn: each line wrapped to the width (or cut at it), so scrolling counts rows and not lines. A
 * step of several calls shows each call under a header row (specs/message-rendering, AC-01).
 */
function outputDrawn(
  step: StepView,
  width: number,
  ascii: boolean,
  view: Pick<UiState, 'source' | 'wrap' | 'search' | 'match'>,
): Output {
  // an agent's Markdown is drawn unless the person asked for the source (`m`); a shell step's output never is
  const drawn = !view.source && step.runners.some((runner) => runner.operation === 'invoke_agent');
  const needle = view.search.toLowerCase();
  // two columns are kept for the marks of the matches while there is a search
  const gutter = needle === '' ? 0 : 2;
  const room = Math.max(1, width - gutter);
  const rows: Row[] = [];
  const matches: number[] = [];
  const push = (made: readonly Row[], text: string): void => {
    const hit = needle !== '' && text.toLowerCase().includes(needle);
    const current = hit && matches.length === view.match;
    if (hit) {
      matches.push(rows.length);
    }
    made.forEach((one, index) => {
      if (gutter === 0) {
        rows.push(one);
        return;
      }
      const mark = index === 0 && hit ? (current ? '> ' : '* ') : '  ';
      rows.push({
        ...one,
        text: `${mark}${one.text}`,
        selected: current,
        ...(one.segments === undefined
          ? {}
          : { segments: [{ text: mark, style: 'plain' as const }, ...one.segments] }),
      });
    });
  };
  const lineRows = (lines: readonly string[]): void => {
    if (drawn) {
      const source = lines.map((line) => sanitize(line)).join('\n');
      for (const one of markdownRows(readMarkdown(source), room, ascii)) {
        push([one], one.text);
      }
      return;
    }
    for (const line of lines) {
      const flat = flatLine(line);
      const kind = lineKind(flat);
      const parts = view.wrap ? wrapWords(flat, room) : [clip(flat, room, ascii)];
      push(
        parts.map((text) => ({
          ...row(text, KIND_TONE[kind]),
          ...(kind === 'error' ? { segments: [{ text, style: 'strong' as const }] } : {}),
        })),
        flat,
      );
    }
  };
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
    rows.push(...noticeRows(undefined));
    const before = rows.length;
    lineRows([...step.output, ...(step.partialLine === '' ? [] : [step.partialLine])]);
    // A call with a notice and no output still says it printed nothing, and how it exited.
    if (notices.length > 0 && rows.length === before) {
      rows.push(row(emptyOutputText(step), 'dim'));
    }
    return { rows, matches };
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
  rows.push(...noticeRows(unplaced));
  if (dropped > 0) {
    rows.push(
      row(clip(`(${dropped} earlier call${dropped === 1 ? '' : 's'} not kept)`, width, ascii), 'dim'),
    );
  }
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
    lineRows(lines);
  });
  return { rows, matches };
}

/** How many rows the output of the shown step takes at this width, for the scroll limit. */
export function outputLinesOf(run: RunState, ui: UiState, width: number, ascii = false): number {
  const step = viewStep(run, ui);
  return step === undefined ? 0 : outputDrawn(step, width, ascii, ui).rows.length;
}

/** The rows where the matches of the output search start. */
export function matchRowsOf(run: RunState, ui: UiState, width: number, ascii = false): readonly number[] {
  const step = viewStep(run, ui);
  return step === undefined || ui.search === '' ? [] : outputDrawn(step, width, ascii, ui).matches;
}

/** How many rows the cost panel takes at this width. */
export function costLinesOf(run: RunState, width: number, ascii = false): number {
  return costRows(run, width, ascii).length;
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
  const { ascii } = options;
  if (ui.panel === 'cost') {
    const all = costRows(run, width, ascii);
    const start = Math.min(ui.costScroll, Math.max(0, all.length - layout.detailRows));
    return { rows: all.slice(start, start + layout.detailRows), outputLines: 0, reasoningLines: 0 };
  }
  if (step === undefined) {
    const waiting =
      run.status === 'running' ? 'Waiting for the run to start...' : 'Nothing was recorded for this run.';
    return { rows: [row(clip(waiting, width, ascii), 'dim')], outputLines: 0, reasoningLines: 0 };
  }

  const attempt = attemptOf(step, ui.attempt);
  const seen = stepOfAttempt(step, attempt);
  const several = step.history.length > 1;
  const { glyph, word } = stepMark(step.status, ascii);
  const number = several ? (attempt?.attempt ?? step.attempts) : step.attempts;
  const tried = step.attempts > 1 ? `  attempt ${number}${several ? ` of ${step.attempts}` : ''}` : '';
  const took = stepDuration(step, options);
  const waiting = step.waitingFor === undefined ? '' : `  waiting for ${safe(step.waitingFor)}`;
  const large = ui.enlarged ? '  (enlarged, Esc to return)' : '';
  const title = row(
    clip(
      `${glyph} ${safe(step.id)}  ${word}${took === '' ? '' : `  ${took}`}${tried}${waiting}${large}`,
      width,
      ascii,
    ),
    stepTone(step.status),
  );
  const tabs = several && attempt !== undefined ? [attemptTabs(step, attempt.attempt, width, ascii)] : [];
  const past =
    several && attempt !== undefined && attempt.attempt !== step.history[step.history.length - 1]?.attempt
      ? [
          row(
            clip(
              `attempt ${attempt.attempt}: ${safe(attempt.outcome).toLowerCase()}${tookText(attempt)}${attempt.reason === undefined ? '' : `: ${safe(sanitize(attempt.reason).split('\n')[0] ?? '')}`}`,
              width,
              ascii,
            ),
            'warn',
          ),
        ]
      : [];
  const sentence = failurePolicy(run, step.id);
  const policy = sentence === undefined ? [] : [row(clip(safe(sentence), width, ascii), 'dim')];

  // the output keeps a fair part of the pane, however many facts there are
  const keep = Math.max(2, Math.min(8, Math.floor(layout.detailRows / 3)));
  const room = Math.max(0, layout.detailRows - 2 - keep - tabs.length - policy.length);
  const stepRequests = (run.ownershipRequests ?? []).filter((req) => req.stepId === step.id);
  // the reason of the latest attempt belongs to it, not to an earlier one that is being read
  const facts = past.length === 0 ? seen : { ...seen, reason: undefined };
  const info = [
    ...tabs,
    ...[...past, ...infoRows(facts, width, ascii, stepRequests)].slice(0, room),
    ...policy,
  ];

  const reasoning = ui.panel === 'reasoning';
  const lines = outputDrawn(seen, width, ascii, ui);
  const thinking = reasoningWrapped(step, width);
  const shown: readonly Row[] = reasoning ? thinking.map((text) => row(text, 'normal')) : lines.rows;
  const total = shown.length;
  const visible = Math.max(1, layout.detailRows - 1 - info.length - 1);
  const limit = Math.max(0, total - visible);
  const scroll = Math.min(reasoning ? ui.reasoningScroll : ui.scroll, limit);
  const end = total - scroll;
  const window = shown.slice(Math.max(0, end - visible), end);

  const mark = ascii ? '-' : '─';
  const found =
    ui.search === '' && !ui.searching
      ? ''
      : ` /${safe(ui.search)}${ui.searching ? '_' : ''}: ${
          lines.matches.length === 0 ? 'no match' : `${ui.match + 1} of ${lines.matches.length} lines`
        }`;
  const state = `${found}${ui.wrap || reasoning ? '' : ' (no wrap)'}${
    scroll > 0
      ? ` (${scroll} line${scroll === 1 ? '' : 's'} back${reasoning ? '' : ', f to follow'})`
      : ui.follow || reasoning
        ? ''
        : ' (paused, f to follow)'
  }`;
  const divider = row(
    clip(`${mark} ${reasoning ? 'reasoning' : 'output'}${state} `.padEnd(width, mark), width, ascii),
    'dim',
  );
  const output = [...window];
  if (!reasoning && step.outputTruncated && scroll === 0) {
    output.push(
      row(clip('(stored output for this run ran out; the rest is not shown)', width, ascii), 'dim'),
    );
  }
  if (output.length === 0) {
    output.push(row(reasoning ? '(no reasoning yet)' : emptyOutputText(seen), 'dim'));
  }
  return {
    rows: [title, ...info, divider, ...output].slice(0, Math.max(1, layout.detailRows)),
    outputLines: lines.rows.length,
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
    row('c            the cost of the run', 'normal'),
    row(', .          the earlier / later attempt of the step', 'normal'),
    row('/            search the output; n / N next and previous', 'normal'),
    row('w            wrap or cut long output lines', 'normal'),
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
      : ui.panel === 'cost'
        ? 'Cost'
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
  const width = layout.columns - 1;
  if (ui.searching) {
    return row(clip('type to search   Enter go   Esc clear   Backspace delete', width, options.ascii), 'dim');
  }
  const follow = ui.follow ? 'f follow*' : 'f follow';
  const view = ui.source ? 'm drawn' : 'm source';
  const panes = run.steps.some((s) => s.status === 'RUNNING') ? ['[ ] running steps'] : [];
  const tries = (shownStep(run, ui)?.history.length ?? 0) > 1 ? [', . attempt'] : [];
  const matchKeys = ui.search === '' ? [] : ['n N match'];
  // the next stop comes first: it is what a person who is lost needs, and a narrow screen drops keys from the right
  const keys =
    ui.focus === 'board'
      ? [`${arrows} move`, `b ${layout.dockWidth > 0 ? 'back to the steps' : 'close board'}`]
      : ui.focus === 'list'
        ? [`${arrows} choose a step`, ...tries, ...panes, 'b board', 'c cost', '/ search', view]
        : [
            `${arrows} PgUp/PgDn scroll`,
            ...matchKeys,
            '/ search',
            follow,
            ...tries,
            ...panes,
            'w wrap',
            'c cost',
            'b board',
            view,
          ];
  return row(
    keyBar([`${marker} ${AREA_NAME[ui.focus]}`, `Tab ${next}`, ...keys], '? help  q quit', width),
    'dim',
  );
}

/** The run in one line. On a narrow screen the start, the id and the step count give way before the cost does. */
function headerText(run: RunState, width: number, options: ScreenOptions): string {
  const { glyph, word } = runMark(run.status, options.ascii);
  const running = activeSteps(run).length;
  const end =
    run.endedAt ?? (run.status === 'running' ? options.now?.toISOString() : undefined) ?? run.lastAt;
  const parts: { text: string; drop: number }[] = [
    { text: `indaba ${run.workflow === undefined ? 'run' : safe(run.workflow)}`, drop: 0 },
    { text: `${glyph} ${word}`, drop: 0 },
    { text: `${run.steps.length} step${run.steps.length === 1 ? '' : 's'}`, drop: 3 },
    ...(running > 1 ? [{ text: `${running} running`, drop: 2 }] : []),
    ...(run.startedAt === undefined
      ? []
      : [{ text: `started ${safe(run.startedAt.slice(0, 16).replace('T', ' '))}`, drop: 5 }]),
    { text: `elapsed ${formatDuration(elapsedMs(run.startedAt, end))}`, drop: 1 },
    ...(run.traceId === undefined
      ? []
      : [{ text: `run ${shortId(safe(run.traceId), options.ascii)}`, drop: 4 }]),
    { text: `cost ${runCostText(run.cost)}`, drop: 0 },
  ];
  for (let level = 5; level > 0; level -= 1) {
    if (parts.map((p) => p.text).join(' | ').length <= width) {
      break;
    }
    for (let i = parts.length - 1; i >= 0; i -= 1) {
      if (parts[i]?.drop === level) {
        parts.splice(i, 1);
      }
    }
  }
  return parts.map((p) => p.text).join(' | ');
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
    clip(headerText(run, layout.columns, options), layout.columns, options.ascii),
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
  const body = buildBody(run, ui, layout, options, board);
  const screen = layout.titleRows > 0 ? { ...body, titles: titlesFor(run, ui, layout, options) } : body;
  return options.ascii ? asciiScreen(screen) : screen;
}

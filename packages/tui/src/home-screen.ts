import { formatDuration, type RunSummary, sanitize } from '@indaba/engine';
import { type HomeState, isFiltered, visibleRuns } from './home-state.js';
import { type KeyDef, shippedKeys } from './keymap.js';
import { clip, fit, type Layout } from './layout.js';
import { durationMs, ofWorkflow, summaryOf } from './runs-model.js';
import { asciiScreen, focusTitle, type Row, type Screen, type Tone, tooSmallRows } from './screen.js';
import {
  costReason,
  keyBar,
  money,
  runCostText,
  shortCostText,
  shortId,
  windowStart,
  wrapWords,
} from './text.js';

export interface HomeScreenOptions {
  readonly ascii: boolean;
  /** A way to open a run was supplied, so the key line and `?` name `Enter`. */
  readonly canOpen: boolean;
  /** A control that starts and stops runs was supplied, so the keys `n`, `s` and `R` are named. */
  readonly canControl?: boolean;
  /** A registry control was supplied, so the key `w` is named. */
  readonly canManage?: boolean;
  /** The time, for the durations of running runs and the seven-day figures. Without it neither is shown. */
  readonly now?: Date;
  /** Whether the run was started here and is still going. */
  readonly canStop?: (runId: string) => boolean;
}

const row = (text: string, tone: Tone = 'normal', selected = false): Row => ({ text, tone, selected });

/** Text that came from a trace, safe for a terminal and on one line. */
function safe(text: string): string {
  return sanitize(text).replace(/[\r\n\t]+/g, ' ');
}

/** A mark and a word for each state, so colour is never the only sign (epic R-03). One cell each. */
const MARKS: Readonly<Record<RunSummary['status'], { readonly mark: string; readonly plain: string }>> = {
  completed: { mark: '√', plain: '+' },
  failed: { mark: '×', plain: 'x' },
  running: { mark: '●', plain: '*' },
  escalated: { mark: '▲', plain: '!' },
  cancelled: { mark: '○', plain: '-' },
  unknown: { mark: '?', plain: '?' },
};

const TONES: Readonly<Record<RunSummary['status'], Tone>> = {
  completed: 'good',
  failed: 'bad',
  running: 'info',
  escalated: 'accent',
  cancelled: 'warn',
  unknown: 'warn',
};

function startedText(startedAt: string | undefined): string {
  return startedAt === undefined ? '-' : safe(startedAt.slice(0, 16).replace('T', ' '));
}

const STOPPED: ReadonlySet<RunSummary['status']> = new Set(['running', 'failed', 'escalated']);

/** The workflow's name, and the step a running, failed or escalated run is at when the trace says. */
function nameOf(run: RunSummary): string {
  const name = run.workflow === undefined ? '(unnamed)' : safe(run.workflow);
  return run.stoppedAt !== undefined && STOPPED.has(run.status) ? `${name} @${safe(run.stoppedAt)}` : name;
}

function durationText(run: RunSummary, now: Date | undefined): string {
  return formatDuration(durationMs(run, now));
}

/** Cost as the run recorded it: a call with no price is never counted as free (specs/cost-source, AC-05). */
export function costText(cost: RunSummary['cost']): string {
  if (cost.calls === 0) {
    return '-';
  }
  const priced = `$${cost.usd.toFixed(2)}`;
  if (cost.unknown === 0) {
    return priced;
  }
  return cost.unknown >= cost.calls ? 'unknown' : `at least ${priced} (${cost.unknown} unpriced)`;
}

/** Home's long cost words: an unpriced call is counted (specs/cost-source, AC-05). */
const homeCostText = (cost: RunSummary['cost']): string =>
  cost.calls > 0 && cost.unknown > 0 ? costText(cost) : runCostText(cost);

interface Columns {
  readonly name: number;
  readonly duration: number;
  readonly started: number;
  readonly cost: number;
  readonly costText: (run: RunSummary) => string;
}

/** Marker, mark and state word: `> x completed`. */
const LEAD = 13;
const GAP = 2;

/** Each column's width, decided once for the window so a row is never cut twice. */
function columnsFor(runs: readonly RunSummary[], width: number): Columns {
  const wide = width >= 70;
  const costText = (run: RunSummary): string => (wide ? homeCostText(run.cost) : shortCostText(run.cost));
  let cost = runs.reduce((most, run) => Math.max(most, costText(run).length), 1);
  let duration = 7;
  let started = wide ? 16 : 0;
  const name = (): number =>
    width -
    LEAD -
    GAP -
    (duration > 0 ? duration + GAP : 0) -
    (started > 0 ? started + GAP : 0) -
    (cost > 0 ? cost + GAP : 0);
  if (name() < 16) started = 0;
  if (name() < 10) duration = 0;
  if (name() < 6) cost = 0;
  return { name: Math.max(1, name()), duration, started, cost, costText };
}

function runLine(run: RunSummary, columns: Columns, selected: boolean, options: HomeScreenOptions): string {
  const { ascii } = options;
  const { mark, plain } = MARKS[run.status];
  const marker = selected ? (ascii ? '>' : '▸') : ' ';
  const parts = [
    `${marker} ${ascii ? plain : mark} ${fit(run.status, 9, ascii)}`,
    fit(nameOf(run), columns.name, ascii),
    ...(columns.duration > 0 ? [durationText(run, options.now).padStart(columns.duration)] : []),
    ...(columns.started > 0 ? [fit(startedText(run.startedAt), columns.started, ascii)] : []),
    ...(columns.cost > 0 ? [columns.costText(run).padStart(columns.cost)] : []),
  ];
  return parts.join(' '.repeat(GAP));
}

const available = (options: HomeScreenOptions): readonly KeyDef[] =>
  shippedKeys({
    openRun: options.canOpen,
    runs: options.canControl === true,
    workflows: options.canManage === true,
  });

function helpRows(options: HomeScreenOptions, width: number): Row[] {
  return [
    row('Keys', 'accent'),
    ...available(options).map((key) => row(clip(`${fit(key.keys, 10)}${key.label}`, width, options.ascii))),
  ];
}

function detailRows(run: RunSummary | undefined, width: number, options: HomeScreenOptions): Row[] {
  if (run === undefined) {
    return [];
  }
  const { ascii } = options;
  const { mark, plain } = MARKS[run.status];
  const line = (text: string, tone: Tone = 'normal'): Row => row(clip(text, width, ascii), tone);
  const at = run.stoppedAt !== undefined && STOPPED.has(run.status) ? `  @${safe(run.stoppedAt)}` : '';
  const goal = run.goal === undefined ? '' : safe(run.goal).trim();
  const id = safe(run.runId);
  const reason = costReason(run.cost);
  const actions = [
    ...(options.canOpen ? ['Enter open the run'] : []),
    ...(options.canStop?.(run.runId) === true ? ['s stop it'] : []),
    ...(options.canControl === true && run.status !== 'running' && run.workflow !== undefined
      ? ['R run again (earlier inputs are not replayed)']
      : []),
  ];
  return [
    line(`${ascii ? plain : mark} ${run.status}${at}`, TONES[run.status]),
    ...(goal === ''
      ? []
      : wrapWords(goal, width)
          .slice(0, 2)
          .map((text) => line(text, 'dim'))),
    line(`run      ${id.length + 9 <= width ? id : shortId(id, ascii)}`),
    line(`workflow ${run.workflow === undefined ? '(unnamed)' : safe(run.workflow)}`),
    line(`started  ${startedText(run.startedAt)}`),
    line(`duration ${durationText(run, options.now)}`),
    line(`cost     ${homeCostText(run.cost)}`),
    ...(reason === undefined ? [] : wrapWords(`         ${reason}`, width).map((text) => line(text, 'dim'))),
    line(`calls    ${run.cost.calls}`, 'dim'),
    row(''),
    ...actions.flatMap((action) => wrapWords(action, width).map((text) => line(text, 'dim'))),
  ];
}

/** The four figures above the panes. They follow the workflow filter and no other, so filtering never empties them. */
function stripRow(state: HomeState, width: number, ascii: boolean, now: Date): Row {
  const s = summaryOf(ofWorkflow(state.runs, state.workflowFilter), now);
  const rate = s.successRate === undefined ? undefined : `${Math.round(s.successRate * 100)}%`;
  const cost =
    s.costUsd === undefined ? 'unknown' : `${s.costIsLowerBound ? 'at least ' : ''}${money(s.costUsd)}`;
  const bar = ascii ? ' | ' : ' │ ';
  const long = [
    `Active runs ${s.active}`,
    `Needs attention ${s.needsAttention}`,
    `7d success rate ${rate ?? 'no finished runs'}`,
    `7d total cost ${cost}`,
  ].join(bar);
  const medium = [
    `Active ${s.active}`,
    `Attention ${s.needsAttention}`,
    `7d success ${rate ?? 'none'}`,
    `7d cost ${cost}`,
  ].join(bar);
  const short = [`Run ${s.active}`, `Attn ${s.needsAttention}`, `7d ${rate ?? 'none'}`, cost].join(' ');
  const text = [long, medium, short].find((t) => t.length <= width) ?? short;
  return row(clip(text, width, ascii), s.needsAttention > 0 ? 'accent' : 'normal');
}

function keyLine(state: HomeState, options: HomeScreenOptions, width: number): Row {
  const { ascii } = options;
  if (state.notice !== undefined) {
    // the footer has the whole width; a list pane is too narrow for a sentence
    return row(clip(safe(state.notice), width, ascii), 'info');
  }
  if (state.confirmQuit) {
    return row(clip('d detach (the run goes on)   c stop the run   n stay', width, ascii), 'warn');
  }
  if (state.searching) {
    return row(clip('type to search   Enter keep   Esc clear   Backspace delete', width, ascii), 'dim');
  }
  const keys = new Map(available(options).map((key) => [key.id, key]));
  const order: readonly KeyDef['id'][] = [
    ...(isFiltered(state) ? (['clear'] as const) : []),
    'open',
    'new',
    'stop',
    'search',
    'state',
    'flow',
    'workflows',
    'again',
    'refresh',
  ];
  const items = order.flatMap((id) => {
    const key = keys.get(id);
    return key === undefined ? [] : [`${key.keys} ${key.short}`];
  });
  return row(keyBar(['j k move', ...items], '? help  q quit', width), 'dim');
}

function filterLine(state: HomeState): string {
  const parts = [
    ...(state.stateFilter === 'all' ? [] : [`state ${state.stateFilter}`]),
    ...(state.workflowFilter === undefined ? [] : [`workflow ${safe(state.workflowFilter)}`]),
    ...(state.search === '' && !state.searching
      ? []
      : [`search "${safe(state.search)}${state.searching ? '_' : ''}"`]),
  ];
  return parts.join(', ');
}

function listRows(state: HomeState, width: number, height: number, options: HomeScreenOptions): Row[] {
  const { ascii } = options;
  const line = (text: string, tone: Tone = 'normal'): Row => row(clip(text, width, ascii), tone);
  if (state.runs.length === 0) {
    if (state.error !== undefined) {
      return [
        line('could not list the runs', 'bad'),
        line(safe(state.error), 'dim'),
        line('r tries again', 'dim'),
      ];
    }
    return state.loading
      ? [line('looking for runs...', 'dim')]
      : [line('no runs yet', 'dim'), line('start one with: indaba run <workflow file>', 'dim')];
  }
  const filters = filterLine(state);
  const head = [
    ...(state.error === undefined ? [] : [line('could not refresh (r tries again)', 'bad')]),
    ...(filters === '' ? [] : [line(`Showing: ${filters}`, 'accent')]),
  ];
  const runs = visibleRuns(state);
  if (runs.length === 0) {
    return [...head, line('no run matches these filters', 'dim'), line('x clears them', 'dim')];
  }
  const room = Math.max(1, height - head.length);
  const start = windowStart(runs.length, state.selected, room);
  const shown = runs.slice(start, start + room);
  const columns = columnsFor(shown, width);
  return [
    ...head,
    ...shown.map((run, index) => {
      const selected = start + index === state.selected;
      return row(clip(runLine(run, columns, selected, options), width, ascii), TONES[run.status], selected);
    }),
  ];
}

/** Whether a run on the screen is running, so its duration has to tick. */
export function showsRunning(state: HomeState, height: number): boolean {
  const runs = visibleRuns(state);
  const start = windowStart(runs.length, state.selected, Math.max(1, height));
  return runs.slice(start, start + Math.max(1, height)).some((run) => run.status === 'running');
}

export function buildHomeScreen(state: HomeState, layout: Layout, options: HomeScreenOptions): Screen {
  const { ascii } = options;
  const empty: Row = row('');
  if (layout.mode === 'too-small') {
    return {
      header: row('Indaba', 'accent'),
      list: [],
      detail: tooSmallRows(layout),
      dock: [],
      footer: empty,
      outputLines: 0,
    };
  }
  const runs = visibleRuns(state);
  const count = isFiltered(state) ? `${runs.length} of ${state.runs.length}` : `${state.runs.length}`;
  const title = state.loading ? 'Indaba - runs (loading...)' : `Indaba - runs (${count})`;
  const header = row(clip(title, layout.columns, ascii), 'accent');
  const footer = keyLine(state, options, layout.columns - 1);
  const split = layout.mode === 'split';
  const selected = runs[state.selected];
  const list =
    state.help && !split
      ? helpRows(options, layout.listWidth)
      : listRows(state, layout.listWidth, layout.listRows, options);
  const detail = state.help
    ? split
      ? helpRows(options, layout.detailWidth)
      : []
    : detailRows(selected, layout.detailWidth, options);
  const screen: Screen = {
    header,
    list: list.slice(0, layout.listRows),
    detail: detail.slice(0, layout.detailRows),
    dock: [],
    footer,
    outputLines: 0,
    ...(layout.stripRows > 0 && options.now !== undefined
      ? { strip: stripRow(state, layout.columns, ascii, options.now) }
      : {}),
    ...(layout.titleRows > 0
      ? {
          titles: {
            list: focusTitle(`Runs (${count})`, true, layout.listWidth, ascii),
            detail: focusTitle(state.help && split ? 'Help' : 'Run', false, layout.detailWidth, ascii),
            dock: empty,
          },
        }
      : {}),
  };
  return ascii ? asciiScreen(screen) : screen;
}

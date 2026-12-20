import type { RunRecord } from './records.js';
import { sanitize } from './sanitize.js';
import type { RunStatus } from './trace-reader.js';
import type { OwnershipRequestView, RunnerView, RunState, StepView } from './view.js';
import { activeSteps } from './view.js';

export interface PlainOptions {
  /** Wrap states in ANSI colour. Colour is never the only carrier of a state: every one also has a glyph and a word. */
  readonly color?: boolean;
  /** ASCII glyphs only, for a terminal that cannot draw the others. */
  readonly ascii?: boolean;
  /** How many of the last output lines of each running or failed step to show. */
  readonly outputLines?: number;
  /** Show output for every step, not only those running or not completed. */
  readonly allOutput?: boolean;
  /** Also show the last lines of each step's reasoning, prefixed `[thought]`. Off unless asked. */
  readonly thoughts?: boolean;
}

interface Look {
  readonly glyph: string;
  readonly ascii: string;
  readonly word: string;
  /** SGR colour code. */
  readonly color: number;
}

const LOOK: Readonly<Record<string, Look>> = {
  PENDING: { glyph: '·', ascii: '.', word: 'pending', color: 90 },
  RUNNING: { glyph: '▶', ascii: '>', word: 'running', color: 36 },
  VALIDATING: { glyph: '◆', ascii: '?', word: 'validating', color: 33 },
  COMPLETED: { glyph: '✔', ascii: '+', word: 'completed', color: 32 },
  FAILED: { glyph: '✖', ascii: 'x', word: 'failed', color: 31 },
  ESCALATED: { glyph: '▲', ascii: '!', word: 'escalated', color: 35 },
  CANCELLED: { glyph: '■', ascii: '-', word: 'cancelled', color: 33 },
};

const RUN_LOOK: Readonly<Record<RunStatus, Look>> = {
  running: { glyph: '▶', ascii: '>', word: 'running', color: 36 },
  completed: { glyph: '✔', ascii: '+', word: 'completed', color: 32 },
  failed: { glyph: '✖', ascii: 'x', word: 'failed', color: 31 },
  escalated: { glyph: '▲', ascii: '!', word: 'escalated', color: 35 },
  cancelled: { glyph: '■', ascii: '-', word: 'cancelled', color: 33 },
  unknown: { glyph: '?', ascii: '?', word: 'ended without a final state', color: 33 },
};

const UNKNOWN_STEP: Look = { glyph: '?', ascii: '?', word: 'unknown', color: 90 };

/** 12s, 2m03s, 1h02m; a dash when there is nothing to measure. */
export function formatDuration(ms: number | undefined): string {
  if (ms === undefined || !Number.isFinite(ms) || ms < 0) {
    return '-';
  }
  const seconds = Math.floor(ms / 1000);
  if (seconds < 60) {
    return `${seconds}s`;
  }
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) {
    return `${minutes}m${String(seconds % 60).padStart(2, '0')}s`;
  }
  return `${Math.floor(minutes / 60)}h${String(minutes % 60).padStart(2, '0')}m`;
}

/**
 * A cost is never shown as zero when it is not known: a run that made no model call says so, only unknown costs
 * are `unknown`, and a total that includes an unknown is marked partial.
 */
export function formatCost(cost: RunState['cost']): string {
  const money = `$${cost.usd.toFixed(4)}`;
  if (cost.unknown === 0) {
    return cost.calls === 0 ? 'no model calls' : money;
  }
  return cost.usd === 0 ? 'unknown' : `${money} + ${cost.unknown} unknown`;
}

function elapsed(state: RunState): number | undefined {
  const from = state.startedAt === undefined ? undefined : Date.parse(state.startedAt);
  const toText = state.endedAt ?? state.lastAt;
  const to = toText === undefined ? undefined : Date.parse(toText);
  return from === undefined || to === undefined || Number.isNaN(from) || Number.isNaN(to)
    ? undefined
    : to - from;
}

/** Text from an agent or a command, safe to put on a terminal and on one line. */
function oneLine(value: string): string {
  return sanitize(value).replaceAll('\n', ' ').trim();
}

const ATTEMPT_REASON_CHARS = 120;

/** One line for each attempt before the current one: how it ended, how long it ran and the first line of why. */
export function attemptLines(step: StepView): string[] {
  return step.history.slice(0, -1).map((a) => {
    const ran = a.endedAt === undefined ? undefined : Date.parse(a.endedAt) - Date.parse(a.startedAt);
    const first = oneLine(sanitize(a.reason ?? '').split('\n')[0] ?? '');
    const cut =
      first.length > ATTEMPT_REASON_CHARS ? `${first.slice(0, ATTEMPT_REASON_CHARS - 3)}...` : first;
    return `attempt ${a.attempt}: ${oneLine(a.outcome).toLowerCase()} after ${formatDuration(ran)}${cut === '' ? '' : `: ${cut}`}`;
  });
}

function mark(look: Look, options: PlainOptions): { glyph: string; word: string } {
  const glyph = options.ascii === true ? look.ascii : look.glyph;
  if (options.color !== true) {
    return { glyph, word: look.word };
  }
  const paint = (text: string): string => `\u001b[${look.color}m${text}\u001b[0m`;
  return { glyph: paint(glyph), word: paint(look.word) };
}

/** The glyph and word for a step state, and the colour code it would be drawn in. */
export function stepMark(status: string, ascii = false): { glyph: string; word: string; color: number } {
  const look = LOOK[status] ?? UNKNOWN_STEP;
  return { glyph: ascii ? look.ascii : look.glyph, word: look.word, color: look.color };
}

/** The same for the state of the whole run. */
export function runMark(status: RunStatus, ascii = false): { glyph: string; word: string; color: number } {
  const look = RUN_LOOK[status];
  return { glyph: ascii ? look.ascii : look.glyph, word: look.word, color: look.color };
}

/** Tokens as `1200 in / 340 out`, or `tokens unknown` when the runner reported none. */
function tokensText(runner: RunnerView): string {
  if (runner.inputTokens === undefined && runner.outputTokens === undefined) {
    return 'tokens unknown';
  }
  return `${runner.inputTokens ?? '?'} in / ${runner.outputTokens ?? '?'} out`;
}

function stateText(runner: RunnerView): string {
  const took =
    runner.endedAt === undefined
      ? ''
      : ` ${formatDuration(Date.parse(runner.endedAt) - Date.parse(runner.startedAt))}`;
  const state = runner.status === 'running' ? 'running' : runner.status === 'ok' ? 'ok' : 'error';
  return `${state}${took}`;
}

/**
 * One runner of a step, as a short phrase: `acp ok 26s, 1200 in / 340 out, $0.0123`. An agent that has finished
 * says so when its tokens or cost are not known; a shell command has neither and does not mention them.
 */
export function runnerText(runner: RunnerView): string {
  const usage =
    runner.endedAt === undefined || runner.operation === 'execute_tool'
      ? []
      : [tokensText(runner), runner.costUsd === undefined ? 'cost unknown' : `$${runner.costUsd.toFixed(4)}`];
  return [`${oneLine(runner.name)} ${stateText(runner)}`, ...usage].join(', ');
}

/**
 * The runners of a step as lines. The agents it tried are a fallback chain, joined by arrows; the shell commands it
 * ran are not, so they are listed on their own line and never look like a chain.
 */
export function runnerLines(step: StepView): string[] {
  const agents = step.runners.filter((r) => r.operation !== 'execute_tool');
  const commands = step.runners.filter((r) => r.operation === 'execute_tool');
  const lines: string[] = [];
  if (agents.length > 0) {
    lines.push(`runners: ${agents.map(runnerText).join(' -> ')}`);
  }
  if (commands.length > 0) {
    lines.push(`commands (${commands.length}): ${commands.map(stateText).join(', ')}`);
  }
  return lines;
}

/** Tool calls and permission decisions of a step on one line, or nothing when there were none. */
export function toolsText(step: StepView): string | undefined {
  const calls = Object.entries(step.toolCalls)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([kind, n]) => `${oneLine(kind)} ${n}`);
  const { allowed, rejected } = step.permissions;
  const parts: string[] = [];
  if (calls.length > 0) {
    parts.push(`tools: ${calls.join(', ')}`);
  }
  if (allowed + rejected > 0) {
    parts.push(`permissions: ${allowed} allowed, ${rejected} rejected`);
  }
  return parts.length === 0 ? undefined : parts.join(' | ');
}

function stepLines(
  step: StepView,
  options: PlainOptions,
  idWidth: number,
  requests: readonly OwnershipRequestView[] = [],
  expandedFrom?: string,
): string[] {
  const { glyph, word } = mark(LOOK[step.status] ?? UNKNOWN_STEP, options);
  const attempts = step.attempts > 1 ? `  attempt ${step.attempts}` : '';
  // A step put back to wait for another says which one (specs/parallel-steps, AC-30).
  const waiting = step.waitingFor === undefined ? '' : `  waiting for ${oneLine(step.waitingFor)}`;
  // A step an expansion added names the step it came from (specs/step-fanout, AC-07).
  const from = expandedFrom === undefined ? '' : `  from ${oneLine(expandedFrom)}`;
  const lines = [`  ${glyph} ${oneLine(step.id).padEnd(idWidth)}  ${word}${attempts}${waiting}${from}`];
  const pad = '      ';

  for (const line of attemptLines(step)) {
    lines.push(`${pad}${line}`);
  }
  for (const line of runnerLines(step)) {
    lines.push(`${pad}${line}`);
  }
  for (const skipped of step.skipped) {
    const why = oneLine(skipped.reason);
    lines.push(`${pad}skipped: ${oneLine(skipped.runner)}${why === '' ? '' : ` (${why})`}`);
  }
  const tools = toolsText(step);
  if (tools !== undefined) {
    lines.push(`${pad}${tools}`);
  }
  if (step.consensus !== undefined) {
    lines.push(`${pad}consensus: ${oneLine(step.consensus.outcome)} after ${step.consensus.rounds} round(s)`);
  }
  for (const req of requests) {
    lines.push(
      `${pad}change request ${oneLine(req.id)} -> owner ${oneLine(req.owner)}: ${oneLine(req.status)}`,
    );
  }
  if (step.reason !== undefined && step.reason !== '') {
    for (const line of sanitize(step.reason).split('\n').slice(0, 3)) {
      lines.push(`${pad}reason: ${line}`);
    }
  }

  const wanted = options.outputLines ?? 4;
  if (options.thoughts === true && wanted > 0) {
    const reasoning = [...step.thoughts, ...(step.partialThought === '' ? [] : [step.partialThought])].slice(
      -wanted,
    );
    for (const line of reasoning) {
      lines.push(`${pad}[thought] ${sanitize(line)}`);
    }
  }
  const showOutput = options.allOutput === true || (step.status !== 'COMPLETED' && step.status !== 'PENDING');
  if (showOutput && wanted > 0) {
    const tail = [...step.output, ...(step.partialLine === '' ? [] : [step.partialLine])].slice(-wanted);
    for (const line of tail) {
      lines.push(`${pad}| ${sanitize(line)}`);
    }
    if (step.outputTruncated) {
      lines.push(`${pad}| (output stored for this run ran out; the rest is not shown)`);
    }
  }
  return lines;
}

/** The one-line summary of a run: its name, state, size, elapsed time and cost. */
export function formatHeader(state: RunState, options: PlainOptions = {}): string {
  const { glyph, word } = mark(RUN_LOOK[state.status], options);
  const name = state.workflow === undefined ? 'run' : oneLine(state.workflow);
  // Said only when steps run at the same time, so a run that takes one step at a time reads as it always did (AC-30).
  const running = activeSteps(state).length;
  return [
    `indaba ${name}`,
    `${glyph} ${word}`,
    `${state.steps.length} step${state.steps.length === 1 ? '' : 's'}`,
    ...(running > 1 ? [`${running} running`] : []),
    `elapsed ${formatDuration(elapsed(state))}`,
    `cost ${formatCost(state.cost)}`,
  ].join(' | ');
}

/** The whole run as plain lines, for a terminal that is not a screen, for a pipe and for a screen reader. */
export function formatPlain(state: RunState, options: PlainOptions = {}): string {
  const header = formatHeader(state, options);
  const requests = state.ownershipRequests ?? [];

  const idWidth = state.steps.reduce((width, step) => Math.max(width, oneLine(step.id).length), 0);
  const lines = [
    header,
    ...state.steps.flatMap((step) =>
      stepLines(
        step,
        options,
        idWidth,
        requests.filter((req) => req.stepId === step.id),
        state.structure?.find((planned) => planned.id === step.id)?.expandedFrom,
      ),
    ),
  ];
  if (requests.length > 0) {
    const byOwner = new Map<string, OwnershipRequestView[]>();
    for (const req of requests) {
      const list = byOwner.get(req.owner) ?? [];
      list.push(req);
      byOwner.set(req.owner, list);
    }
    for (const [owner, items] of byOwner) {
      const summary = items
        .map((r) => `${oneLine(r.id)} (${oneLine(r.stepId)}: ${oneLine(r.status)})`)
        .join(', ');
      lines.push(`  owner ${oneLine(owner)}: ${summary}`);
    }
  }
  for (const text of state.notes) {
    lines.push(`  note: ${oneLine(text)}`);
  }
  return `${lines.join('\n')}\n`;
}

/**
 * The exit status of `watch --plain`: it mirrors the run. 0 completed, 1 failed, 2 escalated, 130 cancelled, and
 * 3 when the files ended without a final state (the run is still going, or it died).
 */
export function watchExitCode(status: RunStatus): number {
  switch (status) {
    case 'completed':
      return 0;
    case 'failed':
      return 1;
    case 'escalated':
      return 2;
    case 'cancelled':
      return 130;
    default:
      return 3;
  }
}

export interface EventLineOptions {
  /** Also print every line of output a step streams. */
  readonly output?: boolean;
  /** Also print the model's reasoning, each line prefixed `[thought]`. Off unless asked. */
  readonly thoughts?: boolean;
}

function clock(at: string): string {
  return at.match(/^\d{4}-\d{2}-\d{2}T(\d{2}:\d{2}:\d{2})/)?.[1] ?? '--:--:--';
}

/**
 * The lines a follower prints for one record, given the state after it. Nothing for a record that is not worth a
 * line (a span that is not a step or a runner). Text from an agent is sanitised and kept on one line.
 */
export function formatEvent(after: RunState, record: RunRecord, options: EventLineOptions = {}): string[] {
  const time = clock(record.type === 'unknown' ? '' : record.at);
  const stepOf = (spanId: string): string | undefined => after.owners[spanId]?.stepId;
  const find = (spanId: string): { step: string; runner: RunnerView } | undefined => {
    const id = stepOf(spanId);
    const runner = after.steps.find((s) => s.id === id)?.runners.find((r) => r.spanId === spanId);
    return id === undefined || runner === undefined ? undefined : { step: id, runner };
  };

  switch (record.type) {
    case 'step_status': {
      const first = record.reason?.split('\n')[0];
      const why = first === undefined || first === '' ? '' : ` (${oneLine(first)})`;
      return [`${time} ${oneLine(record.stepId)}: ${record.from} -> ${record.to}${why}`];
    }
    case 'span_started': {
      const found = find(record.spanId);
      if (found === undefined) {
        return [];
      }
      const what =
        found.runner.operation === 'execute_tool' ? 'command' : `runner ${oneLine(found.runner.name)}`;
      return [`${time} ${oneLine(found.step)}: ${what} started`];
    }
    case 'span_ended': {
      const found = find(record.spanId);
      if (found !== undefined) {
        const what =
          found.runner.operation === 'execute_tool' ? 'command' : `runner ${oneLine(found.runner.name)}`;
        return [`${time} ${oneLine(found.step)}: ${what} ${found.runner.status}${runnerCost(found.runner)}`];
      }
      if (after.owners[record.spanId]?.kind === 'root') {
        return [`${time} run ${RUN_LOOK[after.status].word}`];
      }
      return [];
    }
    case 'output': {
      const step = stepOf(record.spanId);
      if (options.output !== true || step === undefined) {
        return [];
      }
      return record.text
        .split('\n')
        .filter((line, i, all) => line !== '' || i < all.length - 1)
        .map((line) =>
          line === '' ? `${time} ${oneLine(step)} |` : `${time} ${oneLine(step)} | ${sanitize(line)}`,
        );
    }
    case 'thought': {
      const step = stepOf(record.spanId);
      if (options.thoughts !== true || step === undefined) {
        return [];
      }
      return record.text
        .split('\n')
        .filter((line, i, all) => line !== '' || i < all.length - 1)
        .map((line) => `${time} ${oneLine(step)} [thought] ${sanitize(line)}`);
    }
    case 'truncated':
      return [`${time} output for this run ran out; the rest is not stored`];
    case 'unknown':
      return [`note: ${oneLine(record.text)}`];
  }
}

function runnerCost(runner: RunnerView): string {
  return runner.costUsd === undefined ? '' : ` $${runner.costUsd.toFixed(4)}`;
}

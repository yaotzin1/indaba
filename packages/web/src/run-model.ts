import type { AttemptView, RunnerView, StepFailureRoute, StepView } from '@indaba/core';
import { formatOutputBlockHeader, outputBlockHeaders } from '@indaba/core';
import type { CostRow } from './cost.js';
import { between } from './format.js';
import { messages } from './messages.js';
import { type StateLook, stepLook } from './status.js';

/** The most lines the output box holds; the rest is counted and said, and Copy still copies what the server sent. */
export const MAX_OUTPUT_LINES = 5000;

/** The longest a command is written in a row of the table; the whole text stays in the row's `title`. */
export const COMMAND_CHARS = 80;

const ENDED_BADLY = new Set(['FAILED', 'ESCALATED']);

/** One tab of a step with several attempts. */
export interface AttemptTab {
  /** The attempt's number, 1 for the first. */
  readonly attempt: number;
  /** The attempt is the newest one the run recorded. */
  readonly latest: boolean;
  /** How the attempt ended, as a symbol and a word (the dot of the tab says it by colour as well). */
  readonly look: StateLook;
  readonly outcome: string;
  readonly startedAt: string;
  readonly endedAt: string | undefined;
  readonly reason: string | undefined;
  /** The model's reasoning in this attempt, when the runner streamed any. */
  readonly thought: string | undefined;
}

export interface Attempts {
  readonly tabs: readonly AttemptTab[];
  /** The attempt to open: the newest, or the one that failed or escalated when the newest did not end badly. */
  readonly shown: number | undefined;
}

/**
 * The attempts of a step as tabs, oldest first, and the one to show first (AC-11). It is the newest, except when the
 * newest has ended well and several attempts ended badly: then it is the last of those, because that is where the
 * trouble was. A newest attempt still running is always the one shown, because it is the live one.
 */
export function attemptsOf(step: StepView): Attempts {
  const last = step.history.length - 1;
  const tabs = step.history.map(
    (attempt: AttemptView, index): AttemptTab => ({
      attempt: attempt.attempt,
      latest: index === last,
      look: stepLook(attempt.outcome),
      outcome: attempt.outcome,
      startedAt: attempt.startedAt,
      endedAt: attempt.endedAt,
      reason: attempt.reason,
      thought: attempt.thought,
    }),
  );
  const newest = tabs[last];
  if (newest === undefined) {
    return { tabs, shown: undefined };
  }
  const bad = tabs.filter((tab) => ENDED_BADLY.has(tab.outcome));
  if (!ENDED_BADLY.has(newest.outcome) && newest.outcome !== 'RUNNING' && bad.length > 1) {
    return { tabs, shown: bad[bad.length - 1]?.attempt ?? newest.attempt };
  }
  return { tabs, shown: newest.attempt };
}

function startedWithin(runner: RunnerView, tab: AttemptTab | undefined): boolean {
  if (tab === undefined) {
    return true;
  }
  const at = Date.parse(runner.startedAt);
  const from = Date.parse(tab.startedAt);
  const to = tab.endedAt === undefined ? Number.POSITIVE_INFINITY : Date.parse(tab.endedAt);
  return Number.isFinite(at) && Number.isFinite(from) && at >= from && at <= to;
}

/** The calls that began during an attempt. Without a tab (a step with no recorded attempts) every call of the step. */
export function runnersOfAttempt(step: StepView, tab: AttemptTab | undefined): readonly RunnerView[] {
  return step.runners.filter((runner) => startedWithin(runner, tab));
}

/** One row of the table "What happened". */
export interface CommandRow {
  readonly spanId: string;
  readonly number: number;
  /** The first line of the command, cut at {@link COMMAND_CHARS} characters. */
  readonly text: string;
  /** The whole command, for the tooltip. */
  readonly full: string;
  readonly runner: string;
  readonly operation: string;
  readonly exitCode: number | undefined;
  /** An exit code of 0 is success, anything else is a failure; undefined while it has none. */
  readonly outcome: 'ok' | 'failed' | 'unknown';
  readonly ms: number | undefined;
}

/** A command cut to its first line and at most `limit` characters, with an ellipsis when something was left out. */
export function cutCommand(command: string, limit: number = COMMAND_CHARS): string {
  const first = command.split('\n', 1)[0] ?? '';
  if (first.length > limit) {
    return `${first.slice(0, limit - 1)}…`;
  }
  return first === command ? first : `${first} …`;
}

/**
 * The commands of an attempt, in the order they started (AC-10). The text is the call's recorded label (a shell command's
 * command line), or the runner's name when the trace recorded none.
 */
export function commandRows(step: StepView, tab: AttemptTab | undefined): readonly CommandRow[] {
  return runnersOfAttempt(step, tab).map((runner, index): CommandRow => {
    // The command line the span recorded; the runner's name stands in for a trace that did not record one.
    const full = runner.label ?? runner.name;
    return {
      spanId: runner.spanId,
      number: index + 1,
      text: cutCommand(full),
      full,
      runner: runner.name,
      operation: runner.operation,
      exitCode: runner.exitCode,
      outcome: runner.exitCode === undefined ? 'unknown' : runner.exitCode === 0 ? 'ok' : 'failed',
      ms: between(runner.startedAt, runner.endedAt),
    };
  });
}

/** The text of an attempt's output, one entry per line, and where each call's output begins. */
export interface AttemptOutput {
  readonly lines: readonly string[];
  /** The index of the first line of each call's output, by the call's span id. */
  readonly anchors: Readonly<Record<string, number>>;
  /** The step's output was recorded per call; false when it is the whole step's text. */
  readonly perCall: boolean;
  /** Blocks of the step that were dropped to keep the output bounded. */
  readonly dropped: number;
}

/**
 * The output of one attempt: the blocks of the calls that began in it, each under a heading when the step is a debate of
 * several calls. A view that kept no blocks (an older one) gives the whole text of the step.
 */
export function attemptOutput(step: StepView, tab: AttemptTab | undefined): AttemptOutput {
  const blocks = step.blocks;
  if (blocks === undefined) {
    const lines = [...step.output, ...(step.partialLine === '' ? [] : [step.partialLine])];
    return { lines, anchors: {}, perCall: false, dropped: 0 };
  }
  const inside = new Set(runnersOfAttempt(step, tab).map((runner) => runner.spanId));
  // A heading is for a debate of several calls inside this attempt, not for the calls of earlier tries.
  const own = blocks.filter((block) => inside.has(block.spanId));
  const headers = outputBlockHeaders({ ...step, blocks: own });
  const lines: string[] = [];
  const anchors: Record<string, number> = {};
  own.forEach((block, index) => {
    const body = [...block.lines, ...(block.partialLine === '' ? [] : [block.partialLine])];
    const header = headers[index];
    anchors[block.spanId] = lines.length;
    if (header !== undefined && body.some((line) => line.trim() !== '')) {
      lines.push(`── ${formatOutputBlockHeader(header, false)} ──`);
    }
    lines.push(...body);
  });
  return { lines, anchors, perCall: true, dropped: step.blocksDropped ?? 0 };
}

/** What the box shows of an output: the first `max` lines, and how many were left out. */
export function visibleOutput(
  lines: readonly string[],
  max: number = MAX_OUTPUT_LINES,
): { readonly lines: readonly string[]; readonly hidden: number } {
  return lines.length <= max
    ? { lines, hidden: 0 }
    : { lines: lines.slice(0, max), hidden: lines.length - max };
}

/** How a line of output is styled. The marker characters stay in the text, so the style is never the only cue. */
export type LineKind = 'added' | 'removed' | 'expected' | 'received' | 'error' | 'plain';

export function lineKind(line: string): LineKind {
  if (/^\+(?!\+\+)/u.test(line)) {
    return 'added';
  }
  if (/^-(?!--)/u.test(line)) {
    return 'removed';
  }
  if (/^\s*Expected\b/u.test(line)) {
    return 'expected';
  }
  if (/^\s*Received\b/u.test(line)) {
    return 'received';
  }
  if (/^\s*(?:[A-Za-z]*Error\b|FAIL\b|npm ERR!|ERR_|error(?:\[\w+\])?:|✗|×)/u.test(line)) {
    return 'error';
  }
  return 'plain';
}

/** A place a search found: the line, and the span of the match in it. */
export interface Match {
  readonly line: number;
  readonly from: number;
  readonly to: number;
}

/** Every case-insensitive occurrence of `query` in the lines; none for an empty query. */
export function findMatches(lines: readonly string[], query: string): readonly Match[] {
  if (query === '') {
    return [];
  }
  const needle = query.toLowerCase();
  const found: Match[] = [];
  lines.forEach((line, index) => {
    const hay = line.toLowerCase();
    let at = hay.indexOf(needle);
    while (at >= 0) {
      found.push({ line: index, from: at, to: at + needle.length });
      at = hay.indexOf(needle, at + needle.length);
    }
  });
  return found;
}

/** The failure policy of a step in one sentence, from the route the run recorded (AC-14). */
export function failurePolicySentence(route: StepFailureRoute | undefined, structureKnown: boolean): string {
  if (!structureKnown) {
    return messages.step.policyUnknown;
  }
  if (route === undefined || route.action === 'fail') {
    return messages.step.policyNone;
  }
  if (route.action === 'escalate') {
    return messages.step.policyEscalate;
  }
  if (route.action === 'retry_step') {
    return messages.step.policyRetry(route.maxRetries);
  }
  return messages.step.policyOther(route.action);
}

/** One step's part of the cost: a share of the known total, or none when its cost is not known. */
export interface CostShare {
  readonly id: string;
  /** 0 to 1 of the known costs; undefined when the step's cost is unknown, so no bar is drawn. */
  readonly share: number | undefined;
}

const costKnown = (row: CostRow): boolean => row.cost.calls > 0 && row.cost.unknown < row.cost.calls;

/**
 * Each step's share of the cost that is known (AC-17). A step none of whose calls had a price, or whose only call is still
 * running, has no share: unknown is never drawn as zero.
 */
export function costShares(rows: readonly CostRow[]): readonly CostShare[] {
  const total = rows.filter(costKnown).reduce((sum, row) => sum + row.cost.usd, 0);
  return rows.map(
    (row): CostShare => ({
      id: row.id,
      share: costKnown(row) ? (total > 0 ? row.cost.usd / total : 0) : undefined,
    }),
  );
}

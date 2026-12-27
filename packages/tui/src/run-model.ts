import type { AttemptView, RunnerView, RunState, StepView } from '@indaba/engine';
import type { Spend } from './text.js';

/**
 * The rules of the run page without a page, the same as the web view's `run-model` and `cost` (specs/run-details-redesign):
 * which step and attempt to show, the commands of an attempt, output search, the failure policy and the cost. Pure.
 */

const ENDED_BADLY = new Set(['FAILED', 'ESCALATED']);

/** The step to show when the person has chosen none: the running one, else the last that ended badly, else the first. */
export function defaultStep(steps: readonly StepView[]): number {
  const running = steps.findIndex((step) => step.status === 'RUNNING');
  if (running >= 0) {
    return running;
  }
  for (let i = steps.length - 1; i >= 0; i -= 1) {
    if (ENDED_BADLY.has(steps[i]?.status ?? '')) {
      return i;
    }
  }
  return 0;
}

/**
 * The attempt to open: the newest, or the last that failed or escalated when several ended badly and the newest ended
 * well. A newest attempt still running is always the one shown.
 */
export function shownAttempt(step: StepView): number | undefined {
  const newest = step.history[step.history.length - 1];
  if (newest === undefined) {
    return undefined;
  }
  const bad = step.history.filter((attempt) => ENDED_BADLY.has(attempt.outcome));
  if (!ENDED_BADLY.has(newest.outcome) && newest.outcome !== 'RUNNING' && bad.length > 1) {
    return bad[bad.length - 1]?.attempt ?? newest.attempt;
  }
  return newest.attempt;
}

/** The attempt the person asked for when the step has it, else the default. */
export function attemptOf(step: StepView, wanted: number | undefined): AttemptView | undefined {
  const number = step.history.some((a) => a.attempt === wanted) ? wanted : shownAttempt(step);
  return step.history.find((a) => a.attempt === number);
}

/** The calls that began during an attempt; every call for a step with no recorded attempts. */
export function runnersOfAttempt(step: StepView, attempt: AttemptView | undefined): readonly RunnerView[] {
  if (attempt === undefined) {
    return step.runners;
  }
  const from = Date.parse(attempt.startedAt);
  const to = attempt.endedAt === undefined ? Number.POSITIVE_INFINITY : Date.parse(attempt.endedAt);
  return step.runners.filter((runner) => {
    const at = Date.parse(runner.startedAt);
    return Number.isFinite(at) && at >= from && at <= to;
  });
}

/** The step as it was in one attempt: its calls and their output. A step tried once is returned as it is. */
export function stepOfAttempt(step: StepView, attempt: AttemptView | undefined): StepView {
  if (attempt === undefined || step.history.length < 2) {
    return step;
  }
  const runners = runnersOfAttempt(step, attempt);
  const calls = new Set(step.runners.map((runner) => runner.spanId));
  if (step.blocks === undefined || !step.blocks.some((block) => calls.has(block.spanId))) {
    // nothing says which call printed what, so the output belongs to the newest attempt and no earlier one is given it
    const newest = step.history[step.history.length - 1]?.attempt === attempt.attempt;
    return newest ? { ...step, runners } : { ...step, runners, output: [], partialLine: '', blocks: [] };
  }
  const inside = new Set(runners.map((runner) => runner.spanId));
  const blocks = step.blocks.filter((block) => inside.has(block.spanId));
  return {
    ...step,
    runners,
    blocks,
    output: blocks.flatMap((block) => [
      ...block.lines,
      ...(block.partialLine === '' ? [] : [block.partialLine]),
    ]),
    partialLine: '',
  };
}

export const COMMAND_CHARS = 80;

/** A command cut to its first line and at most {@link COMMAND_CHARS} characters, saying that something was left out. */
export function cutCommand(command: string, ascii = false, limit: number = COMMAND_CHARS): string {
  const first = command.split('\n', 1)[0] ?? '';
  const mark = ascii ? '...' : '…';
  if (first.length > limit) {
    return `${first.slice(0, limit - mark.length)}${mark}`;
  }
  return first === command ? first : `${first} ${mark}`;
}

export type LineKind = 'added' | 'removed' | 'expected' | 'error' | 'plain';

/** How a line of output is styled. The marker characters stay, so the style is never the only cue. */
export function lineKind(line: string): LineKind {
  if (/^\+(?!\+\+)/u.test(line)) return 'added';
  if (/^-(?!--)/u.test(line)) return 'removed';
  if (/^\s*(?:Expected|Received)\b/u.test(line)) return 'expected';
  if (/^\s*(?:[A-Za-z]*Error\b|FAIL\b|npm ERR!|ERR_|error(?:\[\w+\])?:|✗|×)/u.test(line)) return 'error';
  return 'plain';
}

/** The failure policy of a step in one sentence; undefined when the run did not record its structure. */
export function failurePolicy(run: RunState, stepId: string): string | undefined {
  if (run.structure === undefined) {
    return undefined;
  }
  const route = run.structure.find((step) => step.id === stepId)?.onFailure;
  if (route === undefined || route.action === 'fail') {
    return 'Failure policy: none, a failure ends the run.';
  }
  if (route.action === 'escalate') {
    return 'Failure policy: escalate to a person.';
  }
  if (route.action === 'retry_step') {
    const times = `${route.maxRetries} time${route.maxRetries === 1 ? '' : 's'}`;
    return `Failure policy: retry up to ${times}, then escalate.`;
  }
  return `Failure policy: ${route.action}.`;
}

export interface StepSpend {
  readonly id: string;
  readonly cost: Spend;
  readonly inputTokens: number | undefined;
  readonly outputTokens: number | undefined;
  /** Calls started and not ended. */
  readonly running: number;
  /** 0 to 1 of the known total; undefined when the step's cost is unknown, so no bar is drawn. */
  readonly share: number | undefined;
}

const known = (cost: Spend): boolean => cost.calls > 0 && cost.unknown < cost.calls;

/** The steps that called a model, each with what it spent; a shell command is not a model call. */
export function stepSpends(steps: readonly StepView[]): readonly StepSpend[] {
  const rows = steps.flatMap((step) => {
    const agents = step.runners.filter((r) => r.operation !== 'execute_tool');
    if (agents.length === 0) {
      return [];
    }
    let usd = 0;
    let unknown = 0;
    let calls = 0;
    let inputTokens: number | undefined;
    let outputTokens: number | undefined;
    for (const runner of agents) {
      if (runner.endedAt === undefined) {
        continue;
      }
      calls += 1;
      unknown += runner.costUsd === undefined ? 1 : 0;
      usd += runner.costUsd ?? 0;
      if (runner.inputTokens !== undefined) inputTokens = (inputTokens ?? 0) + runner.inputTokens;
      if (runner.outputTokens !== undefined) outputTokens = (outputTokens ?? 0) + runner.outputTokens;
    }
    const running = agents.filter((r) => r.endedAt === undefined).length;
    return [{ id: step.id, cost: { usd, unknown, calls }, inputTokens, outputTokens, running }];
  });
  const total = rows.filter((r) => known(r.cost)).reduce((sum, r) => sum + r.cost.usd, 0);
  return rows.map((r) => ({
    ...r,
    share: known(r.cost) ? (total > 0 ? r.cost.usd / total : 0) : undefined,
  }));
}

/** Token counts: `812`, `8.1k`, `1.2M`; `?` when not reported. */
export function tokens(n: number | undefined): string {
  if (n === undefined) return '?';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  return n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n);
}

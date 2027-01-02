import type { RunState as CoreRunState, RunSummary as CoreRunSummary } from '@indaba/core';
import { describe, expect, it } from 'vitest';
import {
  emptyRun,
  MAX_ATTEMPTS_KEPT,
  MAX_LINE_CHARS,
  MAX_NOTES,
  MAX_OUTPUT_BLOCKS,
  MAX_OUTPUT_LINES,
  type RunRecord,
  type RunState,
  type RunSummary,
  reduceAll,
  reduceRun,
} from '../src/index.js';

const T = (n: number): string => new Date(Date.UTC(2026, 9, 5, 12, 0, n)).toISOString();
const TRACE = 'a'.repeat(32);
const ROOT = 'r'.repeat(16);

type Attributes = Record<string, string | number | boolean>;

const root = (
  at = T(0),
  attributes: Attributes = { 'indaba.task.id': 'task-1', 'indaba.workflow.name': 'demo' },
): RunRecord => ({
  type: 'span_started',
  at,
  traceId: TRACE,
  spanId: ROOT,
  parentSpanId: undefined,
  name: 'indaba.task demo',
  attributes,
});

const rootEnd = (status: string | undefined, at = T(60)): RunRecord => ({
  type: 'span_ended',
  at,
  traceId: TRACE,
  spanId: ROOT,
  status: 'ok',
  statusMessage: undefined,
  attributes: status === undefined ? {} : { 'indaba.workflow.status': status },
  events: [],
});

const stepStart = (id: string, at = T(1)): RecordOf<'span_started'> => ({
  type: 'span_started',
  at,
  traceId: TRACE,
  spanId: `s-${id}`,
  parentSpanId: ROOT,
  name: `step ${id}`,
  attributes: {},
});

type RecordOf<T extends RunRecord['type']> = Extract<RunRecord, { type: T }>;

const stepEnd = (
  id: string,
  attributes: Attributes = {},
  events: RecordOf<'span_ended'>['events'] = [],
  at = T(30),
): RunRecord => ({
  type: 'span_ended',
  at,
  traceId: TRACE,
  spanId: `s-${id}`,
  status: 'ok',
  statusMessage: undefined,
  attributes,
  events,
});

const runnerStart = (
  step: string,
  name: string,
  op = 'invoke_agent',
  attributes: Attributes = { 'indaba.runner': name },
  at = T(2),
): RecordOf<'span_started'> => ({
  type: 'span_started',
  at,
  traceId: TRACE,
  spanId: `p-${step}-${name}`,
  parentSpanId: `s-${step}`,
  name: `${op} ${name}`,
  attributes,
});

const runnerEnd = (
  step: string,
  name: string,
  attributes: Attributes = {},
  events: RecordOf<'span_ended'>['events'] = [],
  status = 'ok',
  at = T(20),
): RecordOf<'span_ended'> => ({
  type: 'span_ended',
  at,
  traceId: TRACE,
  spanId: `p-${step}-${name}`,
  status,
  statusMessage: undefined,
  attributes,
  events,
});

const change = (step: string, from: string, to: string, reason?: string, at = T(3)): RunRecord => ({
  type: 'step_status',
  at,
  traceId: TRACE,
  taskId: 'task-1',
  stepId: step,
  from,
  to,
  reason,
});

const out = (step: string, name: string, seq: number, text: string, at = T(5)): RunRecord => ({
  type: 'output',
  at,
  traceId: TRACE,
  spanId: `p-${step}-${name}`,
  seq,
  text,
  cut: false,
});

const stepOf = (state: RunState, id: string) => {
  const step = state.steps.find((s) => s.id === id);
  if (step === undefined) {
    throw new Error(`no step ${id}`);
  }
  return step;
};

describe('reduceRun: the run', () => {
  it('starts empty and running', () => {
    expect(emptyRun()).toMatchObject({
      status: 'running',
      steps: [],
      cost: { usd: 0, unknown: 0, calls: 0 },
      notes: [],
    });
    expect(emptyRun().traceId).toBeUndefined();
  });

  it('learns the workflow, task and start from the root span', () => {
    const state = reduceAll([root()]);
    expect(state).toMatchObject({
      traceId: TRACE,
      taskId: 'task-1',
      workflow: 'demo',
      startedAt: T(0),
      status: 'running',
      lastAt: T(0),
    });
  });

  it('falls back to the span name for the workflow, and tolerates a missing task id', () => {
    const state = reduceAll([root(T(0), {})]);
    expect(state.workflow).toBe('demo');
    expect(state.taskId).toBeUndefined();
  });

  it.each([
    ['COMPLETED', 'completed'],
    ['FAILED', 'failed'],
    ['ESCALATED', 'escalated'],
    ['CANCELLED', 'cancelled'],
    ['WHATEVER', 'unknown'],
  ])('ends as %s -> %s, from the status the engine recorded on the root span', (named, expected) => {
    const state = reduceAll([root(), rootEnd(named)]);
    expect(state.status).toBe(expected);
    expect(state.endedAt).toBe(T(60));
  });

  it('ends as unknown when the root says nothing', () => {
    expect(reduceAll([root(), rootEnd(undefined)]).status).toBe('unknown');
  });

  it('is still running after a step span ends', () => {
    expect(
      reduceAll([root(), stepStart('a'), stepEnd('a', { 'indaba.workflow.status': 'FAILED' })]).status,
    ).toBe('running');
  });

  it('keeps the time of the latest record', () => {
    const state = reduceAll([root(T(0)), change('a', 'PENDING', 'RUNNING', undefined, T(9))]);
    expect(state.lastAt).toBe(T(9));
  });
});

describe('reduceRun: steps', () => {
  it('lists steps in the order they first appear, from a span or from a status change', () => {
    const state = reduceAll([
      root(),
      stepStart('first'),
      change('second', 'PENDING', 'RUNNING'),
      stepStart('third'),
    ]);
    expect(state.steps.map((s) => s.id)).toEqual(['first', 'second', 'third']);
  });

  it('starts a step pending, with nothing in it', () => {
    expect(stepOf(reduceAll([root(), stepStart('a')]), 'a')).toMatchObject({
      status: 'PENDING',
      attempts: 0,
      reason: undefined,
      runners: [],
      skipped: [],
      toolCalls: {},
      permissions: { allowed: 0, rejected: 0 },
      output: [],
      partialLine: '',
      outputTruncated: false,
      startedAt: T(1),
    });
  });

  it('keeps each attempt of a step: when it began and ended, how it ended and why', () => {
    const state = reduceAll([
      root(),
      change('a', 'PENDING', 'RUNNING', undefined, T(10)),
      change('a', 'RUNNING', 'VALIDATING', undefined, T(13)),
      change('a', 'VALIDATING', 'FAILED', 'tests red', T(14)),
      change('a', 'FAILED', 'PENDING', undefined, T(15)),
      change('a', 'PENDING', 'RUNNING', undefined, T(16)),
    ]);
    expect(stepOf(state, 'a').history).toEqual([
      { attempt: 1, startedAt: T(10), endedAt: T(14), outcome: 'FAILED', reason: 'tests red' },
      { attempt: 2, startedAt: T(16), endedAt: undefined, outcome: 'RUNNING', reason: undefined },
    ]);
    expect(stepOf(state, 'a')).toMatchObject({ attempts: 2, reason: undefined });
  });

  it('ends an attempt at completed or escalated, and makes no entry for a state that follows nothing', () => {
    const done = reduceAll([
      root(),
      change('a', 'PENDING', 'RUNNING', undefined, T(1)),
      change('a', 'RUNNING', 'COMPLETED', undefined, T(2)),
    ]);
    expect(stepOf(done, 'a').history).toEqual([
      { attempt: 1, startedAt: T(1), endedAt: T(2), outcome: 'COMPLETED', reason: undefined },
    ]);
    const stray = reduceAll([root(), change('b', 'RUNNING', 'FAILED', 'x', T(1))]);
    expect(stepOf(stray, 'b').history).toEqual([]);
    expect(stepOf(stray, 'b').reason).toBe('x');
  });

  it('keeps the newest attempts only, and still counts them all', () => {
    const records: RunRecord[] = [root()];
    for (let i = 0; i < MAX_ATTEMPTS_KEPT + 5; i++) {
      records.push(change('a', 'PENDING', 'RUNNING', undefined, T(i * 2)));
      records.push(change('a', 'RUNNING', 'FAILED', `r${i}`, T(i * 2 + 1)));
    }
    const step = stepOf(reduceAll(records), 'a');
    expect(step.attempts).toBe(MAX_ATTEMPTS_KEPT + 5);
    expect(step.history).toHaveLength(MAX_ATTEMPTS_KEPT);
    expect(step.history[0]?.attempt).toBe(6);
    expect(step.history.at(-1)).toMatchObject({
      attempt: MAX_ATTEMPTS_KEPT + 5,
      reason: `r${MAX_ATTEMPTS_KEPT + 4}`,
    });
  });

  it('follows the status, and counts an attempt each time it runs', () => {
    const state = reduceAll([
      root(),
      change('a', 'PENDING', 'RUNNING'),
      change('a', 'RUNNING', 'VALIDATING'),
      change('a', 'VALIDATING', 'FAILED', 'tests red'),
      change('a', 'PENDING', 'RUNNING'),
    ]);
    expect(stepOf(state, 'a')).toMatchObject({ status: 'RUNNING', attempts: 2 });
  });

  it('keeps the reason of the last move, and clears it when the step runs again', () => {
    let state = reduceAll([root(), change('a', 'RUNNING', 'FAILED', 'tests red')]);
    expect(stepOf(state, 'a').reason).toBe('tests red');
    state = reduceRun(state, change('a', 'FAILED', 'ESCALATED'));
    expect(stepOf(state, 'a').reason).toBe('tests red');
    state = reduceRun(state, change('a', 'PENDING', 'RUNNING'));
    expect(stepOf(state, 'a').reason).toBeUndefined();
  });

  it('takes the start and end of a step from its span, keeping the first start', () => {
    const state = reduceAll([
      root(),
      stepStart('a', T(1)),
      stepStart('a', T(7)),
      stepEnd('a', {}, [], T(30)),
    ]);
    expect(stepOf(state, 'a')).toMatchObject({ startedAt: T(1), endedAt: T(30) });
  });

  it('records the runners a step skipped, with their reasons', () => {
    const state = reduceAll([
      root(),
      stepStart('a'),
      stepEnd('a', {}, [
        {
          name: 'indaba.runner.skipped',
          attributes: { 'indaba.runner': 'openrouter', 'indaba.runner.skip_reason': 'no key' },
        },
        { name: 'indaba.runner.skipped', attributes: { 'indaba.runner': 'acp' } },
        { name: 'something.else', attributes: {} },
      ]),
    ]);
    expect(stepOf(state, 'a').skipped).toEqual([
      { runner: 'openrouter', reason: 'no key' },
      { runner: 'acp', reason: '' },
    ]);
  });

  it('reads a consensus outcome and its rounds from the step span', () => {
    const state = reduceAll([
      root(),
      stepStart('a'),
      stepEnd('a', { 'indaba.consensus.outcome': 'reached', 'indaba.consensus.rounds': 3 }),
    ]);
    expect(stepOf(state, 'a').consensus).toEqual({ outcome: 'reached', rounds: 3 });
    const noRounds = reduceAll([
      root(),
      stepStart('a'),
      stepEnd('a', { 'indaba.consensus.outcome': 'ping_pong' }),
    ]);
    expect(stepOf(noRounds, 'a').consensus).toEqual({ outcome: 'ping_pong', rounds: 0 });
    expect(stepOf(reduceAll([root(), stepStart('a'), stepEnd('a')]), 'a').consensus).toBeUndefined();
  });
});

describe('reduceRun: runners, cost and ACP events', () => {
  it('shows a runner while it runs and when it ends', () => {
    let state = reduceAll([root(), stepStart('a'), runnerStart('a', 'acp')]);
    expect(stepOf(state, 'a').runners).toEqual([
      expect.objectContaining({
        name: 'acp',
        operation: 'invoke_agent',
        status: 'running',
        startedAt: T(2),
        endedAt: undefined,
      }),
    ]);
    state = reduceRun(
      state,
      runnerEnd('a', 'acp', {
        'indaba.exit_code': 0,
        'gen_ai.request.model': 'm',
        'gen_ai.usage.input_tokens': 10,
        'gen_ai.usage.output_tokens': 4,
        'indaba.cost.usd': 0.25,
      }),
    );
    expect(stepOf(state, 'a').runners[0]).toMatchObject({
      status: 'ok',
      endedAt: T(20),
      exitCode: 0,
      model: 'm',
      inputTokens: 10,
      outputTokens: 4,
      costUsd: 0.25,
    });
  });

  it('reads the model that ran and the one asked for (specs/model-mismatch-notice)', () => {
    const base = reduceAll([root(), stepStart('a'), runnerStart('a', 'claude-code')]);
    const both = reduceRun(
      base,
      runnerEnd('a', 'claude-code', {
        'gen_ai.request.model': 'haiku',
        'gen_ai.response.model': 'claude-sonnet-5-5',
      }),
    );
    expect(stepOf(both, 'a').runners[0]).toMatchObject({
      model: 'claude-sonnet-5-5',
      requestedModel: 'haiku',
    });

    // Nothing reported, or a trace written before both attributes: the one model is what ran, with nothing to compare.
    const older = reduceRun(
      base,
      runnerEnd('a', 'claude-code', { 'gen_ai.request.model': 'claude-sonnet-5-5' }),
    );
    expect(stepOf(older, 'a').runners[0]?.model).toBe('claude-sonnet-5-5');
    expect(stepOf(older, 'a').runners[0]?.requestedModel).toBeUndefined();
  });

  it('reads the label of a call, cleaned and cut, and leaves it out when there is none', () => {
    const start = (attributes: Attributes) =>
      stepOf(reduceAll([root(), stepStart('a'), runnerStart('a', 'shell', 'execute_tool', attributes)]), 'a')
        .runners[0];
    expect(start({ 'indaba.runner': 'shell', 'indaba.label': 'pnpm test --run' })?.label).toBe(
      'pnpm test --run',
    );
    // Escape sequences and controls are dropped, the text is trimmed, and a long line is cut with an ellipsis.
    const esc = String.fromCharCode(27);
    expect(start({ 'indaba.runner': 'shell', 'indaba.label': `  ${esc}[31mred${esc}[0m cmd ` })?.label).toBe(
      'red cmd',
    );
    const long = start({ 'indaba.runner': 'shell', 'indaba.label': 'x'.repeat(500) })?.label;
    expect(long).toHaveLength(200);
    expect(long?.endsWith('…')).toBe(true);
    // No label, an empty one, or one that is not text: the field is absent and the page falls back to the runner's name.
    for (const attributes of [
      { 'indaba.runner': 'shell' },
      { 'indaba.runner': 'shell', 'indaba.label': '   ' },
      { 'indaba.runner': 'shell', 'indaba.label': 42 },
    ]) {
      expect(start(attributes)).not.toHaveProperty('label');
    }
  });

  it('marks a runner span that ended in error', () => {
    const state = reduceAll([
      root(),
      stepStart('a'),
      runnerStart('a', 'acp'),
      runnerEnd('a', 'acp', {}, [], 'error'),
    ]);
    expect(stepOf(state, 'a').runners[0]?.status).toBe('error');
  });

  it('names a runner from the attribute, or from the rest of the span name', () => {
    const state = reduceAll([
      root(),
      stepStart('a'),
      runnerStart('a', 'one', 'invoke_agent', {}),
      runnerStart('a', 'two', 'execute_tool'),
    ]);
    expect(stepOf(state, 'a').runners.map((r) => [r.name, r.operation])).toEqual([
      ['one', 'invoke_agent'],
      ['two', 'execute_tool'],
    ]);
  });

  it('keeps the runners of a step in the order they started, for a fallback chain', () => {
    const state = reduceAll([
      root(),
      stepStart('a'),
      runnerStart('a', 'openrouter'),
      runnerEnd('a', 'openrouter', {}, [], 'error'),
      runnerStart('a', 'acp'),
    ]);
    expect(stepOf(state, 'a').runners.map((r) => `${r.name}:${r.status}`)).toEqual([
      'openrouter:error',
      'acp:running',
    ]);
  });

  it('adds up the cost of agent runs, and counts an agent with no cost as unknown, never as zero', () => {
    const state = reduceAll([
      root(),
      stepStart('a'),
      runnerStart('a', 'one'),
      runnerEnd('a', 'one', { 'indaba.cost.usd': 0.1 }),
      runnerStart('a', 'two'),
      runnerEnd('a', 'two', { 'indaba.cost.usd': 0.25 }),
      runnerStart('a', 'three'),
      runnerEnd('a', 'three', {}),
    ]);
    expect(state.cost.usd).toBeCloseTo(0.35, 10);
    expect(state.cost.unknown).toBe(1);
  });

  it('counts a cost of exactly zero as known', () => {
    const state = reduceAll([
      root(),
      stepStart('a'),
      runnerStart('a', 'free'),
      runnerEnd('a', 'free', { 'indaba.cost.usd': 0 }),
    ]);
    expect(state.cost).toEqual({ usd: 0, unknown: 0, calls: 1 });
  });

  it('does not count a shell command as unknown cost', () => {
    const state = reduceAll([
      root(),
      stepStart('v'),
      runnerStart('v', 'shell', 'execute_tool'),
      runnerEnd('v', 'shell', { 'indaba.exit_code': 0 }),
    ]);
    expect(state.cost).toEqual({ usd: 0, unknown: 0, calls: 0 });
  });

  it('counts finished tool calls by kind, once each, and permission decisions', () => {
    const tool = (kind: string, status: string) => ({
      name: 'indaba.acp.tool_call',
      attributes: { 'acp.tool.kind': kind, 'acp.tool.status': status },
    });
    const state = reduceAll([
      root(),
      stepStart('a'),
      runnerStart('a', 'acp'),
      runnerEnd('a', 'acp', {}, [
        tool('read', 'pending'),
        tool('read', 'completed'),
        tool('edit', 'pending'),
        tool('edit', 'failed'),
        tool('read', 'in_progress'),
        tool('read', 'completed'),
        { name: 'indaba.acp.tool_call', attributes: { 'acp.tool.status': 'completed' } },
        { name: 'indaba.acp.permission', attributes: { 'acp.permission.decision': 'allowed' } },
        { name: 'indaba.acp.permission', attributes: { 'acp.permission.decision': 'rejected' } },
        { name: 'indaba.acp.permission', attributes: { 'acp.permission.decision': 'rejected' } },
        { name: 'indaba.acp.session', attributes: {} },
      ]),
    ]);
    expect(stepOf(state, 'a').toolCalls).toEqual({ read: 2, edit: 1, other: 1 });
    expect(stepOf(state, 'a').permissions).toEqual({ allowed: 1, rejected: 2 });
  });

  it('adds the events of a second runner to the first, in one step', () => {
    const tool = {
      name: 'indaba.acp.tool_call',
      attributes: { 'acp.tool.kind': 'read', 'acp.tool.status': 'completed' },
    };
    const state = reduceAll([
      root(),
      stepStart('a'),
      runnerStart('a', 'one'),
      runnerEnd('a', 'one', {}, [tool]),
      runnerStart('a', 'two'),
      runnerEnd('a', 'two', {}, [tool]),
    ]);
    expect(stepOf(state, 'a').toolCalls).toEqual({ read: 2 });
  });

  it('ignores the end of a span it never saw start', () => {
    const state = reduceAll([root(), runnerEnd('ghost', 'x', { 'indaba.cost.usd': 5 })]);
    expect(state.cost).toEqual({ usd: 0, unknown: 0, calls: 0 });
    expect(state.steps).toEqual([]);
  });
});

describe('reduceRun: output', () => {
  const base = [root(), stepStart('a'), runnerStart('a', 'acp')];

  it('puts complete lines in order and keeps the unfinished one apart', () => {
    const state = reduceAll([...base, out('a', 'acp', 0, 'one\ntw'), out('a', 'acp', 1, 'o\nthree')]);
    expect(stepOf(state, 'a')).toMatchObject({ output: ['one', 'two'], partialLine: 'three' });
  });

  it('turns a partial line into a complete one when its newline arrives', () => {
    const state = reduceAll([...base, out('a', 'acp', 0, 'part'), out('a', 'acp', 1, 'ial\n')]);
    expect(stepOf(state, 'a')).toMatchObject({ output: ['partial'], partialLine: '' });
  });

  it('ends the last line of a call when the call ends, so the next call starts on its own line', () => {
    const state = reduceAll([
      ...base,
      out('a', 'acp', 0, 'first answer'),
      thought('a', 'acp', 0, 'first thought'),
      runnerEnd('a', 'acp'),
      runnerStart('a', 'acp2'),
      out('a', 'acp2', 0, 'second answer'),
    ]);
    expect(stepOf(state, 'a')).toMatchObject({
      output: ['first answer'],
      partialLine: 'second answer',
      thoughts: ['first thought'],
      partialThought: '',
    });
  });

  it('adds no empty line when a call ends after a complete line', () => {
    const state = reduceAll([...base, out('a', 'acp', 0, 'done\n'), runnerEnd('a', 'acp')]);
    expect(stepOf(state, 'a')).toMatchObject({ output: ['done'], partialLine: '' });
  });

  it('keeps blank lines', () => {
    expect(stepOf(reduceAll([...base, out('a', 'acp', 0, 'a\n\nb\n')]), 'a').output).toEqual(['a', '', 'b']);
  });

  it('keeps only the newest lines, up to the limit', () => {
    const lots = Array.from({ length: MAX_OUTPUT_LINES + 25 }, (_, i) => `line ${i}`).join('\n');
    const lines = stepOf(reduceAll([...base, out('a', 'acp', 0, `${lots}\n`)]), 'a').output;
    expect(lines).toHaveLength(MAX_OUTPUT_LINES);
    expect(lines.at(-1)).toBe(`line ${MAX_OUTPUT_LINES + 24}`);
    expect(lines[0]).toBe('line 25');
  });

  it('cuts a line that is too long, complete or not', () => {
    const long = 'x'.repeat(MAX_LINE_CHARS + 50);
    const state = reduceAll([...base, out('a', 'acp', 0, `${long}\n${long}`)]);
    expect(stepOf(state, 'a').output[0]).toHaveLength(MAX_LINE_CHARS);
    expect(stepOf(state, 'a').partialLine).toHaveLength(MAX_LINE_CHARS);
    const exact = 'y'.repeat(MAX_LINE_CHARS);
    expect(stepOf(reduceAll([...base, out('a', 'acp', 0, `${exact}\n`)]), 'a').output[0]).toHaveLength(
      MAX_LINE_CHARS,
    );
  });

  it('files each chunk under the step its span belongs to', () => {
    const state = reduceAll([
      root(),
      stepStart('a'),
      stepStart('b'),
      runnerStart('a', 'acp'),
      runnerStart('b', 'shell', 'execute_tool'),
      out('b', 'shell', 0, 'from b\n'),
      out('a', 'acp', 0, 'from a\n'),
    ]);
    expect(stepOf(state, 'a').output).toEqual(['from a']);
    expect(stepOf(state, 'b').output).toEqual(['from b']);
  });

  it('drops output for a span it does not know, and leaves the state alone', () => {
    const before = reduceAll(base);
    const after = reduceRun(before, out('nope', 'nope', 0, 'lost\n'));
    expect(after.steps).toEqual(before.steps);
  });

  it('marks the step when stored output ran out', () => {
    const state = reduceAll([...base, { type: 'truncated', at: T(6), traceId: TRACE, spanId: 'p-a-acp' }]);
    expect(stepOf(state, 'a').outputTruncated).toBe(true);
    const ignored = reduceRun(state, { type: 'truncated', at: T(7), traceId: TRACE, spanId: 'ghost' });
    expect(ignored.steps).toEqual(state.steps);
  });
});

describe('reduceRun: what it does not understand', () => {
  it('keeps a note of a record it could not read, newest last, up to a limit', () => {
    let state = emptyRun();
    for (let i = 0; i < MAX_NOTES + 5; i++) {
      state = reduceRun(state, { type: 'unknown', text: `bad line ${i}` });
    }
    expect(state.notes).toHaveLength(MAX_NOTES);
    expect(state.notes.at(-1)).toBe(`bad line ${MAX_NOTES + 4}`);
    expect(state.notes[0]).toBe('bad line 5');
  });

  it('shortens a long note', () => {
    const state = reduceRun(emptyRun(), { type: 'unknown', text: 'z'.repeat(500) });
    expect(state.notes[0]).toBe(`${'z'.repeat(200)}...`);
    expect(reduceRun(emptyRun(), { type: 'unknown', text: 'z'.repeat(200) }).notes[0]).toBe('z'.repeat(200));
  });
});

describe('reduceRun: properties', () => {
  const sample: RunRecord[] = [
    root(),
    stepStart('a'),
    change('a', 'PENDING', 'RUNNING'),
    runnerStart('a', 'acp'),
    out('a', 'acp', 0, 'hello\nwor'),
    runnerEnd('a', 'acp', { 'indaba.cost.usd': 0.2 }, [
      { name: 'indaba.acp.permission', attributes: { 'acp.permission.decision': 'allowed' } },
    ]),
    change('a', 'RUNNING', 'VALIDATING'),
    change('a', 'VALIDATING', 'COMPLETED'),
    stepEnd('a'),
    { type: 'unknown', text: '???' },
    rootEnd('COMPLETED'),
  ];

  it('does not change the state it was given', () => {
    let state = emptyRun();
    for (const record of sample) {
      const frozen = JSON.stringify(state);
      const next = reduceRun(state, record);
      expect(JSON.stringify(state)).toBe(frozen);
      state = next;
    }
  });

  it('gives the same state for the same records, however they are batched', () => {
    expect(reduceAll(sample)).toEqual(sample.reduce(reduceRun, emptyRun()));
    expect(JSON.stringify(reduceAll(sample))).toBe(JSON.stringify(reduceAll([...sample])));
  });

  it('never throws, for any order, any prefix, or any repetition of records', () => {
    let seed = 99;
    const next = (): number => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed;
    };
    for (let round = 0; round < 200; round++) {
      let state = emptyRun();
      for (let i = next() % 25; i > 0; i--) {
        const record = sample[next() % sample.length];
        if (record !== undefined) {
          state = reduceRun(state, record);
        }
      }
      expect(state.steps.length).toBeGreaterThanOrEqual(0);
      expect(['running', 'completed', 'failed', 'escalated', 'cancelled', 'unknown']).toContain(state.status);
    }
  });

  it('shows the finished run as it happened', () => {
    const state = reduceAll(sample);
    expect(state.status).toBe('completed');
    expect(stepOf(state, 'a')).toMatchObject({
      status: 'COMPLETED',
      attempts: 1,
      output: ['hello', 'wor'],
      partialLine: '',
    });
    expect(state.cost).toEqual({ usd: 0.2, unknown: 0, calls: 1 });
    expect(state.notes).toEqual(['???']);
  });
});

describe('reduceRun: output blocks, one per call (specs/message-rendering)', () => {
  const debate = (name: string, round: number, participant: string) =>
    runnerStart('a', name, 'invoke_agent', {
      'indaba.runner': 'claude-code',
      'indaba.mesh.round': round,
      'indaba.mesh.participant': participant,
    });

  it('keeps each call in a block of its own, in the order the calls started, and the flat output as before', () => {
    const records = [
      root(),
      stepStart('a'),
      debate('one', 1, 'agent1'),
      out('a', 'one', 0, 'PROPOSAL: x'),
      runnerEnd('a', 'one'),
      debate('two', 1, 'agent2'),
      out('a', 'two', 0, 'AGREEMENT: y\nmore'),
    ];
    const step = stepOf(reduceAll(records), 'a');
    expect(step.blocks).toEqual([
      { spanId: 'p-a-one', lines: ['PROPOSAL: x'], partialLine: '' },
      { spanId: 'p-a-two', lines: ['AGREEMENT: y'], partialLine: 'more' },
    ]);
    expect(step.output).toEqual(['PROPOSAL: x', 'AGREEMENT: y']);
    expect(step.partialLine).toBe('more');
    expect(step.runners.map((r) => [r.participant, r.round])).toEqual([
      ['agent1', 1],
      ['agent2', 1],
    ]);
  });

  it('has no round or participant for a call whose span carries none, as in an older trace', () => {
    const step = stepOf(reduceAll([root(), stepStart('a'), runnerStart('a', 'acp')]), 'a');
    expect(step.runners[0]?.round).toBeUndefined();
    expect(step.runners[0]?.participant).toBeUndefined();
    expect(step.blocks).toEqual([{ spanId: 'p-a-acp', lines: [], partialLine: '' }]);
  });

  it('gives output of a call it never saw start a block of its own at the end', () => {
    const records = [root(), stepStart('a'), runnerStart('a', 'acp'), out('a', 'acp', 0, 'x\n')];
    const state = reduceAll(records);
    const owned = {
      ...state,
      owners: { ...state.owners, 'p-a-late': { kind: 'runner' as const, stepId: 'a' } },
    };
    const step = stepOf(reduceRun(owned, out('a', 'late', 0, 'y\n')), 'a');
    expect(step.blocks?.map((b) => [b.spanId, b.lines])).toEqual([
      ['p-a-acp', ['x']],
      ['p-a-late', ['y']],
    ]);
  });

  it('keeps the newest lines across blocks within MAX_OUTPUT_LINES, dropping emptied blocks and counting them', () => {
    const lines = (from: number) => Array.from({ length: 200 }, (_, i) => `l${from + i}`).join('\n');
    const records = [root(), stepStart('a')];
    for (const name of ['b1', 'b2', 'b3']) {
      records.push(runnerStart('a', name), out('a', name, 0, `${lines(0)}\n`), runnerEnd('a', name));
    }
    const step = stepOf(reduceAll(records), 'a');
    const kept = step.blocks ?? [];
    expect(kept.reduce((sum, b) => sum + b.lines.length, 0)).toBe(MAX_OUTPUT_LINES);
    expect(kept.map((b) => b.spanId)).toEqual(['p-a-b1', 'p-a-b2', 'p-a-b3']);
    expect(kept[0]?.lines).toHaveLength(100);

    const more = [...records];
    more.push(runnerStart('a', 'b4'), out('a', 'b4', 0, `${lines(0)}\n`));
    const after = stepOf(reduceAll(more), 'a');
    expect(after.blocks?.map((b) => b.spanId)).toEqual(['p-a-b2', 'p-a-b3', 'p-a-b4']);
    expect(after.blocksDropped).toBe(1);
  });

  it('keeps at most MAX_OUTPUT_BLOCKS blocks, the newest, and says how many went', () => {
    const records = [root(), stepStart('a')];
    for (let i = 0; i < MAX_OUTPUT_BLOCKS + 20; i++) {
      records.push(runnerStart('a', `c${i}`), out('a', `c${i}`, 0, `r${i}\n`), runnerEnd('a', `c${i}`));
    }
    const step = stepOf(reduceAll(records), 'a');
    expect(step.blocks).toHaveLength(MAX_OUTPUT_BLOCKS);
    expect(step.blocks?.[0]?.lines).toEqual(['r20']);
    expect(step.blocksDropped).toBe(20);
  });

  it('ends a block’s open line when its call ends, and never adds an empty one', () => {
    const records = [
      root(),
      stepStart('a'),
      runnerStart('a', 'one'),
      out('a', 'one', 0, 'open'),
      runnerEnd('a', 'one'),
      runnerStart('a', 'two'),
      out('a', 'two', 0, 'done\n'),
      runnerEnd('a', 'two'),
    ];
    expect(stepOf(reduceAll(records), 'a').blocks).toEqual([
      { spanId: 'p-a-one', lines: ['open'], partialLine: '' },
      { spanId: 'p-a-two', lines: ['done'], partialLine: '' },
    ]);
  });
});

describe('the run view types, now declared in @indaba/core', () => {
  it('stay importable from the engine and are the same types', () => {
    const state: CoreRunState = emptyRun();
    const engineState: RunState = state;
    const summary: RunSummary = {
      runId: 'a1',
      startedAt: undefined,
      status: 'running',
      workflow: undefined,
      cost: { usd: 0, unknown: 0, calls: 0 },
    };
    const coreSummary: CoreRunSummary = summary;
    expect(engineState.steps).toEqual([]);
    expect(coreSummary.runId).toBe('a1');
  });
});

const thought = (step: string, name: string, seq: number, text: string): RunRecord => ({
  type: 'thought',
  at: T(5),
  traceId: TRACE,
  spanId: `p-${step}-${name}`,
  seq,
  text,
  cut: false,
});

describe('reduceRun: reasoning', () => {
  const base = [
    root(),
    stepStart('a'),
    change('a', 'PENDING', 'RUNNING', undefined, T(3)),
    runnerStart('a', 'acp'),
  ];

  it('keeps the reasoning apart from the output, in lines, with the unfinished one aside', () => {
    const state = reduceAll([
      ...base,
      thought('a', 'acp', 0, 'one\ntw'),
      thought('a', 'acp', 1, 'o\nthree'),
      out('a', 'acp', 0, 'answer\n'),
    ]);
    expect(stepOf(state, 'a')).toMatchObject({
      thoughts: ['one', 'two'],
      partialThought: 'three',
      output: ['answer'],
    });
  });

  it('keeps a bounded tail on the open attempt, and bounds lines and their number', () => {
    const lots = Array.from({ length: MAX_OUTPUT_LINES + 5 }, (_, i) => `l${i}`).join('\n');
    const state = reduceAll([
      ...base,
      thought('a', 'acp', 0, `${lots}\n`),
      thought('a', 'acp', 1, 'z'.repeat(MAX_LINE_CHARS + 50)),
    ]);
    const step = stepOf(state, 'a');
    expect(step.thoughts).toHaveLength(MAX_OUTPUT_LINES);
    expect(step.partialThought).toHaveLength(MAX_LINE_CHARS);
    expect(step.history.at(-1)?.thought?.length).toBeLessThanOrEqual(4000);
  });

  it('ignores reasoning of a span it does not know, and keeps it for a step with no attempt yet', () => {
    const ghost = { ...thought('a', 'acp', 0, 'lost'), spanId: 'ghost' } as RunRecord;
    expect(stepOf(reduceAll([...base, ghost]), 'a').thoughts).toEqual([]);
    const early = reduceAll([root(), stepStart('a'), runnerStart('a', 'acp'), thought('a', 'acp', 0, 'x\n')]);
    expect(stepOf(early, 'a').thoughts).toEqual(['x']);
    expect(stepOf(early, 'a').history).toEqual([]);
  });

  it('sums reasoning tokens over the spans that reported them, and is null, never 0, when none did', () => {
    const none = reduceAll([...base, runnerEnd('a', 'acp', { 'indaba.exit_code': 0 })]);
    expect(none.reasoningTokens).toBeNull();

    const one = reduceAll([...base, runnerEnd('a', 'acp', { 'indaba.usage.reasoning_tokens': 7 })]);
    expect(one.reasoningTokens).toBe(7);
    expect(stepOf(one, 'a').runners[0]?.reasoningTokens).toBe(7);

    const two = reduceAll([
      ...base,
      runnerStart('a', 'other'),
      runnerEnd('a', 'acp', { 'indaba.usage.reasoning_tokens': 7 }),
      runnerEnd('a', 'other', { 'indaba.usage.reasoning_tokens': 5 }),
    ]);
    expect(two.reasoningTokens).toBe(12);
  });
});

describe('an expansion in the run view (specs/step-fanout, AC-07)', () => {
  const structure = JSON.stringify([
    { id: 'plan', dependsOn: [] },
    { id: 'build', dependsOn: ['plan'] },
    { id: 'ship', dependsOn: ['build'] },
  ]);
  const expansion = (attributes: Attributes): RunRecord => ({
    type: 'span_started',
    at: T(2),
    traceId: TRACE,
    spanId: 'x-build',
    parentSpanId: ROOT,
    name: 'expansion build',
    attributes,
  });
  const added = JSON.stringify([
    { id: 'build-a', dependsOn: ['plan'], expandedFrom: 'build' },
    { id: 'build-b', dependsOn: ['plan'], expandedFrom: 'build' },
  ]);

  it('adds the steps to the structure under the expanded step', () => {
    const state = reduceAll([
      root(T(0), {
        'indaba.task.id': 't',
        'indaba.workflow.name': 'd',
        'indaba.workflow.structure': structure,
      }),
      expansion({ 'indaba.expansion.structure': added }),
    ]);
    expect(state.structure?.map((step) => [step.id, step.expandedFrom])).toEqual([
      ['plan', undefined],
      ['build', undefined],
      ['ship', undefined],
      ['build-a', 'build'],
      ['build-b', 'build'],
    ]);
    expect(state.structure?.find((step) => step.id === 'ship')?.dependsOn).toEqual([
      'build',
      'build-a',
      'build-b',
    ]);
  });

  it('leaves the state as it was when the run has no structure or the attribute cannot be read', () => {
    const none = reduceAll([root(), expansion({ 'indaba.expansion.structure': added })]);
    expect(none.structure).toBeUndefined();
    const bad = reduceAll([
      root(T(0), {
        'indaba.task.id': 't',
        'indaba.workflow.name': 'd',
        'indaba.workflow.structure': structure,
      }),
      expansion({ 'indaba.expansion.structure': 'not json' }),
    ]);
    expect(bad.structure).toHaveLength(3);
  });
});

describe('a run that resumes another (specs/resume-run, T-18)', () => {
  const FROM = 'b'.repeat(32);
  const resumed = (step: string, depth: number): RunRecord =>
    root(T(0), {
      'indaba.task.id': 'task-2',
      'indaba.workflow.name': 'demo',
      'indaba.run.resumed_from': FROM,
      'indaba.run.resume.step': step,
      'indaba.run.resume.depth': depth,
    });
  const moved = (id: string, to: string, reason?: string): RunRecord => ({
    type: 'step_status',
    at: T(2),
    traceId: TRACE,
    taskId: 'task-2',
    stepId: id,
    from: 'PENDING',
    to,
    reason,
  });
  const reusedFrom = `Reused from run ${FROM}: not run again.`;

  it('names the link and marks the reused steps, which have no cost of their own', () => {
    const state = reduceAll([resumed('verify', 2), moved('build', 'COMPLETED', reusedFrom)]);
    expect(state.resume).toEqual({ from: FROM, step: 'verify', depth: 2, reused: ['build'] });
    expect(state.steps[0]?.reused).toEqual({ fromRun: FROM });
    expect(state.steps[0]?.runners).toEqual([]);
  });

  it('marks nothing without a link, for another reason, or once the step runs again', () => {
    expect(reduceAll([root()]).resume).toBeUndefined();
    const other = reduceAll([resumed('verify', 1), moved('build', 'COMPLETED', 'done')]);
    expect(other.resume?.reused).toEqual([]);
    const again = reduceAll([
      resumed('verify', 1),
      moved('build', 'COMPLETED', reusedFrom),
      moved('build', 'RUNNING'),
    ]);
    expect(again.steps[0]?.reused).toBeUndefined();
    expect(again.resume?.reused).toEqual([]);
  });

  it('ignores a link whose id is not a run id', () => {
    const state = reduceAll([root(T(0), { 'indaba.run.resumed_from': '../etc' })]);
    expect(state.resume).toBeUndefined();
  });
});

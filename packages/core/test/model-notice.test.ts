import { describe, expect, it } from 'vitest';
import {
  type Clock,
  formatModelNotice,
  type IdGenerator,
  modelNotices,
  modelsDiffer,
  PricingTable,
  type RunnerView,
  SimpleEventDispatcher,
  type StepView,
  TokenUsage,
  Tracer,
} from '../src/index.js';

const clock: Clock = { now: () => new Date('2026-12-08T10:00:00.000Z') };

class CountingIds implements IdGenerator {
  private n = 0;
  next(hexLength: number): string {
    this.n += 1;
    return this.n.toString(16).padStart(hexLength, '0');
  }
}

const runner = (spanId: string, extra: Partial<RunnerView> = {}): RunnerView => ({
  spanId,
  name: 'claude-code',
  operation: 'invoke_agent',
  status: 'ok',
  startedAt: '2026-12-08T10:00:00.000Z',
  endedAt: undefined,
  exitCode: undefined,
  model: undefined,
  costUsd: undefined,
  inputTokens: undefined,
  outputTokens: undefined,
  ...extra,
});

const stepWith = (runners: readonly RunnerView[]): StepView => ({
  id: 's',
  status: 'COMPLETED',
  attempts: 1,
  history: [],
  reason: undefined,
  startedAt: undefined,
  endedAt: undefined,
  runners,
  skipped: [],
  toolCalls: {},
  permissions: { allowed: 0, rejected: 0 },
  consensus: undefined,
  output: [],
  partialLine: '',
  outputTruncated: false,
  thoughts: [],
  partialThought: '',
});

describe('modelsDiffer (specs/model-mismatch-notice, C-03)', () => {
  it('matches an alias inside the full id the tool reports', () => {
    expect(modelsDiffer('haiku', 'claude-haiku-5-5')).toBe(false);
    expect(modelsDiffer('claude-sonnet-5-5', 'claude-sonnet-5-5')).toBe(false);
    expect(modelsDiffer('Claude-Sonnet-4.5', 'claude-sonnet-4-5')).toBe(false);
  });

  it('tells a different model apart', () => {
    expect(modelsDiffer('haiku', 'claude-sonnet-5-5')).toBe(true);
    expect(modelsDiffer('sonnet-haiku', 'claude-haiku-sonnet')).toBe(true);
  });

  it('matches a dated or longer requested id against the shorter name a tool reports', () => {
    expect(modelsDiffer('claude-sonnet-4-5-20250929', 'claude-sonnet-4-5')).toBe(false);
    expect(modelsDiffer('claude-haiku-5-5', 'haiku')).toBe(false);
    expect(modelsDiffer('anthropic/claude-sonnet-5', 'claude-sonnet-5')).toBe(false);
  });

  it('treats a reported name of separators only as different', () => {
    expect(modelsDiffer('haiku', '--')).toBe(true);
  });

  it('accepts the documented miss of a longer reported name', () => {
    expect(modelsDiffer('gpt-5', 'gpt-5-mini')).toBe(false);
  });

  it('sees nothing to compare when either side is missing', () => {
    expect(modelsDiffer(undefined, 'claude-haiku-5-5')).toBe(false);
    expect(modelsDiffer('haiku', undefined)).toBe(false);
    expect(modelsDiffer(undefined, undefined)).toBe(false);
  });

  it('treats a requested name of separators only as different', () => {
    expect(modelsDiffer('--', 'claude-haiku-5-5')).toBe(true);
  });
});

describe('modelNotices and formatModelNotice', () => {
  it('lists each agent call that ran another model, in runner order', () => {
    const step = stepWith([
      runner('a', { participant: 'agent1', requestedModel: 'sonnet', model: 'claude-sonnet-5-5' }),
      runner('b', { participant: 'agent2', requestedModel: 'haiku', model: 'claude-sonnet-5-5' }),
      runner('c', { requestedModel: 'opus', model: 'claude-sonnet-5-5' }),
    ]);
    const notices = modelNotices(step);
    expect(notices.map((n) => n.spanId)).toEqual(['b', 'c']);
    expect(notices.map(formatModelNotice)).toEqual([
      'agent2: asked for haiku; claude-code ran claude-sonnet-5-5',
      'asked for opus; claude-code ran claude-sonnet-5-5',
    ]);
  });

  it('gives no notice for a shell command, a missing side, or matching names', () => {
    const step = stepWith([
      runner('shell', { operation: 'execute_tool', requestedModel: 'x', model: 'y' }),
      runner('unasked', { model: 'claude-sonnet-5-5' }),
      runner('unreported', { requestedModel: 'haiku' }),
      runner('same', { requestedModel: 'haiku', model: 'claude-haiku-5-5' }),
    ]);
    expect(modelNotices(step)).toEqual([]);
  });
});

describe('Tracer.recordModels and recordUsage (C-01)', () => {
  const tracer = () =>
    new Tracer(
      clock,
      new SimpleEventDispatcher(),
      new CountingIds(),
      new PricingTable({ 'claude-sonnet-5-5': { input: 1, output: 2 } }),
    );

  it('keeps the model asked for and the model that ran, each only when known', async () => {
    const t = tracer();
    const root = await t.startTrace('task');
    const both = await t.startSpan('call', root);
    const asked = await t.startSpan('call', root);
    const reported = await t.startSpan('call', root);
    t.recordModels(both, 'haiku', 'claude-sonnet-5-5');
    t.recordModels(asked, 'haiku', undefined);
    t.recordModels(reported, undefined, 'claude-sonnet-5-5');

    expect(both.attributes[Tracer.ATTR_MODEL]).toBe('haiku');
    expect(both.attributes[Tracer.ATTR_RESPONSE_MODEL]).toBe('claude-sonnet-5-5');
    expect(asked.attributes[Tracer.ATTR_RESPONSE_MODEL]).toBeUndefined();
    expect(reported.attributes[Tracer.ATTR_MODEL]).toBeUndefined();
  });

  it('prices usage as the model given and leaves the model attributes alone', async () => {
    const t = tracer();
    const span = await t.startTrace('task');
    t.recordUsage(span, 'claude-code', 'claude-sonnet-5-5', new TokenUsage(1_000_000, 0));
    expect(span.attributes[Tracer.ATTR_COST_USD]).toBe(1);
    expect(span.attributes[Tracer.ATTR_MODEL]).toBeUndefined();
    expect(span.attributes[Tracer.ATTR_RESPONSE_MODEL]).toBeUndefined();
  });
});

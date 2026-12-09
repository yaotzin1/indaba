import type { RunRecord } from '@indaba/engine';
import { describe, expect, it } from 'vitest';
import { buildScreen, computeLayout, initialUi, type Row } from '../src/index.js';
import { root, run, stepStart, T, TRACE } from './fixtures.js';

const text = (rows: readonly Row[]): string => rows.map((r) => r.text).join('\n');

function call(
  name: string,
  words: string,
  models: { readonly requested?: string; readonly reported?: string },
  participant?: string,
): RunRecord[] {
  return [
    {
      type: 'span_started',
      at: T(2),
      traceId: TRACE,
      spanId: `c-${name}`,
      parentSpanId: 's-debate',
      name: 'invoke_agent claude-code',
      attributes: {
        'indaba.runner': 'claude-code',
        ...(participant === undefined
          ? {}
          : { 'indaba.mesh.round': 1, 'indaba.mesh.participant': participant }),
      },
    },
    { type: 'output', at: T(2), traceId: TRACE, spanId: `c-${name}`, seq: 0, text: words, cut: false },
    {
      type: 'span_ended',
      at: T(3),
      traceId: TRACE,
      spanId: `c-${name}`,
      status: 'ok',
      statusMessage: undefined,
      attributes: {
        ...(models.requested === undefined ? {} : { 'gen_ai.request.model': models.requested }),
        ...(models.reported === undefined ? {} : { 'gen_ai.response.model': models.reported }),
      },
      events: [],
    },
  ];
}

const screenOf = (records: RunRecord[], ascii = false) =>
  buildScreen(run(...records), initialUi(), computeLayout(120, 30), { ascii, attached: false });

describe('the model notice in the output pane (specs/model-mismatch-notice, C-02)', () => {
  it('shows a marked line above the output of a single call', () => {
    const screen = screenOf([
      root(),
      stepStart('debate'),
      ...call('one', 'the answer', { requested: 'haiku', reported: 'claude-sonnet-5-5' }),
    ]);
    const rows = screen.detail;
    const notice = rows.findIndex((r) =>
      r.text.includes('asked for haiku; claude-code ran claude-sonnet-5-5'),
    );
    const answer = rows.findIndex((r) => r.text.includes('the answer'));
    expect(notice).toBeGreaterThanOrEqual(0);
    expect(notice).toBeLessThan(answer);
    expect(rows[notice]?.tone).toBe('warn');
    expect(rows[notice]?.text.startsWith('! ')).toBe(true);
  });

  it('puts a debate call notice under that call header, and none for a call whose models match', () => {
    const screen = screenOf([
      root(),
      stepStart('debate'),
      ...call('one', 'PROPOSAL: a', { requested: 'sonnet', reported: 'claude-sonnet-5-5' }, 'agent1'),
      ...call('two', 'AGREEMENT: b', { requested: 'haiku', reported: 'claude-sonnet-5-5' }, 'agent2'),
    ]);
    const shown = text(screen.detail);
    expect(shown).toContain('agent2: asked for haiku; claude-code ran claude-sonnet-5-5');
    expect(shown).not.toContain('agent1: asked for');
    const lines = shown.split('\n');
    const header = lines.findIndex((l) => l.includes('agent2 · claude-code (claude-sonnet-5-5)'));
    expect(lines[header + 1]).toContain('agent2: asked for haiku');
  });

  it('keeps the notice and still says a call printed nothing (review finding)', () => {
    const shown = text(
      screenOf([
        root(),
        stepStart('debate'),
        ...call('one', '', { requested: 'haiku', reported: 'claude-sonnet-5-5' }),
      ]).detail,
    );
    expect(shown).toContain('asked for haiku; claude-code ran claude-sonnet-5-5');
    expect(shown).toContain('(no output');
  });

  it('shows no notice when nothing differs or nothing was reported', () => {
    const shown = text(
      screenOf([
        root(),
        stepStart('debate'),
        ...call('one', 'x', { requested: 'haiku', reported: 'claude-haiku-5-5' }),
        ...call('two', 'y', { requested: 'haiku' }),
      ]).detail,
    );
    expect(shown).not.toContain('asked for');
  });
});

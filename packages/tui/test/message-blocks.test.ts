import type { RunRecord } from '@indaba/engine';
import { describe, expect, it } from 'vitest';
import { buildScreen, computeLayout, initialUi, type Row } from '../src/index.js';
import { root, run, stepStart, T, TRACE } from './fixtures.js';

const text = (rows: readonly Row[]): string => rows.map((r) => r.text).join('\n');

const call = (name: string, round: number, participant: string, model: string): RunRecord[] => [
  {
    type: 'span_started',
    at: T(2),
    traceId: TRACE,
    spanId: `c-${name}`,
    parentSpanId: 's-debate',
    name: 'invoke_agent claude-code',
    attributes: {
      'indaba.runner': 'claude-code',
      'indaba.mesh.round': round,
      'indaba.mesh.participant': participant,
    },
  },
  {
    type: 'span_ended',
    at: T(3),
    traceId: TRACE,
    spanId: `c-${name}`,
    status: 'ok',
    statusMessage: undefined,
    attributes: { 'gen_ai.request.model': model },
    events: [],
  },
];

const said = (name: string, words: string): RunRecord => ({
  type: 'output',
  at: T(2),
  traceId: TRACE,
  spanId: `c-${name}`,
  seq: 0,
  text: words,
  cut: false,
});

/** A debate of two calls: each one's output arrives between its start and its end. */
function debate(): RunRecord[] {
  const [start1, end1] = call('one', 1, 'agent1', 'sonnet');
  const [start2, end2] = call('two', 1, 'agent2', 'haiku');
  if (start1 === undefined || end1 === undefined || start2 === undefined || end2 === undefined) {
    throw new Error('fixture');
  }
  return [
    root(),
    stepStart('debate'),
    start1,
    said('one', 'PROPOSAL: use a map'),
    end1,
    start2,
    said('two', 'AGREEMENT: fine'),
    end2,
  ];
}

describe('a debate in the output pane (specs/message-rendering, AC-01, AC-04)', () => {
  it('shows each call under a header naming participant, runner, model, round and message type', () => {
    const screen = buildScreen(run(...debate()), initialUi(), computeLayout(120, 30), {
      ascii: false,
      attached: false,
    });
    const shown = text(screen.detail);
    expect(shown).toContain('── agent1 · claude-code (sonnet) · round 1 · PROPOSAL');
    expect(shown).toContain('── agent2 · claude-code (haiku) · round 1 · AGREEMENT');
    expect(shown.indexOf('PROPOSAL: use a map')).toBeGreaterThan(shown.indexOf('agent1 ·'));
    expect(shown.indexOf('AGREEMENT: fine')).toBeGreaterThan(shown.indexOf('agent2 ·'));
    const headers = screen.detail.filter((r) => r.text.includes('claude-code ('));
    expect(headers.map((r) => r.tone)).toEqual(['accent', 'accent']);
  });

  it('uses ASCII marks when asked', () => {
    const screen = buildScreen(run(...debate()), initialUi(), computeLayout(120, 30), {
      ascii: true,
      attached: false,
    });
    expect(text(screen.detail)).toContain('-- agent1 - claude-code (sonnet) - round 1 - PROPOSAL');
  });

  it('shows a step of one call with no header, as before', () => {
    const records = debate().slice(0, 5);
    const shown = text(
      buildScreen(run(...records), initialUi(), computeLayout(120, 30), {
        ascii: false,
        attached: false,
      }).detail,
    );
    expect(shown).toContain('PROPOSAL: use a map');
    expect(shown).not.toContain('agent1 ·');
  });
});

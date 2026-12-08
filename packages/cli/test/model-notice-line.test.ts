import { SimpleEventDispatcher, Span, SpanEnded, SpanStarted, SpanStatus } from '@indaba/core';
import { describe, expect, it } from 'vitest';
import { listenForModelNotices } from '../src/model-notice-line.js';

const AT = new Date('2026-12-08T10:00:00.000Z');
const ESC = String.fromCharCode(0x1b);

function setup() {
  const lines: string[] = [];
  const events = new SimpleEventDispatcher();
  listenForModelNotices(events, (line) => lines.push(line));
  return { lines, events };
}

async function call(
  events: SimpleEventDispatcher,
  attributes: Record<string, string>,
  stepId = 'review',
): Promise<void> {
  const step = new Span('ab'.repeat(16), 'cd'.repeat(8), undefined, `step ${stepId}`, AT, {
    'indaba.step.id': stepId,
  });
  await events.dispatch(new SpanStarted(step));
  const span = new Span('ab'.repeat(16), 'ef'.repeat(8), step.spanId, 'invoke_agent claude-code', AT, {
    'indaba.runner': 'claude-code',
    ...attributes,
  });
  span.end(AT, SpanStatus.Ok);
  await events.dispatch(new SpanEnded(span));
}

describe('listenForModelNotices (specs/model-mismatch-notice, AC-04)', () => {
  it('prints one line under the step when the tool ran another model', async () => {
    const { lines, events } = setup();
    await call(events, {
      'gen_ai.request.model': 'haiku',
      'gen_ai.response.model': 'claude-sonnet-5-5',
      'indaba.mesh.participant': 'agent2',
    });
    expect(lines).toEqual(['    review: agent2: asked for haiku; claude-code ran claude-sonnet-5-5\n']);
  });

  it('prints nothing when the models match or one is unknown', async () => {
    const { lines, events } = setup();
    await call(events, { 'gen_ai.request.model': 'haiku', 'gen_ai.response.model': 'claude-haiku-5-5' });
    await call(events, { 'gen_ai.response.model': 'claude-sonnet-5-5' });
    await call(events, { 'gen_ai.request.model': 'haiku' });
    expect(lines).toEqual([]);
  });

  it('makes a hostile model name and step id one printable line', async () => {
    const { lines, events } = setup();
    await call(
      events,
      { 'gen_ai.request.model': 'haiku', 'gen_ai.response.model': `evil${ESC}[2J\nmodel` },
      `st${ESC}[31mep`,
    );
    expect(lines).toHaveLength(1);
    expect(lines[0]).not.toContain(ESC);
    expect(lines[0]?.slice(0, -1)).not.toContain('\n');
  });
});

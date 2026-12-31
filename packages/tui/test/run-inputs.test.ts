import type { StartRunRequest, WorkflowInputView } from '@indaba/engine';
import { describe, expect, it } from 'vitest';
import { formLines, formResult, initialForm, reduceForm } from '../src/inputs-form.js';
import { computeLayout } from '../src/layout.js';
import { type FlowEvent, type FlowState, openPicker, openStart, reduceFlow } from '../src/run-flow.js';
import { buildFlowScreen } from '../src/run-flow-screen.js';
import type { KeyName } from '../src/ui-state.js';
import { refusal, USE, workflow } from './run-flow-fixtures.js';

/** specs/tui-run-inputs, AC-02, AC-05, AC-06, AC-11 to AC-13: the questions of a start made on Home. */

const TOPIC: WorkflowInputView = {
  name: 'topic',
  type: 'text',
  description: 'What to write about',
  list: false,
  limits: { maxLength: 100, multiline: false },
  hasDefault: false,
};
const SIZE: WorkflowInputView = {
  name: 'size',
  type: 'choice',
  description: 'How long',
  list: false,
  choices: ['small', 'large'],
  limits: {},
  default: 'small',
  hasDefault: true,
};
const NOTES: WorkflowInputView = {
  name: 'notes',
  type: 'text',
  description: 'Extra notes',
  list: true,
  limits: {},
  default: ['none', 'yet'],
  hasDefault: true,
};
const ASKS = workflow({ inputs: [TOPIC, SIZE, NOTES] });

const send = (state: FlowState, event: FlowEvent): FlowState => {
  const next = reduceFlow(state, event).state;
  if (next === undefined) {
    throw new Error('the flow closed');
  }
  return next;
};
const press = (state: FlowState, ...keys: KeyName[]): FlowState =>
  keys.reduce((s, key) => send(s, { press: key }), state);
const type = (state: FlowState, text: string): FlowState =>
  press(state, ...[...text].map((char) => ({ char })));
const listed = (state: FlowState, items = [ASKS]): FlowState =>
  send(state, { listed: { workflows: items, truncated: false } });
const sentBy = (state: FlowState): StartRunRequest => {
  if (state.kind !== 'requesting') {
    throw new Error(`not requesting: ${state.kind}`);
  }
  return state.sent;
};
const shown = (state: FlowState, rows = 30): string => {
  const screen = buildFlowScreen(state, computeLayout(80, rows), { ascii: true });
  return [screen.header, ...screen.detail].map((r) => r.text).join('\n');
};
const nothingNeeded: FlowEvent = { readiness: { items: [], criticalMissing: 0, needsConfirmation: 0 } };

/** Picks the workflow and answers only what has no default. */
const answered = (): FlowState =>
  send(press(type(press(listed(openPicker()), 'enter'), 'cats'), 'enter', 'enter', 'enter'), nothingNeeded);

describe('the inputs of a start from Home', () => {
  it('asks every declared input first and sends only what was answered', () => {
    let state = press(listed(openPicker()), 'enter');
    expect(state.kind).toBe('inputs');
    expect(shown(state)).toContain('Question 1 of 3');
    state = press(state, 'enter');
    expect(shown(state)).toContain('An answer is needed here.');
    state = press(type(state, 'cats'), 'enter');
    expect(shown(state)).toContain('keeps: small');
    state = press(state, 'up', 'enter');
    expect(shown(state)).toContain('keeps: none, yet');
    state = press(state, 'enter');
    expect(state.kind).toBe('checking');
    expect(sentBy(send(state, nothingNeeded)).inputs).toEqual({ topic: ['cats'] });
  });

  it('closes on Esc and starts nothing', () => {
    expect(reduceFlow(press(listed(openPicker()), 'enter'), { press: 'escape' }).state).toBeUndefined();
  });

  it('keeps the answers through both confirmations', () => {
    let state = send(answered(), {
      refused: refusal('confirmation_required', { contentHash: 'h', use: USE }),
    });
    state = press(state, { char: 'y' });
    expect(sentBy(state)).toMatchObject({ confirmedHash: 'h', inputs: { topic: ['cats'] } });
    state = send(state, { refused: refusal('full_access_required', { contentHash: 'h', steps: [] }) });
    expect(sentBy(press(state, { char: 'a' }))).toMatchObject({
      fullAccessConfirmedHash: 'h',
      inputs: { topic: ['cats'] },
    });
  });

  it('asks a refused input again, with its sentence and the earlier answer', () => {
    let state = send(answered(), {
      refused: refusal('inputs_invalid', { problems: [{ input: 'topic', message: 'Too short.' }] }),
    });
    expect(state.kind).toBe('inputs');
    expect(shown(state)).toContain('Question 1 of 1');
    expect(shown(state)).toContain('Too short.');
    expect(shown(state)).toContain('> cats_');
    state = send(press(type(state, ' and dogs'), 'enter'), nothingNeeded);
    expect(sentBy(state).inputs).toEqual({ topic: ['cats and dogs'] });
  });

  it('lists the workflows again when the file asks for an input the form does not know', () => {
    let state = send(answered(), {
      refused: refusal('inputs_invalid', { problems: [{ input: 'new', message: 'new is missing.' }] }),
    });
    expect(state.kind).toBe('picking');
    state = listed(state);
    expect(state.kind === 'picking' ? state.error : '').toContain('new is missing.');
  });

  it('lists the workflows again when a refused input is no longer declared', () => {
    const state = send(answered(), {
      refused: refusal('inputs_invalid', { problems: [{ input: 'topic', message: 'Gone.', unknown: true }] }),
    });
    expect(state.kind).toBe('picking');
  });

  it('says once why the list is shown again', () => {
    let state = send(answered(), {
      refused: refusal('inputs_invalid', { problems: [{ input: 'new', message: 'new is missing.' }] }),
    });
    state = listed(state);
    expect(state.kind === 'picking' ? state.error : '').toContain('new is missing.');
    state = listed(press(state, { char: 'r' }));
    expect(state.kind === 'picking' ? state.error : 'gone').toBeUndefined();
  });

  it('does not say the file changed when its inputs were never asked', () => {
    let state = send(send(openStart('w1', 'review'), { listFailed: 'no' }), nothingNeeded);
    state = send(state, {
      refused: refusal('inputs_invalid', { problems: [{ input: 'topic', message: 'topic is missing.' }] }),
    });
    state = listed(state);
    expect(state.kind === 'picking' ? state.error : '').toContain('needs inputs that were not asked');
  });

  it('asks the inputs of a workflow chosen in the list of workflows', () => {
    expect(listed(openStart('w1', 'review')).kind).toBe('inputs');
    expect(listed(openStart('gone', 'old')).kind).toBe('checking');
    expect(send(openStart('w1', 'review'), { listFailed: 'no' }).kind).toBe('checking');
  });

  it('asks again for a workflow that is run again, and nothing for one without inputs', () => {
    const again: FlowState = { kind: 'again', name: 'review', seq: 0, effect: undefined };
    expect(listed(press(again, { char: 'y' })).kind).toBe('inputs');
    expect(press(listed(openPicker(), [workflow()]), 'enter').kind).toBe('checking');
  });

  it('keeps the question and the typed line on a short screen', () => {
    let state = press(type(press(listed(openPicker()), 'enter'), 'cats'), 'enter', 'enter');
    for (let i = 0; i < 20; i += 1) {
      state = press(type(state, `line ${i}`), 'enter');
    }
    const text = shown(state, 16);
    expect(text).toContain('Question 3 of 3');
    expect(text).toContain('line 19');
    expect(text).toContain('> _');
  });
});

describe('the form with earlier answers', () => {
  it('brings a restored line back to be changed, and keeps the reason on a short screen', () => {
    const { default: _kept, ...notes } = NOTES;
    const answers = { notes: Array.from({ length: 12 }, (_, i) => `line ${i}`) };
    let form = initialForm([notes], { answers, problems: { notes: 'Refused.' } });
    form = reduceForm(form, 'backspace');
    expect(form.draft).toBe('line 11');
    expect(form.lines).toEqual(answers.notes.slice(0, 11));
    const state: FlowState = {
      kind: 'inputs',
      workflowId: 'w1',
      name: 'review',
      confirmed: [],
      given: { fields: [notes], values: answers },
      form,
      seq: 1,
      effect: undefined,
    };
    const text = shown(state, 16);
    expect(text).toContain('Refused.');
    expect(text).toContain('> line 11_');
  });

  it('shows a form for an input named constructor that has no problem of its own', () => {
    const named = { ...TOPIC, name: 'constructor', limits: { multiline: true } };
    let form = initialForm([named], { answers: {}, problems: {} });
    for (const line of ['first', 'second', 'third']) {
      for (const char of line) {
        form = reduceForm(form, { char });
      }
      form = reduceForm(form, 'enter');
    }
    const state: FlowState = {
      kind: 'inputs',
      workflowId: 'w1',
      name: 'review',
      confirmed: [],
      given: { fields: [named], values: {} },
      form,
      seq: 1,
      effect: undefined,
    };
    const text = shown(state, 12);
    expect(text).toContain('third');
    expect(text).not.toContain('first');
  });

  it('puts back lines and a multi-line text, and drops an answer emptied again', () => {
    const { default: _kept, ...notes } = NOTES;
    const many = { ...TOPIC, name: 'body', limits: { multiline: true } };
    let form = initialForm([notes, many], {
      answers: { notes: ['a', 'b'], body: ['c\nd'] },
      problems: { notes: 'No.' },
    });
    expect(form.lines).toEqual(['a', 'b']);
    form = reduceForm(form, 'enter');
    expect(form.lines).toEqual(['c', 'd']);
    form = reduceForm(form, 'enter');
    expect(formResult(form)?.values).toEqual({ notes: ['a', 'b'], body: ['c\nd'] });
    const size = reduceForm(initialForm([SIZE]), 'enter');
    expect(formResult(size)?.values).toEqual({});
    expect(
      formLines(initialForm([NOTES]), true)
        .map((l) => l.text)
        .join(' '),
    ).toContain('keeps: none, yet');
  });
});

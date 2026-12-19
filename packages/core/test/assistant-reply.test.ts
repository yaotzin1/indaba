import { describe, expect, it } from 'vitest';
import {
  MAX_CONTEXT_CHARS,
  MAX_PACK_CHARS,
  MAX_QUESTIONS_PER_REQUEST,
  parseAssistantReply,
} from '../src/index.js';

const parse = (value: unknown) => parseAssistantReply(JSON.stringify(value));
const proposal = (...edits: unknown[]) => ({ kind: 'proposal', summary: 's', edits });
const set = { op: 'set', path: ['steps', 0, 'goal'], value: { a: [1, true, null] }, reason: 'r' };
const asked = (question: unknown) => ({ kind: 'question', question: { title: 't', question } });
/** The text of a proposal that sets one value, written by hand so that it can hold what no object can. */
const setting = (value: string): string =>
  `{"kind":"proposal","summary":"","edits":[{"op":"set","path":["a"],"value":${value},"reason":"r"}]}`;

describe('the constants', () => {
  it('are the bounds of C-06', () => {
    expect([MAX_QUESTIONS_PER_REQUEST, MAX_CONTEXT_CHARS, MAX_PACK_CHARS]).toEqual([5, 200_000, 100_000]);
  });
});

describe('parseAssistantReply', () => {
  it('reads a proposal with every operation', () => {
    const value = proposal(
      set,
      { op: 'remove', path: ['roles', 'x'], reason: 'r' },
      { op: 'addStep', step: { id: 'n' }, after: 'a', reason: 'r' },
      { op: 'addStep', step: {}, reason: 'r' },
      { op: 'removeStep', id: 'a', reason: 'r' },
      { op: 'moveStep', id: 'a', after: 'b', reason: 'r' },
      { op: 'moveStep', id: 'a', reason: 'r' },
    );
    expect(parse(value)).toEqual({ reply: value });
  });

  it('reads an explanation and a refusal', () => {
    for (const value of [
      { kind: 'explanation', text: '<b>shown as text</b>' },
      { kind: 'refusal', reason: 'not about this workflow' },
    ]) {
      expect(parse(value)).toEqual({ reply: value });
    }
  });

  it('reads a question and never takes its id from the model', () => {
    const result = parse({
      kind: 'question',
      question: {
        id: 'chosen-by-model',
        title: 'Which?',
        question: {
          context: 'c',
          options: [{ id: 'a', text: 't', consequence: 'q' }, {}],
          recommend: 'a',
          otherwise: 'o',
          repeated: [],
        },
      },
    });
    expect(result).toEqual({
      reply: {
        kind: 'question',
        question: {
          id: '',
          title: 'Which?',
          question: {
            context: 'c',
            options: [
              { id: 'a', text: 't', consequence: 'q' },
              { id: '', text: '', consequence: '' },
            ],
            recommend: 'a',
            otherwise: 'o',
            repeated: [],
          },
        },
      },
    });
  });

  it('reads a question with no part, which the check then refuses', () => {
    expect(parse({ kind: 'question', question: { title: 't', question: {} } })).toMatchObject({
      reply: { question: { question: { context: undefined, options: [] } } },
    });
  });

  const bad: [string, unknown][] = [
    ['a list', []],
    ['null', null],
    ['a text', 'proposal'],
    ['an unknown kind', { kind: 'run' }],
    ['an extra key', { kind: 'explanation', text: 't', run: true }],
    ['a missing key', { kind: 'proposal', edits: [] }],
    ['a blank explanation', { kind: 'explanation', text: ' ' }],
    ['a reason that is not text', { kind: 'refusal', reason: 1 }],
    ['edits that are not a list', { kind: 'proposal', summary: 's', edits: {} }],
    ['an edit that is not an object', proposal(1)],
    ['an unknown op', proposal({ op: 'save', reason: 'r' })],
    ['an extra key in an edit', proposal({ ...set, highImpact: false })],
    ['an edit with no reason', proposal({ op: 'removeStep', id: 'a' })],
    ['a path that is not a list', proposal({ ...set, path: 'steps.0' })],
    ['an empty path', proposal({ ...set, path: [] })],
    ['a very long path', proposal({ ...set, path: Array.from({ length: 65 }, () => 'a') })],
    ['a negative index', proposal({ ...set, path: ['steps', -1] })],
    ['a fractional index', proposal({ ...set, path: ['steps', 1.5] })],
    ['an empty key', proposal({ ...set, path: [''] })],
    ['a prototype key in a path', proposal({ ...set, path: ['__proto__'] })],
    ['a prototype key in a value', proposal({ ...set, value: { constructor: 1 } })],
    ['a step that is not an object', proposal({ op: 'addStep', step: [], reason: 'r' })],
    ['a blank after', proposal({ op: 'moveStep', id: 'a', after: '', reason: 'r' })],
    ['a question with no title', { kind: 'question', question: { question: {} } }],
    ['options that are not a list', asked({ options: 'a' })],
    ['a claimed repeat', asked({ repeated: ['context'] })],
    ['a context that is not text', asked({ context: null })],
  ];

  it.each(bad)('refuses %s', (_name, value) => {
    expect(parse(value)).toEqual({ error: expect.any(String) });
  });

  it.each([
    ['nothing', ''],
    ['a code fence', '```json\n{"kind":"refusal","reason":"r"}\n```'],
    ['markup around JSON', '<answer>{"kind":"refusal","reason":"r"}</answer>'],
    ['two objects', '{"kind":"refusal","reason":"r"} {}'],
    ['a number too large to be finite', setting('1e999')],
    ['a __proto__ key', '{"kind":"refusal","reason":"r","__proto__":{}}'],
    ['a value nested too deeply', setting(`${'['.repeat(5000)}${']'.repeat(5000)}`)],
  ])('refuses %s without throwing', (_name, output) => {
    expect(parseAssistantReply(output)).toEqual({ error: expect.any(String) });
  });

  it('never quotes the output in an error', () => {
    for (const output of [
      'SENTINEL',
      JSON.stringify({ kind: 'SENTINEL' }),
      JSON.stringify(proposal({ op: 'SENTINEL' })),
      JSON.stringify({ kind: 'explanation', text: 't', SENTINEL: 1 }),
    ]) {
      expect(JSON.stringify(parseAssistantReply(output))).not.toContain('SENTINEL');
    }
  });
});

/**
 * The closed set of answers of the workflow assistant, and the reader of a model's output (specs/workflow-assistant,
 * AC-04, AC-10, AC-11). The output is untrusted: anything outside the closed shapes is an error, and an error is a fixed
 * sentence that never quotes the output, so it can be shown and logged.
 */

import type { QuestionOption, StructuredQuestion } from '../question/contract.js';
import type { JsonObject, JsonValue, WorkflowEdit, WorkflowPath } from '../web-contract/api.js';

/** A change the model proposes: exactly a `WorkflowEdit` plus the model's reason, shown to the person (AC-11). */
export type ProposedEdit = WorkflowEdit & { readonly reason: string };

/** A question the assistant asks: the structured question and an id the session gives it (AC-06). */
export interface AssistantQuestion {
  readonly id: string;
  readonly title: string;
  readonly question: StructuredQuestion;
}

/** The closed set of things the assistant may answer with (AC-04). */
export type AssistantReply =
  | { readonly kind: 'proposal'; readonly summary: string; readonly edits: readonly ProposedEdit[] }
  | { readonly kind: 'question'; readonly question: AssistantQuestion }
  | { readonly kind: 'explanation'; readonly text: string }
  | { readonly kind: 'refusal'; readonly reason: string };

/** The same depth and keys `WorkflowDocument` of the engine refuses. */
const MAX_VALUE_DEPTH = 64;
const FORBIDDEN_KEYS: ReadonlySet<string> = new Set(['__proto__', 'constructor', 'prototype']);

/** Thrown inside this module only; its message is always a fixed sentence of ours. */
class Rejected extends Error {}

function reject(why: string): never {
  throw new Rejected(why);
}

type Entries = ReadonlyMap<string, unknown>;

/** An object with every `required` key, and no key outside `required` and `optional`. */
function shape(
  value: unknown,
  what: string,
  required: readonly string[],
  optional: readonly string[] = [],
): Entries {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    reject(`${what} must be an object`);
  }
  const entries = new Map<string, unknown>(Object.entries(value));
  for (const key of entries.keys()) {
    if (!required.includes(key) && !optional.includes(key)) {
      reject(`${what} has a key that is not allowed`);
    }
  }
  for (const key of required) {
    if (!entries.has(key)) {
      reject(`${what} is missing "${key}"`);
    }
  }
  return entries;
}

function text(value: unknown, what: string): string {
  if (typeof value !== 'string') {
    reject(`${what} must be text`);
  }
  return value;
}

function filled(value: unknown, what: string): string {
  const result = text(value, what);
  if (result.trim() === '') {
    reject(`${what} must not be empty`);
  }
  return result;
}

function list(value: unknown, what: string): readonly unknown[] {
  if (!Array.isArray(value)) {
    reject(`${what} must be a list`);
  }
  return value;
}

/** A copy of a parsed JSON value, refusing what the editor refuses. */
function json(value: unknown, what: string, depth = 0): JsonValue {
  if (value === null || typeof value === 'boolean' || typeof value === 'string') {
    return value;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : reject(`${what} holds a number that is not finite`);
  }
  if (typeof value !== 'object') {
    reject(`${what} is not plain JSON`);
  }
  if (depth >= MAX_VALUE_DEPTH) {
    reject(`${what} nests too deeply`);
  }
  if (Array.isArray(value)) {
    return value.map((item) => json(item, what, depth + 1));
  }
  return jsonObject(value, what, depth);
}

function jsonObject(value: unknown, what: string, depth = 0): JsonObject {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    reject(`${what} must be an object`);
  }
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => {
      if (FORBIDDEN_KEYS.has(key)) {
        reject(`${what} has a key that is not allowed`);
      }
      return [key, json(item, what, depth + 1)] as const;
    }),
  );
}

function path(value: unknown, what: string): WorkflowPath {
  const parts = list(value, what);
  if (parts.length === 0 || parts.length > MAX_VALUE_DEPTH) {
    reject(`${what} must have from 1 to ${MAX_VALUE_DEPTH} parts`);
  }
  return parts.map((part) => {
    if (typeof part === 'number' && Number.isSafeInteger(part) && part >= 0) {
      return part;
    }
    if (typeof part === 'string' && part !== '' && !FORBIDDEN_KEYS.has(part)) {
      return part;
    }
    return reject(`${what} holds a part that is not a key or an index`);
  });
}

function edit(value: unknown, what: string): ProposedEdit {
  const op = value !== null && typeof value === 'object' && 'op' in value ? value.op : undefined;
  switch (op) {
    case 'set': {
      const e = shape(value, what, ['op', 'path', 'value', 'reason']);
      return {
        op: 'set',
        path: path(e.get('path'), `${what}.path`),
        value: json(e.get('value'), `${what}.value`),
        reason: filled(e.get('reason'), `${what}.reason`),
      };
    }
    case 'remove': {
      const e = shape(value, what, ['op', 'path', 'reason']);
      return {
        op: 'remove',
        path: path(e.get('path'), `${what}.path`),
        reason: filled(e.get('reason'), `${what}.reason`),
      };
    }
    case 'addStep': {
      const e = shape(value, what, ['op', 'step', 'reason'], ['after']);
      return {
        op: 'addStep',
        step: jsonObject(e.get('step'), `${what}.step`),
        ...(e.has('after') ? { after: filled(e.get('after'), `${what}.after`) } : {}),
        reason: filled(e.get('reason'), `${what}.reason`),
      };
    }
    case 'removeStep': {
      const e = shape(value, what, ['op', 'id', 'reason']);
      return {
        op: 'removeStep',
        id: filled(e.get('id'), `${what}.id`),
        reason: filled(e.get('reason'), `${what}.reason`),
      };
    }
    case 'moveStep': {
      const e = shape(value, what, ['op', 'id', 'reason'], ['after']);
      return {
        op: 'moveStep',
        id: filled(e.get('id'), `${what}.id`),
        ...(e.has('after') ? { after: filled(e.get('after'), `${what}.after`) } : {}),
        reason: filled(e.get('reason'), `${what}.reason`),
      };
    }
    default:
      return reject(`${what} is not an operation of the editor`);
  }
}

/** Missing text or consequence is read as empty, so that `checkQuestion` can name what is wrong. */
function option(value: unknown, what: string): QuestionOption {
  const o = shape(value, what, [], ['id', 'text', 'consequence']);
  const part = (key: string): string => (o.has(key) ? text(o.get(key), `${what}.${key}`) : '');
  return { id: part('id'), text: part('text'), consequence: part('consequence') };
}

function structured(value: unknown, what: string): StructuredQuestion {
  const q = shape(value, what, [], ['context', 'options', 'recommend', 'otherwise', 'repeated']);
  const part = (key: string): string | undefined =>
    q.has(key) ? text(q.get(key), `${what}.${key}`) : undefined;
  if (q.has('repeated') && list(q.get('repeated'), `${what}.repeated`).length > 0) {
    reject(`${what}.repeated must be empty`);
  }
  return {
    context: part('context'),
    options: q.has('options')
      ? list(q.get('options'), `${what}.options`).map((item, i) => option(item, `${what}.options[${i}]`))
      : [],
    recommend: part('recommend'),
    otherwise: part('otherwise'),
    repeated: [],
  };
}

function reply(value: unknown): AssistantReply {
  const kind = value !== null && typeof value === 'object' && 'kind' in value ? value.kind : undefined;
  switch (kind) {
    case 'proposal': {
      const r = shape(value, 'the proposal', ['kind', 'summary', 'edits']);
      return {
        kind: 'proposal',
        summary: text(r.get('summary'), 'summary'),
        edits: list(r.get('edits'), 'edits').map((item, i) => edit(item, `edits[${i}]`)),
      };
    }
    case 'question': {
      const r = shape(value, 'the reply', ['kind', 'question']);
      const q = shape(r.get('question'), 'question', ['title', 'question'], ['id']);
      // The session gives the id (AC-06), so one written by the model is dropped.
      return {
        kind: 'question',
        question: {
          id: '',
          title: filled(q.get('title'), 'question.title'),
          question: structured(q.get('question'), 'question.question'),
        },
      };
    }
    case 'explanation': {
      const r = shape(value, 'the explanation', ['kind', 'text']);
      return { kind: 'explanation', text: filled(r.get('text'), 'text') };
    }
    case 'refusal': {
      const r = shape(value, 'the refusal', ['kind', 'reason']);
      return { kind: 'refusal', reason: filled(r.get('reason'), 'reason') };
    }
    default:
      return reject('the answer has no known kind');
  }
}

/**
 * Pure; never throws. The output must be one JSON object and nothing else (no code fence, no text around it). A question
 * that fails `checkQuestion` still parses: the caller runs the check (AC-06).
 */
export function parseAssistantReply(
  output: string,
): { readonly reply: AssistantReply } | { readonly error: string } {
  let value: unknown;
  try {
    value = JSON.parse(output);
  } catch {
    return { error: 'the answer is not one JSON object' };
  }
  try {
    return { reply: reply(value) };
  } catch (error) {
    return { error: error instanceof Rejected ? error.message : 'the answer could not be read' };
  }
}

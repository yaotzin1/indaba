import type {
  AssistantAcceptRequest,
  AssistantAcceptResponse,
  AssistantAnswerRequest,
  AssistantContextRequest,
  AssistantContextResponse,
  AssistantDocumentInput,
  AssistantMessageRequest,
  AssistantPackResponse,
  AssistantProfilesResponse,
  AssistantTurnResponse,
  StartAssistantRequest,
  StartAssistantResponse,
} from '@indaba/core';

/**
 * What the command line supplies so the server holds only a table of sessions and no logic of the assistant
 * (specs/workflow-assistant, AC-19, AC-20). Like `WorkflowEditor`: without it the assistant resources answer 404 and
 * the page shows the panel as off. The server keeps no draft: the text comes with each request.
 */
export interface AssistantControl {
  profiles(): Promise<AssistantProfilesResponse>;
  pack(): Promise<AssistantPackResponse>;
  /** Throws {@link AssistantControlError}. */
  start(request: StartAssistantRequest): Promise<StartAssistantResponse>;
  setContext(sessionId: string, request: AssistantContextRequest): Promise<AssistantContextResponse>;
  message(
    sessionId: string,
    request: AssistantMessageRequest,
    signal: AbortSignal,
  ): Promise<AssistantTurnResponse>;
  answer(
    sessionId: string,
    request: AssistantAnswerRequest,
    signal: AbortSignal,
  ): Promise<AssistantTurnResponse>;
  accept(sessionId: string, request: AssistantAcceptRequest): Promise<AssistantAcceptResponse>;
  /** Cancels the call in flight; the session stays. */
  cancel(sessionId: string): void;
  /** Forgets the session. */
  forget(sessionId: string): void;
  /** Disposes of every session; the server calls it when it closes. */
  close(): Promise<void>;
}

/** A refusal of the assistant control, recognised by `name` and `code` like the other controls' (the package is optional). */
export class AssistantControlError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'AssistantControlError';
  }
}

/** The most bytes of a body of the assistant: a draft and some documents. A starting value. */
export const MAX_ASSISTANT_BODY_BYTES = 4 * 1024 * 1024;
export const MAX_ASSISTANT_MESSAGE_CHARS = 20_000;
export const MAX_ASSISTANT_DOCUMENTS = 16;
export const MAX_ASSISTANT_INDEXES = 256;
export const ASSISTANT_SESSION_ID = /^[A-Za-z0-9_-]{8,64}$/;

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const field = (value: unknown, key: string): unknown =>
  isRecord(value) && Object.hasOwn(value, key) ? value[key] : undefined;

export type Parsed<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly message: string };

const bad = (message: string): { readonly ok: false; readonly message: string } => ({ ok: false, message });

function documentsOf(value: unknown): Parsed<readonly AssistantDocumentInput[]> {
  if (!Array.isArray(value) || value.length > MAX_ASSISTANT_DOCUMENTS) {
    return bad(`The documents must be a list of at most ${MAX_ASSISTANT_DOCUMENTS}.`);
  }
  const documents: AssistantDocumentInput[] = [];
  for (const item of value) {
    const path = field(item, 'path');
    const name = field(item, 'name');
    const text = field(item, 'text');
    if (typeof path === 'string' && path !== '' && name === undefined && text === undefined) {
      documents.push({ path });
    } else if (
      typeof name === 'string' &&
      name !== '' &&
      name.length <= 200 &&
      typeof text === 'string' &&
      path === undefined
    ) {
      documents.push({ name, text });
    } else {
      return bad('A document needs a path, or a name and its text.');
    }
  }
  return { ok: true, value: documents };
}

export function startRequestOf(body: unknown): Parsed<StartAssistantRequest> {
  const profile = field(body, 'profile');
  const includePack = field(body, 'includePack');
  const confirmed = field(body, 'confirmed');
  const model = field(body, 'model');
  if (typeof profile !== 'string' || profile === '' || profile.length > 128) {
    return bad('The request names no profile.');
  }
  if (model !== undefined && (typeof model !== 'string' || model === '' || model.length > 128)) {
    return bad('A model is a short name.');
  }
  if (typeof includePack !== 'boolean' || typeof confirmed !== 'boolean') {
    return bad('The request needs includePack and confirmed as true or false.');
  }
  const documents = documentsOf(field(body, 'documents') ?? []);
  return documents.ok
    ? {
        ok: true,
        value: {
          profile,
          includePack,
          confirmed,
          documents: documents.value,
          ...(model === undefined ? {} : { model }),
        },
      }
    : documents;
}

export function contextRequestOf(body: unknown): Parsed<AssistantContextRequest> {
  const includePack = field(body, 'includePack');
  const confirmed = field(body, 'confirmed');
  if (typeof includePack !== 'boolean' || typeof confirmed !== 'boolean') {
    return bad('The request needs includePack and confirmed as true or false.');
  }
  const documents = documentsOf(field(body, 'documents') ?? []);
  return documents.ok
    ? { ok: true, value: { includePack, confirmed, documents: documents.value } }
    : documents;
}

function draftOf(body: unknown): string | undefined {
  const text = field(body, 'text');
  return typeof text === 'string' ? text : undefined;
}

export function messageRequestOf(body: unknown): Parsed<AssistantMessageRequest> {
  const message = field(body, 'message');
  const text = draftOf(body);
  if (typeof message !== 'string' || message.trim() === '' || message.length > MAX_ASSISTANT_MESSAGE_CHARS) {
    return bad('The request carries no message, or a message that is too long.');
  }
  return text === undefined
    ? bad('The request carries no draft text.')
    : { ok: true, value: { message, text } };
}

export function answerRequestOf(body: unknown): Parsed<AssistantAnswerRequest> {
  const questionId = field(body, 'questionId');
  const answer = field(body, 'answer');
  const text = draftOf(body);
  if (typeof questionId !== 'string' || questionId === '' || questionId.length > 32) {
    return bad('The request names no question.');
  }
  if (typeof answer !== 'string' || answer.trim() === '' || answer.length > MAX_ASSISTANT_MESSAGE_CHARS) {
    return bad('The request carries no answer, or an answer that is too long.');
  }
  return text === undefined
    ? bad('The request carries no draft text.')
    : { ok: true, value: { questionId, answer, text } };
}

function indexesOf(value: unknown): readonly number[] | undefined {
  if (!Array.isArray(value) || value.length > MAX_ASSISTANT_INDEXES) {
    return undefined;
  }
  return value.every((n) => typeof n === 'number' && Number.isSafeInteger(n))
    ? (value as number[])
    : undefined;
}

export function acceptRequestOf(body: unknown): Parsed<AssistantAcceptRequest> {
  const proposalId = field(body, 'proposalId');
  const text = draftOf(body);
  const indexes = indexesOf(field(body, 'indexes'));
  const high = indexesOf(field(body, 'acceptedHighImpact') ?? []);
  if (typeof proposalId !== 'string' || proposalId === '' || proposalId.length > 32) {
    return bad('The request names no proposal.');
  }
  if (text === undefined || indexes === undefined || high === undefined) {
    return bad('The request needs the draft text, indexes and acceptedHighImpact.');
  }
  return { ok: true, value: { proposalId, text, indexes, acceptedHighImpact: high } };
}

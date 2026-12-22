import type {
  AssistantAcceptRequest,
  AssistantAcceptResponse,
  AssistantAnswerRequest,
  AssistantContextRequest,
  AssistantContextResponse,
  AssistantDisclosure,
  AssistantMessageRequest,
  AssistantPackResponse,
  AssistantProfilesResponse,
  AssistantReply,
  AssistantTurnResponse,
  DetectedModel,
  ImpactReason,
  ProposedEdit,
  StartAssistantRequest,
  StartAssistantResponse,
  UnavailableModel,
  WorkflowEdit,
  WorkflowProblem,
} from '@indaba/core';
import { ApiFailure } from './client.js';

/**
 * The resources of the workflow assistant (specs/workflow-assistant, AC-19), as the page calls them. The answers are read
 * as untrusted data: anything that is not the shape the contract says is a failure of the server, never a half-shown
 * reply. A refusal of the server (a missing confirmation, an unknown session) is an answer with its own sentence.
 */
export type Outcome<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly code: string; readonly message: string };

export interface AssistantApi {
  /** `undefined` when this server has no assistant. */
  profiles(): Promise<AssistantProfilesResponse | undefined>;
  pack(): Promise<AssistantPackResponse>;
  start(request: StartAssistantRequest): Promise<Outcome<StartAssistantResponse>>;
  setContext(sessionId: string, request: AssistantContextRequest): Promise<Outcome<AssistantContextResponse>>;
  message(
    sessionId: string,
    request: AssistantMessageRequest,
    signal?: AbortSignal,
  ): Promise<Outcome<AssistantTurnResponse>>;
  answer(
    sessionId: string,
    request: AssistantAnswerRequest,
    signal?: AbortSignal,
  ): Promise<Outcome<AssistantTurnResponse>>;
  accept(sessionId: string, request: AssistantAcceptRequest): Promise<Outcome<AssistantAcceptResponse>>;
  cancel(sessionId: string): Promise<void>;
  forget(sessionId: string): Promise<void>;
}

export interface AssistantApiOptions {
  readonly token: string;
  readonly fetch: typeof fetch;
}

const API = '/api/v1/assistant';
const REASONS: readonly ImpactReason[] = [
  'permissions',
  'mcp',
  'shell_command',
  'runner',
  'guard_changed',
  'arbiter',
  'isolation',
  'gate_approves',
];

type Rec = Readonly<Record<string, unknown>>;
const isRecord = (value: unknown): value is Rec =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isText = (value: unknown): value is string => typeof value === 'string';
const isCount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
const texts = (value: unknown): value is readonly string[] => Array.isArray(value) && value.every(isText);

const unreadable = (): ApiFailure =>
  new ApiFailure({ kind: 'server', message: 'The server sent an assistant answer this page cannot read.' });

function problemsOf(value: unknown): readonly WorkflowProblem[] {
  if (!Array.isArray(value)) {
    throw unreadable();
  }
  return value.map((p): WorkflowProblem => {
    if (!isRecord(p) || !isText(p['message']) || !isText(p['path'])) {
      throw unreadable();
    }
    const { line, column } = p;
    return isCount(line) && isCount(column)
      ? { message: p['message'], path: p['path'], line, column }
      : { message: p['message'], path: p['path'] };
  });
}

/** The reply as the contract has it: the shape is checked, the content is shown as text and never as markup. */
function replyOf(value: unknown): AssistantReply {
  if (!isRecord(value)) {
    throw unreadable();
  }
  switch (value['kind']) {
    case 'explanation':
      if (isText(value['text'])) return { kind: 'explanation', text: value['text'] };
      break;
    case 'refusal':
      if (isText(value['reason'])) return { kind: 'refusal', reason: value['reason'] };
      break;
    case 'question': {
      const q = value['question'];
      if (isRecord(q) && isText(q['id']) && isText(q['title']) && isRecord(q['question'])) {
        const s = q['question'];
        const options = Array.isArray(s['options']) ? s['options'] : [];
        return {
          kind: 'question',
          question: {
            id: q['id'],
            title: q['title'],
            question: {
              context: isText(s['context']) ? s['context'] : undefined,
              options: options.flatMap((o) =>
                isRecord(o) && isText(o['id']) && isText(o['text']) && isText(o['consequence'])
                  ? [{ id: o['id'], text: o['text'], consequence: o['consequence'] }]
                  : [],
              ),
              recommend: isText(s['recommend']) ? s['recommend'] : undefined,
              otherwise: isText(s['otherwise']) ? s['otherwise'] : undefined,
              repeated: [],
            },
          },
        };
      }
      break;
    }
    case 'proposal':
      if (isText(value['summary']) && Array.isArray(value['edits'])) {
        const edits = value['edits'];
        if (edits.every((e) => isRecord(e) && isText(e['op']) && isText(e['reason']))) {
          return { kind: 'proposal', summary: value['summary'], edits: edits as ProposedEdit[] };
        }
      }
      break;
    default:
      break;
  }
  throw unreadable();
}

function turnOf(body: unknown): AssistantTurnResponse {
  if (!isRecord(body) || !isRecord(body['usage'])) {
    throw unreadable();
  }
  const usage = body['usage'];
  const impact = body['impact'];
  const guards = body['guards'];
  return {
    reply: replyOf(body['reply']),
    ...(isText(body['proposalId']) ? { proposalId: body['proposalId'] } : {}),
    ...(body['validation'] === undefined ? {} : { validation: problemsOf(body['validation']) }),
    ...(Array.isArray(impact)
      ? {
          impact: impact.map((i) => {
            if (!isRecord(i) || !isCount(i['index']) || !Array.isArray(i['reasons'])) throw unreadable();
            return {
              index: i['index'],
              reasons: i['reasons'].filter((r): r is ImpactReason => REASONS.includes(r as ImpactReason)),
            };
          }),
        }
      : {}),
    ...(Array.isArray(guards)
      ? {
          guards: guards.map((g) => {
            if (
              !isRecord(g) ||
              !isCount(g['index']) ||
              !isText(g['type']) ||
              typeof g['known'] !== 'boolean' ||
              !isText(g['checks']) ||
              !isText(g['doesNotCheck'])
            )
              throw unreadable();
            return {
              index: g['index'],
              type: g['type'],
              known: g['known'],
              checks: g['checks'],
              doesNotCheck: g['doesNotCheck'],
            };
          }),
        }
      : {}),
    usage: {
      ...(isCount(usage['tokens']) ? { tokens: usage['tokens'] } : {}),
      ...(typeof usage['costUsd'] === 'number' && Number.isFinite(usage['costUsd']) && usage['costUsd'] >= 0
        ? { costUsd: usage['costUsd'] }
        : {}),
    },
  };
}

function disclosureOf(value: unknown): AssistantDisclosure {
  if (
    !isRecord(value) ||
    !isText(value['profile']) ||
    !isText(value['where']) ||
    !isCount(value['packChars']) ||
    !Array.isArray(value['documents'])
  ) {
    throw unreadable();
  }
  return {
    profile: value['profile'],
    where: value['where'],
    packChars: value['packChars'],
    documents: value['documents'].map((d) => {
      if (!isRecord(d) || !isText(d['name']) || !isCount(d['chars'])) throw unreadable();
      return { name: d['name'], chars: d['chars'] };
    }),
  };
}

function editsOf(value: unknown): readonly WorkflowEdit[] {
  if (!Array.isArray(value) || !value.every((e) => isRecord(e) && isText(e['op']))) {
    throw unreadable();
  }
  return value as WorkflowEdit[];
}

/**
 * The ids of the steps that the `addStep` edits of a proposal add, in the order given and each once. The canvas marks
 * them as new while the proposal is pending (specs/graph-view-controls, AC-14); an id that the draft already has is
 * left out by the caller, which knows the draft.
 */
export function proposedStepIds(edits: readonly WorkflowEdit[]): ReadonlySet<string> {
  const ids = new Set<string>();
  for (const edit of edits) {
    if (edit.op === 'addStep') {
      const id = edit.step['id'];
      if (typeof id === 'string' && id !== '') {
        ids.add(id);
      }
    }
  }
  return ids;
}

export function createAssistantApi(options: AssistantApiOptions): AssistantApi {
  const call = async (
    method: 'GET' | 'POST' | 'PUT' | 'DELETE',
    path: string,
    body?: unknown,
    signal?: AbortSignal,
  ): Promise<{ readonly status: number; readonly body: unknown }> => {
    let response: Response;
    try {
      response = await options.fetch(`${API}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${options.token}`,
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        ...(signal === undefined ? {} : { signal }),
      });
    } catch {
      throw new ApiFailure({ kind: 'unreachable' });
    }
    if (response.status === 401) {
      throw new ApiFailure({ kind: 'unauthorized' });
    }
    let parsed: unknown;
    try {
      parsed = await response.json();
    } catch {
      parsed = undefined;
    }
    return { status: response.status, body: parsed };
  };

  const outcome = <T>(
    answer: { readonly status: number; readonly body: unknown },
    ok: (body: unknown) => T,
  ): Outcome<T> => {
    if (answer.status >= 200 && answer.status < 300) {
      return { ok: true, value: ok(answer.body) };
    }
    const b = answer.body;
    return isRecord(b) && isText(b['code']) && isText(b['message'])
      ? { ok: false, code: b['code'], message: b['message'] }
      : { ok: false, code: 'server', message: `The server answered ${answer.status}.` };
  };

  const session = (id: string): string => `/sessions/${encodeURIComponent(id)}`;

  const listOf = <T>(value: unknown, read: (item: unknown) => T): T[] => {
    if (!Array.isArray(value)) throw unreadable();
    return value.map(read);
  };

  /** A detected model that does not say where the content goes is as unusable as such a profile (AC-14). */
  const detectedOf = (d: unknown): DetectedModel => {
    if (
      !isRecord(d) ||
      !isText(d['id']) ||
      !isText(d['label']) ||
      !isText(d['runner']) ||
      !isText(d['where']) ||
      typeof d['needsModel'] !== 'boolean' ||
      (d['kind'] !== 'agent' && d['kind'] !== 'service')
    )
      throw unreadable();
    return {
      id: d['id'],
      label: d['label'],
      kind: d['kind'],
      runner: d['runner'],
      where: d['where'],
      needsModel: d['needsModel'],
      ...(isText(d['model']) ? { model: d['model'] } : {}),
    };
  };

  const unavailableOf = (u: unknown): UnavailableModel => {
    if (!isRecord(u) || !isText(u['label']) || !isText(u['reason'])) throw unreadable();
    return { label: u['label'], reason: u['reason'] };
  };

  return {
    async profiles() {
      const answer = await call('GET', '/profiles');
      if (answer.status === 404) {
        return undefined;
      }
      const b = answer.body;
      if (answer.status !== 200 || !isRecord(b) || !Array.isArray(b['profiles']) || !texts(b['problems'])) {
        throw unreadable();
      }
      return {
        profiles: b['profiles'].map((p) => {
          if (
            !isRecord(p) ||
            !isText(p['name']) ||
            !isText(p['runner']) ||
            !isText(p['where']) ||
            (p['kind'] !== 'agent' && p['kind'] !== 'service')
          )
            throw unreadable();
          return {
            name: p['name'],
            kind: p['kind'],
            runner: p['runner'],
            where: p['where'],
            ...(isText(p['model']) ? { model: p['model'] } : {}),
          };
        }),
        problems: b['problems'],
        ...(b['detected'] === undefined ? {} : { detected: listOf(b['detected'], detectedOf) }),
        ...(b['unavailable'] === undefined ? {} : { unavailable: listOf(b['unavailable'], unavailableOf) }),
      };
    },

    async pack() {
      const answer = await call('GET', '/pack');
      const b = answer.body;
      if (
        answer.status !== 200 ||
        !isRecord(b) ||
        !isText(b['text']) ||
        !isCount(b['chars']) ||
        !texts(b['parts']) ||
        !texts(b['omitted'])
      ) {
        throw unreadable();
      }
      return { text: b['text'], chars: b['chars'], parts: b['parts'], omitted: b['omitted'] };
    },

    async start(request) {
      const answer = await call('POST', '/sessions', request);
      return outcome(answer, (b) => {
        if (!isRecord(b) || !isText(b['sessionId'])) throw unreadable();
        return { sessionId: b['sessionId'], disclosure: disclosureOf(b['disclosure']) };
      });
    },

    async setContext(id, request) {
      return outcome(await call('PUT', `${session(id)}/context`, request), (b) => {
        if (!isRecord(b)) throw unreadable();
        return { disclosure: disclosureOf(b['disclosure']) };
      });
    },

    async message(id, request, signal) {
      return outcome(await call('POST', `${session(id)}/messages`, request, signal), turnOf);
    },

    async answer(id, request, signal) {
      return outcome(await call('POST', `${session(id)}/answers`, request, signal), turnOf);
    },

    async accept(id, request) {
      return outcome(await call('POST', `${session(id)}/accept`, request), (b) => {
        if (!isRecord(b) || !isRecord(b['counts'])) throw unreadable();
        const c = b['counts'];
        if (!isCount(c['proposed']) || !isCount(c['accepted']) || !isCount(c['highImpactAccepted']))
          throw unreadable();
        return {
          edits: editsOf(b['edits']),
          counts: {
            proposed: c['proposed'],
            accepted: c['accepted'],
            highImpactAccepted: c['highImpactAccepted'],
          },
        };
      });
    },

    async cancel(id) {
      await call('POST', `${session(id)}/cancel`, {});
    },

    async forget(id) {
      await call('DELETE', session(id));
    },
  };
}

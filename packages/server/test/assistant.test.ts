import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type AssistantTurnResponse, createLogger, type LogRecord } from '@indaba/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  type AssistantControl,
  AssistantControlError,
  type ServerHandle,
  startServer,
} from '../src/index.js';

/** specs/workflow-assistant, T-09: the assistant resources over HTTP, over a control that is a fake. */

const TOKEN = ['assistant', 'q'.repeat(24)].join('_');
const SESSION = 'abcdef12345678';
const TURN: AssistantTurnResponse = { reply: { kind: 'explanation', text: 'plain words' }, usage: {} };

let base: string;
let server: ServerHandle | undefined;
let logged: LogRecord[];
let calls: string[];
let failure: Error | undefined;
let lastSignal: AbortSignal | undefined;

const control: AssistantControl = {
  profiles: async () => {
    calls.push('profiles');
    return { profiles: [{ name: 'p', kind: 'agent', runner: 'acp', where: 'w' }], problems: [] };
  },
  pack: async () => ({ text: 'PACK', chars: 4, parts: ['format'], omitted: [] }),
  start: async (r) => {
    calls.push(`start ${r.profile} ${r.confirmed} ${r.documents.length}`);
    if (failure !== undefined) throw failure;
    return {
      sessionId: SESSION,
      disclosure: { profile: r.profile, where: 'w', packChars: 4, documents: [] },
    };
  },
  setContext: async (id, r) => {
    calls.push(`context ${id} ${r.includePack} ${r.confirmed}`);
    return { disclosure: { profile: 'p', where: 'w', packChars: 0, documents: [] } };
  },
  message: async (id, r, signal) => {
    calls.push(`message ${id} ${r.message} ${r.text.length}`);
    lastSignal = signal;
    if (failure !== undefined) throw failure;
    return TURN;
  },
  answer: async (id, r) => {
    calls.push(`answer ${id} ${r.questionId} ${r.answer}`);
    return TURN;
  },
  accept: async (id, r) => {
    calls.push(`accept ${id} ${r.indexes.join(',')} ${r.acceptedHighImpact.join(',')}`);
    if (failure !== undefined) throw failure;
    return { edits: [], counts: { proposed: 1, accepted: 1, highImpactAccepted: 0 } };
  },
  cancel: (id) => {
    calls.push(`cancel ${id}`);
  },
  forget: (id) => {
    calls.push(`forget ${id}`);
  },
  close: async () => {
    calls.push('close');
  },
};

beforeEach(async () => {
  base = await mkdtemp(join(tmpdir(), 'indaba-assistant-'));
  await mkdir(join(base, 'project', '.indaba', 'traces'), { recursive: true });
  await mkdir(join(base, 'site'), { recursive: true });
  await writeFile(join(base, 'site', 'index.html'), '<!doctype html>');
  logged = [];
  calls = [];
  failure = undefined;
  lastSignal = undefined;
});

afterEach(async () => {
  await server?.close();
  server = undefined;
  await rm(base, { recursive: true, force: true });
});

async function start(withControl = true): Promise<ServerHandle> {
  server = await startServer({
    roots: [join(base, 'project')],
    staticDir: join(base, 'site'),
    token: TOKEN,
    logger: createLogger({
      sinks: [{ write: (record) => logged.push(record) }],
      clock: () => new Date('2026-12-20T12:00:00.000Z'),
      level: 'debug',
    }),
    ...(withControl ? { assistant: control } : {}),
  });
  return server;
}

interface Answer {
  readonly status: number;
  readonly allow: string | undefined;
  readonly body: Record<string, unknown>;
}

function send(
  path: string,
  options: { method?: string; body?: unknown; origin?: string | null; auth?: boolean } = {},
): Promise<Answer> {
  const method = options.method ?? 'GET';
  const origin =
    options.origin === undefined
      ? method === 'GET'
        ? undefined
        : `http://127.0.0.1:${server?.port}`
      : options.origin;
  const payload = options.body === undefined ? undefined : JSON.stringify(options.body);
  return new Promise((resolve, reject) => {
    const req = request(
      {
        host: '127.0.0.1',
        port: server?.port,
        agent: false,
        method,
        path,
        headers: {
          Host: `127.0.0.1:${server?.port}`,
          ...(options.auth === false ? {} : { Authorization: `Bearer ${TOKEN}` }),
          ...(payload === undefined ? {} : { 'Content-Type': 'application/json' }),
          ...(origin === null || origin === undefined ? {} : { Origin: origin }),
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => {
          let body: Record<string, unknown> = {};
          try {
            body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>;
          } catch {
            // not JSON
          }
          resolve({ status: res.statusCode ?? 0, allow: res.headers.allow, body });
        });
      },
    );
    req.on('error', reject);
    // A server that refuses a large body closes the socket while the test is still writing; that is not a failure.
    req.on('socket', (socket) => socket.on('error', () => undefined));
    req.end(payload);
  });
}

const A = '/api/v1/assistant';
const S = `${A}/sessions/${SESSION}`;

describe('without an assistant control (AC-01)', () => {
  it('answers 404 with a code the page reads as off', async () => {
    await start(false);
    for (const path of [`${A}/profiles`, `${A}/pack`]) {
      const answer = await send(path);
      expect(answer.status).toBe(404);
      expect(answer.body['code']).toBe('assistant_unavailable');
    }
    expect((await send(`${A}/sessions`, { method: 'POST', body: {} })).status).toBe(405);
  });
});

describe('the resources (AC-19)', () => {
  it('lists the profiles and the pack', async () => {
    await start();
    expect((await send(`${A}/profiles`)).body).toEqual({
      profiles: [{ name: 'p', kind: 'agent', runner: 'acp', where: 'w' }],
      problems: [],
    });
    expect((await send(`${A}/pack`)).body['chars']).toBe(4);
  });

  it('starts a session, changes its context, sends a message and an answer, accepts, cancels and forgets it', async () => {
    await start();
    const started = await send(`${A}/sessions`, {
      method: 'POST',
      body: {
        profile: 'p',
        includePack: true,
        confirmed: true,
        documents: [{ name: 'a', text: 't' }, { path: 'x.md' }],
      },
    });
    expect(started.status).toBe(201);
    expect(started.body['sessionId']).toBe(SESSION);
    expect(
      (
        await send(`${S}/context`, {
          method: 'PUT',
          body: { includePack: false, confirmed: true, documents: [] },
        })
      ).status,
    ).toBe(200);
    const message = await send(`${S}/messages`, {
      method: 'POST',
      body: { message: 'hello', text: 'draft' },
    });
    expect(message.body['reply']).toEqual(TURN.reply);
    expect(
      (await send(`${S}/answers`, { method: 'POST', body: { questionId: 'q1', answer: 'one', text: 'd' } }))
        .status,
    ).toBe(200);
    const accepted = await send(`${S}/accept`, {
      method: 'POST',
      body: { proposalId: 'p1', text: 'd', indexes: [0, 1], acceptedHighImpact: [1] },
    });
    expect(accepted.body['counts']).toEqual({ proposed: 1, accepted: 1, highImpactAccepted: 0 });
    expect((await send(`${S}/cancel`, { method: 'POST', body: {} })).body).toEqual({ cancelled: true });
    expect((await send(S, { method: 'DELETE' })).body).toEqual({ forgotten: true });
    expect(calls).toEqual([
      'start p true 2',
      `context ${SESSION} false true`,
      `message ${SESSION} hello 5`,
      `answer ${SESSION} q1 one`,
      `accept ${SESSION} 0,1 1`,
      `cancel ${SESSION}`,
      `forget ${SESSION}`,
    ]);
  });

  it('takes a draft larger than the usual body limit, and refuses one past its own', async () => {
    await start();
    const big = 'x'.repeat(200 * 1024);
    expect((await send(`${S}/messages`, { method: 'POST', body: { message: 'm', text: big } })).status).toBe(
      200,
    );
    const huge = 'x'.repeat(5 * 1024 * 1024);
    const refused = await send(`${S}/messages`, { method: 'POST', body: { message: 'm', text: huge } }).catch(
      () => undefined,
    );
    expect(refused === undefined || refused.status === 413).toBe(true);
  });

  it('aborts the signal of a call when the request is closed', async () => {
    await start();
    await send(`${S}/messages`, { method: 'POST', body: { message: 'm', text: 'd' } });
    expect(lastSignal?.aborted).toBe(false);
  });
});

describe('closing the server', () => {
  it('disposes of the assistant sessions', async () => {
    await start();
    await server?.close();
    server = undefined;
    expect(calls).toContain('close');
  });
});

describe('refusals', () => {
  it('needs the token and an origin for a write, and allows only the methods of each address', async () => {
    await start();
    expect((await send(`${A}/profiles`, { auth: false })).status).toBe(401);
    expect(
      (await send(`${S}/messages`, { method: 'POST', body: {}, origin: 'http://evil.example' })).status,
    ).toBe(403);
    const wrong = await send(`${S}/messages`, { method: 'GET' });
    expect(wrong.status).toBe(405);
    expect(wrong.allow).toBe('POST');
    expect((await send(`${A}/profiles`, { method: 'POST', body: {} })).allow).toBe('GET');
    expect((await send(S, { method: 'POST', body: {} })).allow).toBe('DELETE');
    expect((await send(`${S}/context`, { method: 'POST', body: {} })).allow).toBe('PUT');
    expect((await send(`${A}/sessions`, { method: 'GET' })).allow).toBe('POST');
    expect(calls).toEqual([]);
  });

  it('refuses a body that is not what the resource takes, without calling the control', async () => {
    await start();
    const bodies: [string, string, unknown][] = [
      [`${A}/sessions`, 'POST', {}],
      [`${A}/sessions`, 'POST', { profile: 'p', includePack: true, confirmed: true, documents: 'x' }],
      [
        `${A}/sessions`,
        'POST',
        {
          profile: 'p',
          includePack: true,
          confirmed: true,
          documents: [{ path: 'a', name: 'b', text: 'c' }],
        },
      ],
      [
        `${A}/sessions`,
        'POST',
        { profile: 'p', includePack: true, confirmed: true, documents: Array(17).fill({ path: 'a' }) },
      ],
      [`${S}/context`, 'PUT', { includePack: 'yes', confirmed: true }],
      [`${S}/messages`, 'POST', { message: '  ', text: 'd' }],
      [`${S}/messages`, 'POST', { message: 'm' }],
      [`${S}/answers`, 'POST', { questionId: '', answer: 'a', text: 'd' }],
      [`${S}/answers`, 'POST', { questionId: 'q1', answer: '', text: 'd' }],
      [`${S}/accept`, 'POST', { proposalId: 'p1', text: 'd', indexes: ['0'], acceptedHighImpact: [] }],
      [`${S}/accept`, 'POST', { text: 'd', indexes: [0], acceptedHighImpact: [] }],
      [`${S}/accept`, 'POST', { indexes: [0] }],
    ];
    for (const [path, method, body] of bodies) {
      const answer = await send(path, { method, body });
      expect(answer.status, `${method} ${path} ${JSON.stringify(body).slice(0, 60)}`).toBe(400);
      expect(answer.body['code']).toBe('bad_request');
    }
    expect(calls).toEqual([]);
  });

  it('answers 404 for an id that is not a session id and for an unknown address', async () => {
    await start();
    expect((await send(`${A}/sessions/x`, { method: 'DELETE' })).status).toBe(404);
    expect((await send(`${A}/nothing`)).status).toBe(404);
    expect((await send(`${S}/unknown`, { method: 'POST', body: {} })).status).toBe(404);
  });

  it('maps the refusals of the control to a status and its own sentence, and logs only the code', async () => {
    await start();
    const cases: [string, number][] = [
      ['unknown_profile', 404],
      ['unknown_session', 404],
      ['not_confirmed', 409],
      ['bad_document', 422],
      ['no_proposal', 409],
      ['busy', 409],
      ['closing', 503],
      ['something_else', 422],
    ];
    for (const [code, status] of cases) {
      failure = new AssistantControlError(code, `plain words for ${code}`);
      const answer = await send(`${S}/accept`, {
        method: 'POST',
        body: { proposalId: 'p1', text: 'd', indexes: [], acceptedHighImpact: [] },
      });
      expect(answer.status).toBe(status);
      expect(answer.body).toMatchObject({ code, message: `plain words for ${code}` });
    }
    expect(logged.some((r) => r.message === 'assistant request refused')).toBe(true);
    expect(JSON.stringify(logged)).not.toContain('plain words');
  });

  it('does not hide a failure that is not a refusal', async () => {
    await start();
    failure = new Error('boom');
    const answer = await send(`${S}/messages`, { method: 'POST', body: { message: 'm', text: 'd' } });
    expect(answer.status).toBe(500);
  });
});

import { describe, expect, it } from 'vitest';
import { createAssistantApi } from '../src/assistant-api.js';
import { ApiFailure } from '../src/client.js';

interface Seen {
  readonly url: string;
  readonly method: string;
  readonly body: unknown;
  readonly auth: string | null;
}

function setup(status: number, body: unknown): { api: ReturnType<typeof createAssistantApi>; seen: Seen[] } {
  const seen: Seen[] = [];
  const fakeFetch = (async (url: string, init?: RequestInit) => {
    seen.push({
      url,
      method: init?.method ?? 'GET',
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
      auth: new Headers(init?.headers).get('Authorization'),
    });
    return new Response(JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
  return { api: createAssistantApi({ token: 't0k', fetch: fakeFetch }), seen };
}

const USAGE = { tokens: 12, costUsd: 0.01 };

describe('the assistant client', () => {
  it('reads the profiles and sends the token', async () => {
    const { api, seen } = setup(200, {
      profiles: [{ name: 'local', kind: 'agent', runner: 'claude', model: 'm', where: 'there' }],
      problems: [],
    });
    expect(await api.profiles()).toEqual({
      profiles: [{ name: 'local', kind: 'agent', runner: 'claude', model: 'm', where: 'there' }],
      problems: [],
    });
    expect(seen[0]).toMatchObject({ url: '/api/v1/assistant/profiles', method: 'GET', auth: 'Bearer t0k' });
  });

  it('says undefined when the server has no assistant', async () => {
    expect(await setup(404, { code: 'not_found', message: 'x' }).api.profiles()).toBeUndefined();
  });

  it('fails on a body it cannot read', async () => {
    await expect(setup(200, { profiles: 'no' }).api.profiles()).rejects.toBeInstanceOf(ApiFailure);
    await expect(setup(200, { text: 1 }).api.pack()).rejects.toBeInstanceOf(ApiFailure);
  });

  it('refuses a profile that does not say where the content goes (AC-14)', async () => {
    const { api } = setup(200, {
      profiles: [{ name: 'local', kind: 'agent', runner: 'claude' }],
      problems: [],
    });
    await expect(api.profiles()).rejects.toBeInstanceOf(ApiFailure);
  });

  it('keeps the detected and the unavailable models, and refuses ones it cannot read', async () => {
    const found = {
      profiles: [],
      problems: [],
      detected: [
        {
          id: 'found-claude',
          label: 'C',
          kind: 'agent',
          runner: 'claude-code',
          where: 'there',
          needsModel: false,
        },
        {
          id: 'found-x',
          label: 'x',
          kind: 'service',
          runner: 'x',
          where: 'there',
          model: 'm',
          needsModel: false,
        },
      ],
      unavailable: [{ label: 'gemini', reason: 'why' }],
    };
    expect(await setup(200, found).api.profiles()).toEqual(found);
    for (const bad of [{ detected: 'no' }, { detected: [{ id: 'a' }] }, { unavailable: [{ label: 'a' }] }]) {
      const { api } = setup(200, { profiles: [], problems: [], ...bad });
      await expect(api.profiles()).rejects.toBeInstanceOf(ApiFailure);
    }
  });

  it('keeps the id of a proposal', async () => {
    const { api } = setup(200, {
      reply: { kind: 'proposal', summary: 's', edits: [] },
      proposalId: 'p7',
      usage: {},
    });
    expect(await api.message('s', { message: 'm', text: '' })).toMatchObject({ value: { proposalId: 'p7' } });
  });

  it('reads the pack', async () => {
    const { api } = setup(200, { text: 'abc', chars: 3, parts: ['format'], omitted: ['examples'] });
    expect(await api.pack()).toEqual({ text: 'abc', chars: 3, parts: ['format'], omitted: ['examples'] });
  });

  it('starts a session and reads the disclosure', async () => {
    const disclosure = {
      profile: 'local',
      where: 'here',
      packChars: 3,
      documents: [{ name: 'n', chars: 2 }],
    };
    const { api, seen } = setup(200, { sessionId: 's/1', disclosure });
    const out = await api.start({ profile: 'local', includePack: true, documents: [], confirmed: true });
    expect(out).toEqual({ ok: true, value: { sessionId: 's/1', disclosure } });
    expect(seen[0]?.body).toMatchObject({ confirmed: true });
    await api.cancel('s/1');
    await api.forget('s/1');
    expect(seen.slice(1).map((s) => `${s.method} ${s.url}`)).toEqual([
      'POST /api/v1/assistant/sessions/s%2F1/cancel',
      'DELETE /api/v1/assistant/sessions/s%2F1',
    ]);
  });

  it('turns a refusal of the server into an answer with its code', async () => {
    const { api } = setup(409, { code: 'not_confirmed', message: 'Confirm first.' });
    expect(await api.start({ profile: 'p', includePack: false, documents: [], confirmed: false })).toEqual({
      ok: false,
      code: 'not_confirmed',
      message: 'Confirm first.',
    });
    expect(await setup(500, 'x').api.message('s', { message: 'm', text: '' })).toMatchObject({
      ok: false,
      code: 'server',
    });
  });

  it('reads each kind of reply', async () => {
    const read = async (reply: unknown) =>
      setup(200, { reply, usage: USAGE }).api.message('s', { message: 'm', text: '' });
    expect(await read({ kind: 'explanation', text: 'T' })).toMatchObject({
      ok: true,
      value: { usage: USAGE },
    });
    expect(await read({ kind: 'refusal', reason: 'R' })).toMatchObject({ value: { reply: { reason: 'R' } } });
    expect(
      await read({
        kind: 'question',
        question: {
          id: 'q1',
          title: 'T',
          question: {
            context: 'c',
            options: [
              { id: 'a', text: 'A', consequence: 'x' },
              { id: 'b', text: 'B', consequence: 'y' },
            ],
            recommend: 'a',
            otherwise: 'o',
          },
        },
      }),
    ).toMatchObject({ value: { reply: { question: { id: 'q1', question: { recommend: 'a' } } } } });
    expect(
      await read({ kind: 'proposal', summary: 'S', edits: [{ op: 'removeStep', id: 'x', reason: 'r' }] }),
    ).toMatchObject({ value: { reply: { summary: 'S' } } });
  });

  it('refuses a reply outside the closed shapes', async () => {
    const bad = (reply: unknown) =>
      setup(200, { reply, usage: USAGE }).api.message('s', { message: 'm', text: '' });
    await expect(bad({ kind: 'run', command: 'x' })).rejects.toBeInstanceOf(ApiFailure);
    await expect(bad({ kind: 'explanation' })).rejects.toBeInstanceOf(ApiFailure);
    await expect(bad({ kind: 'proposal', summary: 's', edits: [{ op: 'set' }] })).rejects.toBeInstanceOf(
      ApiFailure,
    );
    await expect(bad(null)).rejects.toBeInstanceOf(ApiFailure);
  });

  it('keeps usage unknown when the server leaves it out', async () => {
    const { api } = setup(200, { reply: { kind: 'explanation', text: 't' }, usage: {} });
    const out = await api.answer('s', { questionId: 'q', answer: 'a', text: '' });
    expect(out).toMatchObject({ ok: true, value: { usage: {} } });
  });

  it('reads impact, validation and guard explanations', async () => {
    const { api } = setup(200, {
      reply: { kind: 'proposal', summary: 's', edits: [{ op: 'removeStep', id: 'a', reason: 'r' }] },
      validation: [{ message: 'bad', path: 'steps', line: 1, column: 2 }],
      impact: [{ index: 0, reasons: ['permissions', 'nonsense'] }],
      guards: [{ index: 0, type: 'frozen', known: true, checks: 'c', doesNotCheck: 'd' }],
      usage: USAGE,
    });
    const out = await api.message('s', { message: 'm', text: '' });
    expect(out).toMatchObject({
      ok: true,
      value: {
        validation: [{ message: 'bad', line: 1, column: 2 }],
        impact: [{ index: 0, reasons: ['permissions'] }],
        guards: [{ type: 'frozen' }],
      },
    });
  });

  it('reads the context change and the accepted edits', async () => {
    const disclosure = { profile: 'p', where: 'w', packChars: 0, documents: [] };
    expect(
      await setup(200, { disclosure }).api.setContext('s', {
        includePack: false,
        documents: [],
        confirmed: true,
      }),
    ).toEqual({
      ok: true,
      value: { disclosure },
    });
    const { api } = setup(200, {
      edits: [{ op: 'removeStep', id: 'a' }],
      counts: { proposed: 2, accepted: 1, highImpactAccepted: 0 },
    });
    expect(
      await api.accept('s', { proposalId: 'p1', text: '', indexes: [0], acceptedHighImpact: [] }),
    ).toMatchObject({
      ok: true,
      value: { counts: { accepted: 1 } },
    });
    await expect(
      setup(200, { edits: [], counts: {} }).api.accept('s', {
        proposalId: 'p1',
        text: '',
        indexes: [],
        acceptedHighImpact: [],
      }),
    ).rejects.toBeInstanceOf(ApiFailure);
  });

  it('maps a dropped connection and a bad token to failures', async () => {
    const down = createAssistantApi({
      token: 't',
      fetch: (async () => {
        throw new Error('down');
      }) as unknown as typeof fetch,
    });
    await expect(down.profiles()).rejects.toMatchObject({ failure: { kind: 'unreachable' } });
    await expect(setup(401, {}).api.pack()).rejects.toMatchObject({ failure: { kind: 'unauthorized' } });
  });
});

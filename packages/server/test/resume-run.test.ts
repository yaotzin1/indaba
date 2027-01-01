import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  createLogger,
  type LogRecord,
  type ResumeOffer,
  type ResumeRunRequest,
  type RunResponse,
} from '@indaba/core';
import { type RunRecord, serializeRecord } from '@indaba/engine';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  MAX_BODY_BYTES,
  type RunControl,
  RunControlError,
  type ServerHandle,
  startServer,
} from '../src/index.js';

/** specs/resume-run, T-18: the resume resource and the offer on a run, over a run control that is a fake. */

const TOKEN = ['runs', 'w'.repeat(24)].join('_');
const RUN = 'a'.repeat(32);
const HASH = 'f'.repeat(64);
const START = 'd'.repeat(32);
const PATH = `/api/v1/runs/${RUN}/resume`;

const offer: ResumeOffer = {
  available: true,
  plan: {
    stoppingStep: 'verify',
    reused: ['build'],
    willRun: ['verify'],
    changedSteps: [],
    reusedShellSteps: [],
    rerunNeedsAcknowledgement: false,
    baseCommit: '1'.repeat(40),
    baseMovedBy: 0,
  },
};

const rootStart: Exclude<RunRecord, { type: 'unknown' }> = {
  type: 'span_started',
  at: '2027-01-02T12:00:00.000Z',
  traceId: RUN,
  spanId: 'r'.repeat(16),
  parentSpanId: undefined,
  name: 'indaba.task demo',
  attributes: { 'indaba.task.id': 'task-1', 'indaba.workflow.name': 'demo' },
};

let base: string;
let root: string;
let site: string;
let server: ServerHandle | undefined;
let logged: LogRecord[];
let asked: { runId: string; request: ResumeRunRequest }[];
let refusal: Error | undefined;

function fakeControl(extra: Partial<RunControl> = {}): RunControl {
  return {
    list: async () => ({ workflows: [], truncated: false }),
    start: async () => ({ startId: START }),
    startStatus: () => undefined,
    stop: () => undefined,
    isAlive: () => false,
    stopAll: async () => undefined,
    resumeOffer: async () => offer,
    resume: async (runId, body) => {
      asked.push({ runId, request: body });
      if (refusal !== undefined) {
        throw refusal;
      }
      return { startId: START };
    },
    ...extra,
  };
}

beforeEach(async () => {
  base = await mkdtemp(join(tmpdir(), 'indaba-resume-'));
  root = join(base, 'project');
  site = join(base, 'site');
  await mkdir(join(root, '.indaba', 'traces'), { recursive: true });
  await mkdir(site, { recursive: true });
  await writeFile(join(site, 'index.html'), '<!doctype html>');
  await writeFile(join(root, '.indaba', 'traces', `${RUN}.events.jsonl`), `${serializeRecord(rootStart)}\n`);
  logged = [];
  asked = [];
  refusal = undefined;
});

afterEach(async () => {
  await server?.close();
  server = undefined;
  await rm(base, { recursive: true, force: true });
});

async function serve(runs: RunControl | undefined = fakeControl()): Promise<void> {
  server = await startServer({
    roots: [root],
    staticDir: site,
    token: TOKEN,
    logger: createLogger({
      sinks: [{ write: (record) => logged.push(record) }],
      clock: () => new Date('2027-01-02T12:00:00.000Z'),
      level: 'debug',
    }),
    ...(runs === undefined ? {} : { runs }),
  });
}

interface SendOptions {
  readonly method?: string;
  readonly body?: string;
  readonly type?: string;
  readonly origin?: string | null;
  readonly auth?: boolean;
  readonly host?: string;
}

function send(path: string, options: SendOptions = {}): Promise<{ status: number; body: unknown }> {
  const method = options.method ?? 'GET';
  const origin =
    options.origin === undefined
      ? method === 'GET'
        ? undefined
        : `http://127.0.0.1:${server?.port}`
      : options.origin;
  return new Promise((resolve, reject) => {
    const req = request(
      {
        host: '127.0.0.1',
        port: server?.port,
        method,
        path,
        headers: {
          Host: options.host ?? `127.0.0.1:${server?.port}`,
          ...(options.auth === false ? {} : { Authorization: `Bearer ${TOKEN}` }),
          ...(options.type === undefined ? {} : { 'Content-Type': options.type }),
          ...(origin === null || origin === undefined ? {} : { Origin: origin }),
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let body: unknown = text;
          try {
            body = JSON.parse(text);
          } catch {
            // not JSON
          }
          resolve({ status: res.statusCode ?? 0, body });
        });
      },
    );
    req.on('error', reject);
    req.end(options.body);
  });
}

const post = (value: unknown, extra: SendOptions = {}, path = PATH) =>
  send(path, { method: 'POST', body: JSON.stringify(value), type: 'application/json', ...extra });

describe('POST /runs/{id}/resume (AC-31, AC-32)', () => {
  it('answers 202 with the start id and hands on the five fields of the request and nothing else', async () => {
    await serve();
    const fields = {
      step: 'verify',
      confirmedHash: HASH,
      fullAccessConfirmedHash: HASH,
      confirmed: ['account:-:codex'],
      rerunAcknowledged: true,
    };
    const answer = await post({ ...fields, path: '/etc/passwd', traceFile: '../x', flags: ['--yes'] });
    expect(answer).toEqual({ status: 202, body: { startId: START } });
    expect(asked).toEqual([{ runId: RUN, request: fields }]);
  });

  it('refuses an id or a step of the wrong shape before the control is asked', async () => {
    await serve();
    for (const id of ['A'.repeat(32), 'a'.repeat(65), 'xyz', '..%2F..']) {
      const answer = await post({ step: 'verify' }, {}, `/api/v1/runs/${id}/resume`);
      expect(answer.status).toBe(404);
    }
    for (const step of [undefined, 7, '', '../verify', 'a b', 'a.b', 'x'.repeat(257)]) {
      const answer = await post({ step });
      expect(answer).toMatchObject({ status: 400, body: { code: 'bad_request' } });
    }
    for (const body of [
      { step: 'verify', confirmedHash: 'x' },
      { step: 'verify', fullAccessConfirmedHash: 7 },
      { step: 'verify', confirmed: 'all' },
      { step: 'verify', rerunAcknowledged: 'yes' },
    ]) {
      expect(await post(body)).toMatchObject({ status: 400, body: { code: 'bad_request' } });
    }
    expect(asked).toEqual([]);
  });

  it('needs the token, this server as Host, an Origin of its own and a small JSON body', async () => {
    await serve();
    const body = { step: 'verify' };
    expect((await post(body, { auth: false })).status).toBe(401);
    expect((await post(body, { host: 'evil.example' })).status).toBeGreaterThanOrEqual(400);
    expect((await post(body, { origin: null })).status).toBe(403);
    expect((await post(body, { origin: 'https://evil.example' })).status).toBe(403);
    expect((await post(body, { type: 'text/plain' })).status).toBe(415);
    expect((await post({ step: 'x'.repeat(MAX_BODY_BYTES) })).status).toBe(413);
    expect((await send(PATH)).status).toBe(405);
    expect(asked).toEqual([]);
  });

  it('answers 404 runs_unavailable without a run control, or with one that cannot resume', async () => {
    const { resume: _resume, resumeOffer: _offer, ...older } = fakeControl();
    await serve(older);
    expect(await post({ step: 'verify' })).toMatchObject({ status: 404, body: { code: 'runs_unavailable' } });
    expect((await send(`/api/v1/runs/${RUN}`)).body).not.toHaveProperty('resume');
  });

  const use = { runners: ['shell'], commands: [], permissions: [], needsPerson: [], fullAccessSteps: [] };
  const refusals: readonly [string, Record<string, unknown> | undefined, number, object][] = [
    ['bad_request', undefined, 400, {}],
    ['run_not_found', undefined, 404, {}],
    ['workflow_not_found', undefined, 404, {}],
    ['workflow_invalid', { problems: ['steps is missing', 7] }, 422, { problems: ['steps is missing'] }],
    [
      'not_resumable',
      { refusal: { code: 'landing_missing', message: 'A landing is missing.', stepId: 'build' } },
      409,
      { refusal: { code: 'landing_missing', message: 'A landing is missing.', stepId: 'build' } },
    ],
    ['resume_in_progress', undefined, 409, {}],
    ['step_mismatch', { stoppingStep: 'verify' }, 409, { stoppingStep: 'verify' }],
    ['workflow_changed', { changes: ['Step "build" changed.'] }, 409, { changes: ['Step "build" changed.'] }],
    ['confirmation_required', { contentHash: HASH, use }, 409, { contentHash: HASH, use }],
    ['full_access_required', { contentHash: HASH, steps: [] }, 409, { contentHash: HASH, steps: [] }],
    [
      'rerun_acknowledgement_required',
      { stepId: 'verify', commands: ['npm test'] },
      409,
      { stepId: 'verify', commands: ['npm test'] },
    ],
    ['inputs_required', undefined, 409, {}],
    ['too_many_runs', undefined, 429, {}],
    ['start_failed', undefined, 500, {}],
  ];

  it.each(refusals)(
    'answers %s with its status and detail, never the control’s own text',
    async (code, detail, status, expected) => {
      await serve();
      refusal = new RunControlError(code as never, 'secret /home/a', detail);
      const answer = await post({ step: 'verify' });
      expect(answer.status).toBe(status);
      expect(answer.body).toMatchObject({ code, ...expected });
      expect(JSON.stringify(answer.body)).not.toMatch(/secret|\/home/);
    },
  );

  it('answers a fault, and no detail, for a refusal it cannot read or an error it does not know', async () => {
    await serve();
    for (const error of [
      new RunControlError('not_resumable' as never, 'secret'),
      new RunControlError('step_mismatch' as never, 'secret'),
      new RunControlError('rerun_acknowledgement_required' as never, 'secret'),
      new Error('secret'),
    ]) {
      refusal = error;
      const answer = await post({ step: 'verify' });
      expect(answer.status).toBe(500);
      expect(JSON.stringify(answer.body)).not.toContain('secret');
    }
  });
});

describe('GET /runs/{id} (AC-30)', () => {
  it('carries the offer of the run control', async () => {
    await serve();
    const answer = await send(`/api/v1/runs/${RUN}`);
    expect((answer.body as RunResponse).resume).toEqual(offer);
  });

  it('still answers the run when the offer cannot be made', async () => {
    await serve(
      fakeControl({
        resumeOffer: async () => {
          throw new Error('EACCES');
        },
      }),
    );
    const answer = await send(`/api/v1/runs/${RUN}`);
    expect(answer.status).toBe(200);
    expect(answer.body).not.toHaveProperty('resume');
    expect(logged.map((record) => record.message)).toContain('the resume offer could not be made');
  });
});

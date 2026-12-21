import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { CreateWorkflowRequest } from '@indaba/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type ServerHandle, startServer, type WorkflowStore, WorkflowStoreError } from '../src/index.js';

/** specs/assistant-goal-first: `POST /api/v1/workflows/new`, over a store that is a fake. */

const TOKEN = ['create', 'q'.repeat(24)].join('_');

let base: string;
let server: ServerHandle | undefined;
let asked: CreateWorkflowRequest[];
let refusal: Error | undefined;

const made = {
  workflow: {
    id: 'a'.repeat(32),
    name: 'n',
    path: 'n.workflow.ai.yml',
    project: 'p',
    valid: true,
    problems: [],
  },
  contentHash: 'b'.repeat(64),
  problems: [],
};

const reader: WorkflowStore = {
  read: async () => ({ ...made, text: '' }),
  save: async () => ({ contentHash: made.contentHash, problems: [] }),
  check: () => ({ problems: [] }),
};
const store: WorkflowStore = {
  ...reader,
  create: async (request) => {
    asked.push(request);
    if (refusal !== undefined) throw refusal;
    return made;
  },
};

beforeEach(async () => {
  base = await mkdtemp(join(tmpdir(), 'indaba-create-'));
  await mkdir(join(base, 'project'), { recursive: true });
  await mkdir(join(base, 'site'), { recursive: true });
  await writeFile(join(base, 'site', 'index.html'), '<!doctype html>');
  asked = [];
  refusal = undefined;
});

afterEach(async () => {
  await server?.close();
  server = undefined;
  await rm(base, { recursive: true, force: true });
});

async function post(body: unknown, workflowStore: WorkflowStore = store, method = 'POST') {
  await server?.close();
  server = await startServer({
    roots: [join(base, 'project')],
    staticDir: join(base, 'site'),
    token: TOKEN,
    workflowStore,
  });
  const origin = `http://127.0.0.1:${server.port}`;
  const response = await fetch(`${origin}/api/v1/workflows/new`, {
    method,
    headers: { Authorization: `Bearer ${TOKEN}`, Origin: origin, 'Content-Type': 'application/json' },
    ...(method === 'GET' ? {} : { body: JSON.stringify(body) }),
  });
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
}

describe('creating over HTTP', () => {
  it('passes on the name and the text only, and answers 201', async () => {
    const answer = await post({ name: 'n', text: 't', path: '/etc/x' });
    expect(answer.status).toBe(201);
    expect(answer.body).toEqual(made);
    expect(asked).toEqual([{ name: 'n', text: 't' }]);
  });

  it('refuses a body without a name or a text', async () => {
    expect((await post({ text: 't' })).status).toBe(400);
    expect((await post({ name: 'n' })).status).toBe(400);
    expect(asked).toEqual([]);
  });

  it('maps the refusals of the store', async () => {
    for (const [code, status] of [
      ['exists', 409],
      ['bad_name', 422],
      ['too_large', 413],
    ] as const) {
      refusal = new WorkflowStoreError(code, 'x');
      const answer = await post({ name: 'n', text: 't' });
      expect([answer.status, answer.body.code]).toEqual([status, code]);
    }
  });

  it('has no such resource for a store that makes no file, and takes only POST', async () => {
    expect((await post({ name: 'n', text: 't' }, reader)).status).toBe(404);
    expect((await post(undefined, store, 'GET')).status).toBe(405);
  });
});

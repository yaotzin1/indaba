import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { WorkGraphResponse, WorkGraphSummary } from '@indaba/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type ServerHandle, type ServerOptions, startServer } from '../src/index.js';

// specs/work-graph-web, AC-08 to AC-10: the graph resource.

const TOKEN = ['graph', 'v'.repeat(24)].join('_');
const ESCAPE = String.fromCharCode(27);

const graph: WorkGraphSummary = {
  version: 1,
  project: 'p',
  head: 'abc',
  shallow: false,
  stoppedAt: null,
  commitCount: 1,
  largeCommits: 0,
  grouping: {
    layout: 'packages',
    modules: 2,
    covered: 6,
    considered: 6,
    examples: [`m${ESCAPE}[31mn`, 'o'],
  },
  features: [
    { name: `a${ESCAPE}[31mb`, commits: 1, fileCount: 1, firstTime: 1, lastTime: 1, rules: { unsorted: 1 } },
  ],
  files: [{ path: `x${ESCAPE}[2J`, earlier: [`y${ESCAPE}[1m`], touches: [[0, 1]] }],
};

let base: string;
let server: ServerHandle | undefined;
let asked: string[];

beforeEach(async () => {
  base = await mkdtemp(join(tmpdir(), 'indaba-graph-'));
  await mkdir(join(base, 'site'));
  await writeFile(join(base, 'site', 'index.html'), '<!doctype html>');
  asked = [];
});

afterEach(async () => {
  await server?.close();
  server = undefined;
  await rm(base, { recursive: true, force: true });
});

async function start(provider?: ServerOptions['graph']): Promise<ServerHandle> {
  server = await startServer({
    roots: [join(base, 'first'), join(base, 'second')],
    staticDir: join(base, 'site'),
    token: TOKEN,
    ...(provider === undefined ? {} : { graph: provider }),
  });
  return server;
}

const get = (path: string, headers: Record<string, string> = {}, method = 'GET') =>
  fetch(`http://127.0.0.1:${server?.port}/api/v1${path}`, {
    method,
    headers: { authorization: `Bearer ${TOKEN}`, ...headers },
  });

const provider: ServerOptions['graph'] = async (root) => {
  asked.push(root);
  return { state: 'ok', graph };
};

describe('GET /api/v1/graph', () => {
  it('answers for a root by its index, names folders only, and cleans every name', async () => {
    await start(provider);
    const response = await get('/graph?root=1');
    expect(response.status).toBe(200);
    const body = (await response.json()) as WorkGraphResponse;
    expect(body.root).toBe(1);
    expect(body.roots).toEqual(['first', 'second']);
    expect(asked).toEqual([join(base, 'second')]);
    expect(JSON.stringify(body)).not.toContain('\\u001b');
    expect(body.graph?.files[0]?.path).toBe('x');
    expect(body.graph?.grouping).toEqual({ ...graph.grouping, examples: ['mn', 'o'] });
  });

  it('answers 304 while the head is the same', async () => {
    await start(provider);
    const tag = (await get('/graph')).headers.get('etag') ?? '';
    expect((await get('/graph', { 'if-none-match': tag })).status).toBe(304);
  });

  it('shares one read between requests that arrive together', async () => {
    let release = () => {};
    const gate = new Promise<void>((done) => {
      release = done;
    });
    await start(async (root) => {
      asked.push(root);
      await gate;
      return { state: 'not_git_repository' };
    });
    const both = [get('/graph'), get('/graph')];
    await new Promise((done) => setTimeout(done, 100));
    release();
    const [first] = await Promise.all(both);
    expect(asked).toHaveLength(1);
    expect(await first?.json()).toEqual({ root: 0, roots: ['first', 'second'], state: 'not_git_repository' });
  });

  it('refuses without the token, an unknown root, another method and a server with no provider', async () => {
    await start(provider);
    expect((await get('/graph', { authorization: 'Bearer no' })).status).toBe(401);
    for (const query of ['?root=2', '?root=-1', '?root=a', '?root=1.5']) {
      expect((await get(`/graph${query}`)).status).toBe(404);
    }
    expect((await get('/graph', { origin: `http://127.0.0.1:${server?.port}` }, 'POST')).status).not.toBe(
      200,
    );
    await server?.close();
    await start();
    expect((await get('/graph')).status).toBe(404);
    expect(asked).toEqual([]);
  });
});

describe('names that cleaning makes alike', () => {
  it('stay apart, because they are the ids of the picture', async () => {
    const twice: WorkGraphSummary = {
      ...graph,
      files: [
        { path: 'a.md', touches: [[0, 1]] },
        { path: `a.md${ESCAPE}[0m`, touches: [[0, 1]] },
      ],
    };
    await start(async () => ({ state: 'ok', graph: twice }));
    const body = (await (await get('/graph')).json()) as WorkGraphResponse;
    expect(body.graph?.files.map((file) => file.path)).toEqual(['a.md', 'a.md (2)']);
  });
});

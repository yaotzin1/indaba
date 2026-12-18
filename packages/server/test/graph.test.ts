import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  DEFAULT_WORK_SETTINGS,
  MAX_WORK_SETTINGS_BYTES,
  type WorkGraphResponse,
  type WorkGraphSummary,
  type WorkSettings,
} from '@indaba/core';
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
    mode: 'auto',
    shared: 'one',
    choices: [{ mode: 'auto', count: 2, examples: [`c${ESCAPE}[31md`] }],
    layout: 'packages',
    modules: 2,
    covered: 6,
    considered: 6,
    examples: [`m${ESCAPE}[31mn`, 'o'],
  },
  unsortedCommits: [{ id: 'a'.repeat(40), time: 1, subject: `s${ESCAPE}[2Jt` }],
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
    expect(body.graph?.grouping).toEqual({
      ...graph.grouping,
      examples: ['mn', 'o'],
      choices: [{ mode: 'auto', count: 2, examples: ['cd'] }],
    });
    expect(body.graph?.unsortedCommits[0]?.subject).toBe('st');
    expect(body.settings).toEqual(DEFAULT_WORK_SETTINGS);
    expect(body.settingsState).toBe('none');
  });

  it('answers 304 while the whole answer is the same', async () => {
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
    expect(await first?.json()).toEqual({
      root: 0,
      roots: ['first', 'second'],
      state: 'not_git_repository',
      settings: DEFAULT_WORK_SETTINGS,
      settingsState: 'none',
    });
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

// specs/work-graph-feature-rules, AC-18: the period.
describe('GET /api/v1/graph with a period', () => {
  it('hands both days to the provider, the last one to its final second', async () => {
    const periods: unknown[] = [];
    await start(async (_, __, period) => {
      periods.push(period);
      return { state: 'ok', graph };
    });
    await get('/graph');
    await get('/graph?since=1970-01-02&until=1970-01-02');
    await get('/graph?since=1970-01-03');
    expect(periods).toEqual([{}, { since: 86_400, until: 172_799 }, { since: 172_800 }]);
  });

  it('refuses a text that is no day and days in the wrong order', async () => {
    await start(provider);
    for (const query of ['since=yesterday', 'until=2026-02-30', 'since=2026-02-02&until=2026-02-01']) {
      const response = await get(`/graph?${query}`);
      expect(response.status).toBe(422);
      expect(await response.json()).toMatchObject({ code: 'invalid_period' });
    }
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

// specs/work-graph-feature-rules, AC-08 and AC-09: saving the grouping.
describe('PUT /api/v1/graph/settings', () => {
  const chosen: WorkSettings = {
    version: 1,
    grouping: 'folders',
    shared: 'each',
    assignments: [{ kind: 'folder', target: 'src/a', feature: 'login' }],
  };

  async function startSaving(written: 'saved' | 'unsaved' | 'not_git_repository') {
    const writes: [string, WorkSettings][] = [];
    const used: WorkSettings[] = [];
    const answers = { written };
    server = await startServer({
      roots: [join(base, 'first'), join(base, 'second')],
      staticDir: join(base, 'site'),
      token: TOKEN,
      graph: async (_, settings) => {
        used.push(settings);
        return { state: 'ok', graph };
      },
      graphSettings: {
        read: async () => ({ settings: DEFAULT_WORK_SETTINGS, state: 'unreadable' }),
        write: async (root, settings) => {
          writes.push([root, settings]);
          return answers.written;
        },
      },
    });
    return { writes, used, answers };
  }

  const put = (body: string, query = '', headers: Record<string, string> = {}) =>
    fetch(`http://127.0.0.1:${server?.port}/api/v1/graph/settings${query}`, {
      method: 'PUT',
      headers: {
        authorization: `Bearer ${TOKEN}`,
        'content-type': 'application/json',
        origin: `http://127.0.0.1:${server?.port}`,
        ...headers,
      },
      body,
    });

  const answered = async (query = '') => (await (await get(`/graph${query}`)).json()) as WorkGraphResponse;

  it('writes the settings of the root named, and builds the graph with what is saved', async () => {
    const { writes, used } = await startSaving('saved');
    expect((await answered()).settingsState).toBe('unreadable');
    const response = await put(JSON.stringify(chosen), '?root=1');
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ settingsState: 'saved' });
    expect(writes).toEqual([[join(base, 'second'), chosen]]);
    expect(used).toEqual([DEFAULT_WORK_SETTINGS]);
  });

  it('keeps settings that could not be written, until a later write succeeds', async () => {
    const { used, answers } = await startSaving('unsaved');
    const before = (await get('/graph')).headers.get('etag') ?? '';
    expect(await (await put(JSON.stringify(chosen))).json()).toEqual({ settingsState: 'unsaved' });
    const after = await get('/graph', { 'if-none-match': before });
    expect(after.status).toBe(200);
    expect(await after.json()).toMatchObject({ settings: chosen, settingsState: 'unsaved' });
    expect(used.at(-1)).toEqual(chosen);
    // Another root is not affected.
    expect((await answered('?root=1')).settingsState).toBe('unreadable');
    answers.written = 'saved';
    await put(JSON.stringify(chosen));
    expect((await answered()).settingsState).toBe('unreadable');
  });

  it('refuses what it cannot take, and writes nothing', async () => {
    const { writes } = await startSaving('saved');
    const good = JSON.stringify(chosen);
    expect((await put(good, '?root=2')).status).toBe(404);
    expect((await put(good, '', { 'content-type': 'text/plain' })).status).toBe(415);
    expect((await put(' '.repeat(MAX_WORK_SETTINGS_BYTES + 1))).status).toBe(413);
    expect((await put('{')).status).toBe(400);
    expect((await put(good, '', { authorization: 'Bearer no' })).status).toBe(401);
    expect((await put(good, '', { origin: 'http://elsewhere.example' })).status).toBe(403);
    expect((await get('/graph/settings')).status).toBe(405);
    const refused = await put(JSON.stringify({ ...chosen, extra: true }));
    expect(refused.status).toBe(422);
    expect(await refused.json()).toEqual({
      code: 'invalid_settings',
      message: 'These settings are not allowed, so nothing was saved.',
    });
    expect(writes).toEqual([]);
  });

  it('answers 404 for a folder outside git and for a server with no backend', async () => {
    await startSaving('not_git_repository');
    expect((await put(JSON.stringify(chosen))).status).toBe(404);
    await server?.close();
    await start(provider);
    expect((await put(JSON.stringify(chosen))).status).toBe(404);
  });
});

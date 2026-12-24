// @vitest-environment happy-dom
import type {
  DiscussionView,
  ReadinessResponse,
  RunSnapshot,
  RunSummary,
  ServerStreamEvent,
  StartRunRequest,
  StartStatusResponse,
  WorkflowListResponse,
  WorkflowProblem,
  WorkflowSourceResponse,
  WorkflowSummary,
} from '@indaba/core';
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import { createElement as h, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ApiFailure,
  type Client,
  type Failure,
  type SaveSourceAnswer,
  type StartAnswer,
  type StopAnswer,
  type StreamHandlers,
} from '../src/client.js';
import { buildGraph } from '../src/graph-model.js';
import { stepLook } from '../src/status.js';
import { App, type AppProps } from '../src/ui/App.js';
import { NARROW, useMediaQuery } from '../src/ui/media.js';
import { StepCard } from '../src/ui/RunGraph.js';
import { RunPanel } from '../src/ui/RunPanel.js';
import { workflowOf } from '../src/ui/RunScreen.js';
import { StepPanel } from '../src/ui/StepPanel.js';
import { attempt, liveRun, runner, step, T } from './fixtures.js';

afterEach(cleanup);

const NOW = Date.parse(T(30));
const clock = { now: () => NOW, timeZone: 'UTC' };

interface FakeClient extends Client {
  /** Pushes a snapshot to the open run stream, or a run event to the server stream. */
  push(run: RunSnapshot): void;
  announce(event: ServerStreamEvent): void;
  state(state: 'live' | 'reconnecting' | 'unavailable' | 'ended'): void;
  fail(failure: Failure): void;
  runCalls: number;
  starts: StartRunRequest[];
  looks: { id: string; confirmed: readonly string[] }[];
  statuses: string[];
  stops: string[];
  saves: { text: string; baseHash: string }[];
  checks: string[];
}

function fakeClient(options: {
  readonly runs?: readonly RunSummary[];
  readonly run?: RunSnapshot | Failure;
  readonly contract?: string | Failure;
  readonly discussion?: DiscussionView | 'none' | 'fail';
  readonly canStop?: boolean;
  readonly workflows?: WorkflowListResponse;
  readonly startRun?: (
    workflowId: string,
    confirmedHash: string | undefined,
    fullAccessConfirmedHash: string | undefined,
  ) => StartAnswer | undefined;
  /** The report a look gives: `undefined` is a server that cannot say; a function sees what was confirmed. */
  readonly readiness?: (
    confirmed: readonly string[],
  ) => ReadinessResponse | undefined | Promise<ReadinessResponse | undefined>;
  readonly startStatus?: (call: number) => StartStatusResponse;
  readonly stopRun?: StopAnswer;
  readonly source?: WorkflowSourceResponse | Failure;
  readonly save?: (text: string, baseHash: string) => SaveSourceAnswer;
  readonly check?: (text: string) => readonly WorkflowProblem[];
}): FakeClient {
  let runHandlers: StreamHandlers<RunSnapshot> | undefined;
  let serverHandlers: StreamHandlers<ServerStreamEvent> | undefined;
  const client: FakeClient = {
    runCalls: 0,
    starts: [],
    looks: [],
    statuses: [],
    stops: [],
    saves: [],
    checks: [],
    async contract() {
      const c = options.contract ?? '1.0.0';
      if (typeof c !== 'string') throw new ApiFailure(c);
      return { contractVersion: c };
    },
    async saveWorkSettings(): Promise<never> {
      throw new Error('not used');
    },
    async workGraph() {
      return undefined;
    },
    async runs() {
      client.runCalls += 1;
      return options.runs ?? [];
    },
    async run() {
      const r = options.run ?? liveRun();
      if ('kind' in r) throw new ApiFailure(r);
      return { run: r, canStop: options.canStop === true };
    },
    async workflows() {
      return options.workflows;
    },
    async readiness(workflowId, confirmed = []) {
      client.looks.push({ id: workflowId, confirmed });
      return options.readiness?.(confirmed);
    },
    async startRun(workflowId, confirmedHash, fullAccessConfirmedHash, confirmed) {
      client.starts.push({
        workflowId,
        ...(confirmed === undefined || confirmed.length === 0 ? {} : { confirmed }),
        ...(confirmedHash === undefined ? {} : { confirmedHash }),
        ...(fullAccessConfirmedHash === undefined ? {} : { fullAccessConfirmedHash }),
      });
      return (
        options.startRun?.(workflowId, confirmedHash, fullAccessConfirmedHash) ?? {
          kind: 'started',
          startId: 'web-1',
        }
      );
    },
    async startStatus(startId) {
      client.statuses.push(startId);
      return options.startStatus?.(client.statuses.length) ?? { state: 'running', runId: 'newer0000000000' };
    },
    async stopRun(runId) {
      client.stops.push(runId);
      return options.stopRun ?? { kind: 'stopping' };
    },
    async registry() {
      return undefined;
    },
    async scanRegistry() {
      return { kind: 'unavailable' };
    },
    async annotateEntry() {
      return { kind: 'unavailable' };
    },
    async copyEntry() {
      return { kind: 'unavailable' };
    },
    async removeEntry() {
      return { kind: 'unavailable' };
    },
    async resolveFolder() {
      return { kind: 'unavailable' };
    },
    async addFolder() {
      return { kind: 'unavailable' };
    },
    async workflowSource(id) {
      const source = options.source;
      if (source === undefined)
        throw new ApiFailure({ kind: 'not_found', message: 'This workflow is no longer in the project.' });
      if ('kind' in source) throw new ApiFailure(source);
      return { ...source, workflow: { ...source.workflow, id } };
    },
    async saveWorkflowSource(_id, text, baseHash) {
      client.saves.push({ text, baseHash });
      return options.save?.(text, baseHash) ?? { kind: 'saved', contentHash: 'd'.repeat(64), problems: [] };
    },
    createWorkflow: async () => ({ kind: 'refused', code: 'other' }) as const,
    async checkWorkflow(text) {
      client.checks.push(text);
      return options.check === undefined ? undefined : options.check(text);
    },
    // A server without the form's editor (specs/web-app-editing-forms): these tests are of the source view.
    editor: async () => undefined,
    editWorkflow: async () => {
      throw new Error('not in this test');
    },
    followRun(_id, handlers, signal) {
      runHandlers = handlers;
      handlers.onState('live');
      return new Promise((resolve) => signal.addEventListener('abort', () => resolve()));
    },
    followServer(handlers, signal) {
      serverHandlers = handlers;
      handlers.onState('live');
      return new Promise((resolve) => signal.addEventListener('abort', () => resolve()));
    },
    async stepLog() {
      return '';
    },
    async loggingSettings() {
      return undefined;
    },
    async checkLoggingSettings() {
      return [];
    },
    async saveLoggingSettings() {
      return { saved: false, message: 'not in this test', problems: [] };
    },
    async testLogSink() {
      return { ok: false, text: 'not in this test' };
    },
    async discussion() {
      if (options.discussion === 'fail') throw new ApiFailure({ kind: 'server', message: 'no' });
      return options.discussion === 'none' || options.discussion === undefined
        ? undefined
        : options.discussion;
    },
    push: (run) => runHandlers?.onEvent(run),
    announce: (event) => serverHandlers?.onEvent(event),
    state: (state) => {
      runHandlers?.onState(state);
      serverHandlers?.onState(state);
    },
    fail: (failure) => {
      runHandlers?.onFailure(failure);
      serverHandlers?.onFailure(failure);
    },
  };
  return client;
}

function appProps(
  client: Client | undefined,
  path = '/',
  search = '',
): AppProps & { readonly root: { dataset: DOMStringMap } } {
  window.history.replaceState(null, '', `${path}${search}`);
  return {
    client,
    clock,
    win: window,
    origin: 'http://127.0.0.1:4173',
    root: { dataset: {} as DOMStringMap },
    store: undefined,
    tickMs: 60_000,
  };
}

const RUNS: readonly RunSummary[] = [
  {
    runId: 'older0000000000',
    startedAt: T(0),
    status: 'completed',
    workflow: 'release-notes',
    cost: { usd: 0.42, unknown: 0, calls: 2 },
  },
  {
    runId: 'newer0000000000',
    startedAt: T(20),
    status: 'running',
    workflow: 'task-pipeline',
    cost: { usd: 0.1, unknown: 1, calls: 3 },
  },
  {
    runId: 'nameless0000000',
    startedAt: T(10),
    status: 'escalated',
    workflow: undefined,
    cost: { usd: 0, unknown: 0, calls: 0 },
  },
];

describe('the page without a usable token', () => {
  it('says how to get the address, and shows nothing else', () => {
    render(h(App, appProps(undefined)));
    expect(screen.getByRole('alert').textContent).toContain('This page needs its address');
    expect(screen.queryByRole('grid')).toBeNull();
  });

  it('blocks when the server refuses the token, speaks a newer contract, or has stopped', async () => {
    for (const [failure, text] of [
      [{ kind: 'unauthorized' }, 'needs its address'],
      [{ kind: 'newer_contract' }, 'older than the server'],
      [{ kind: 'unreachable' }, 'Nothing answers at http://127.0.0.1:4173'],
      [{ kind: 'server', message: 'The server sent nonsense.' }, 'The server sent nonsense.'],
    ] as const) {
      render(h(App, appProps(fakeClient({ contract: failure }))));
      await waitFor(() => expect(screen.getByRole('alert').textContent).toContain(text));
      cleanup();
    }
  });
});

describe('the Runs screen', () => {
  it('lists the runs newest first in a grid, each a link to its run', async () => {
    render(h(App, appProps(fakeClient({ runs: RUNS }))));
    const grid = await screen.findByRole('grid', { name: 'Runs on this machine' });
    const links = within(grid)
      .getAllByRole('link')
      .map((a) => a.textContent);
    expect(links).toEqual(['task-pipeline', 'unnamed', 'release-notes']);
    expect(within(grid).getByText('escalated')).toBeTruthy();
    expect(screen.getByText('Live').className).toBe('badge live');
  });

  it('shows the cost of each run, marking a partial or an absent price, with what it is made of on hover', async () => {
    render(h(App, appProps(fakeClient({ runs: RUNS }))));
    const grid = await screen.findByRole('grid', { name: 'Runs on this machine' });
    expect(within(grid).getByText('$0.42').getAttribute('title')).toBe('2 model calls, each with a price');
    expect(within(grid).getByText('at least $0.10 (partial)').getAttribute('title')).toBe(
      '3 model calls, 1 with no price',
    );
    expect(within(grid).getByText('$0.00 (no model calls)').getAttribute('title')).toBe('No model calls');
  });

  it('opens a run from its link, keeping the page, and goes back', async () => {
    render(h(App, appProps(fakeClient({ runs: RUNS }))));
    const grid = await screen.findByRole('grid');
    fireEvent.click(within(grid).getByText('task-pipeline'));
    await screen.findByRole('heading', { level: 2, name: /task-pipeline/ });
    expect(window.location.pathname).toBe('/runs/newer0000000000');
    fireEvent.click(screen.getByText('← Runs'));
    await screen.findByRole('heading', { level: 2, name: 'Runs' });
    expect(window.location.pathname).toBe('/');
  });

  it('opens a run from its link with one history entry, so Back leaves it at once', async () => {
    render(h(App, appProps(fakeClient({ runs: RUNS }))));
    const grid = await screen.findByRole('grid');
    const before = window.history.length;
    fireEvent.click(within(grid).getByText('task-pipeline'));
    await screen.findByRole('heading', { level: 2, name: /task-pipeline/ });
    expect(window.history.length).toBe(before + 1);
  });

  it('opens a run by clicking its row', async () => {
    render(h(App, appProps(fakeClient({ runs: RUNS }))));
    const grid = await screen.findByRole('grid');
    const row = within(grid).getByText('release-notes').closest('tr');
    if (row === null) throw new Error('no row');
    fireEvent.click(row);
    await waitFor(() => expect(window.location.pathname).toBe('/runs/older0000000000'));
  });

  it('reads the list again when the server says a run started', async () => {
    const client = fakeClient({ runs: RUNS });
    render(h(App, appProps(client)));
    await screen.findByRole('grid');
    expect(client.runCalls).toBe(1);
    act(() => client.announce({ id: 1, kind: 'run_started', run: RUNS[0] as RunSummary }));
    await waitFor(() => expect(client.runCalls).toBe(2));
  });

  it('says how to start a run when there is none', async () => {
    render(h(App, appProps(fakeClient({ runs: [] }))));
    expect((await screen.findByText('No runs yet')).tagName).toBe('H3');
    expect(screen.getByText('indaba run workflow.yml')).toBeTruthy();
  });

  it('blocks when the list cannot be read for good', async () => {
    const client = fakeClient({ runs: RUNS });
    client.runs = async () => {
      throw new ApiFailure({ kind: 'unauthorized' });
    };
    render(h(App, appProps(client)));
    expect((await screen.findByRole('alert')).textContent).toContain('needs its address');
  });
});

describe('the Run screen', () => {
  it('shows the run, its cost with unknowns marked, and opens the running step', async () => {
    render(h(App, appProps(fakeClient({}), '/runs/r1')));
    await screen.findByRole('heading', { level: 2, name: /task-pipeline/ });
    expect(screen.getByText(/Started today 12:00, running for 30 s, run r1/)).toBeTruthy();
    expect(screen.getByText('at least $0.21 (partial)')).toBeTruthy();
    expect(screen.getByText('(1 with no price)')).toBeTruthy();
    const panel = screen.getByRole('article');
    expect(within(panel).getByRole('heading', { level: 3 }).textContent).toContain('verify');
    expect(within(panel).getByText('Failure policy: retry up to 3 times, then escalate.')).toBeTruthy();
    expect(within(panel).getByText('try 2 of 2')).toBeTruthy();
    // The newest try is open; the reason of the first one is in its own tab.
    expect(within(panel).queryByText('pnpm typecheck exited with 2')).toBeNull();
    fireEvent.click(within(panel).getByRole('tab', { name: /Try 1/ }));
    expect(within(panel).getByText('pnpm typecheck exited with 2')).toBeTruthy();
    expect(within(panel).getByText('try 1 of 2')).toBeTruthy();
    fireEvent.click(within(panel).getByRole('tab', { name: /Try 2/ }));
    expect(within(panel).getByText('Output (live)')).toBeTruthy();
    // A sighted person reads the status from a symbol, not from the colour of the dot alone; the word stays for readers.
    const first = within(panel).getByRole('tab', { name: /Try 1.*, failed/ });
    expect(first.querySelector('.try-symbol')?.textContent).toBe(stepLook('FAILED').symbol);
    expect(first.querySelector('.try-symbol')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('opens a table of the cost of each step that called a model, adding up to the total', async () => {
    render(h(App, appProps(fakeClient({}), '/runs/r1')));
    const table = await screen.findByRole('table', { name: 'The cost of each step that called a model' });
    const rows = within(table)
      .getAllByRole('row')
      .slice(1)
      .map((row) => row.textContent);
    expect(rows).toEqual(['rfc1' + '8.1k / 2.4k' + '$0.21', 'code1' + 'unknown' + 'unknown']);
    expect(within(table).getByText('8.1k / 2.4k').getAttribute('title')).toBe('8.1k in, 2.4k out');
    expect(screen.getByText('at least $0.21 (partial)').getAttribute('title')).toBe(
      '2 model calls, 1 with no price',
    );
  });

  it('says a call still running has no cost yet, and counts it apart', async () => {
    const run = liveRun({
      steps: [
        step('debate', {
          status: 'RUNNING',
          runners: [runner({ spanId: 'live', endedAt: undefined })],
        }),
        step('review', {
          status: 'RUNNING',
          runners: [runner({ spanId: 'done', costUsd: 0.5 }), runner({ spanId: 'next', endedAt: undefined })],
        }),
      ],
      structure: undefined,
    });
    render(h(App, appProps(fakeClient({ run }), '/runs/r1')));
    const table = await screen.findByRole('table', { name: 'The cost of each step that called a model' });
    const rows = within(table)
      .getAllByRole('row')
      .slice(1)
      .map((row) => row.textContent);
    expect(rows).toEqual([
      'debate0 (1 still running)' + 'unknown' + 'unknown',
      'review1 (1 still running)' + 'unknown' + '$0.50',
    ]);
  });

  it('says which steps run at the same time, and says nothing when one runs (AC-30)', async () => {
    const together = liveRun({
      steps: [step('debate', { status: 'RUNNING' }), step('review', { status: 'RUNNING' })],
      structure: undefined,
    });
    const first = render(h(App, appProps(fakeClient({ run: together }), '/runs/r1')));
    expect(await screen.findByText('Running at the same time: debate, review')).toBeTruthy();
    first.unmount();

    const alone = liveRun({
      steps: [step('debate', { status: 'RUNNING' }), step('review', { status: 'PENDING' })],
      structure: undefined,
    });
    render(h(App, appProps(fakeClient({ run: alone }), '/runs/r1')));
    await screen.findByRole('heading', { level: 2, name: /task-pipeline/ });
    expect(screen.queryByText(/Running at the same time/)).toBeNull();
  });

  it('says which step waits for which, and says nothing when none waits (AC-13, AC-30)', async () => {
    const waiting = liveRun({
      steps: [step('a', { status: 'RUNNING' }), step('b', { status: 'PENDING', waitingFor: 'a' })],
      structure: undefined,
    });
    const first = render(h(App, appProps(fakeClient({ run: waiting }), '/runs/r1')));
    expect(await screen.findByText('Waiting for another step: b (a)')).toBeTruthy();
    first.unmount();

    const none = liveRun({
      steps: [step('a', { status: 'RUNNING' }), step('b', { status: 'PENDING' })],
      structure: undefined,
    });
    render(h(App, appProps(fakeClient({ run: none }), '/runs/r1')));
    await screen.findByRole('heading', { level: 2, name: /task-pipeline/ });
    expect(screen.queryByText(/Waiting for another step/)).toBeNull();
  });

  it('says when no step has called a model', async () => {
    const run = liveRun({
      steps: [step('lint', { status: 'COMPLETED' })],
      cost: { usd: 0, unknown: 0, calls: 0 },
    });
    render(h(App, appProps(fakeClient({ run }), '/runs/r1')));
    expect(await screen.findByText('No step of this run has called a model.')).toBeTruthy();
  });

  it('selects a step from the step list and keeps it in the address', async () => {
    render(h(App, appProps(fakeClient({}), '/runs/r1')));
    const list = await screen.findByRole('list', { name: /Steps of this run/ });
    fireEvent.click(within(list).getByRole('button', { name: 'rfc' }));
    await waitFor(() =>
      expect(within(screen.getByRole('article')).getByRole('heading', { level: 3 }).textContent).toContain(
        'rfc',
      ),
    );
    expect(window.location.search).toBe('?step=rfc');
    expect(screen.getByText('some/model')).toBeTruthy();
  });

  it('opens the step the address names', async () => {
    render(h(App, appProps(fakeClient({}), '/runs/r1', '?step=review')));
    const panel = await screen.findByRole('article');
    expect(within(panel).getByText('Waits for verify.')).toBeTruthy();
    expect(within(panel).getByText(/escalate at once/)).toBeTruthy();
  });

  it('follows the live stream, and greys the run out while reconnecting', async () => {
    const client = fakeClient({});
    const { container } = render(h(App, appProps(client, '/runs/r1')));
    await screen.findByRole('heading', { level: 2, name: /task-pipeline/ });
    act(() => client.state('reconnecting'));
    expect(screen.getByText(/The connection dropped/)).toBeTruthy();
    expect(container.querySelector('.stale')).not.toBeNull();
    // Every state says in words that it is the last known one: the run's, each step's in the list, each card's.
    const labels = container.querySelectorAll('.last-known');
    expect(labels.length).toBeGreaterThanOrEqual(1 + 4);
    expect(labels[0]?.textContent).toBe(', last known');
    expect(container.querySelector('.step-card')?.textContent).toContain('last known');
    act(() => client.push(liveRun({ status: 'completed', endedAt: T(40) })));
    act(() => client.state('ended'));
    await screen.findByText(/took 40 s/);
    expect(screen.queryByText(/The connection dropped/)).toBeNull();
    expect(container.querySelector('.last-known')).toBeNull();
    expect(container.querySelector('.step-card')?.textContent).not.toContain('last known');
    expect(screen.getByText('Run ended')).toBeTruthy();
  });

  it('stops and offers to check again when the server is not answering, and starts afresh once it is', async () => {
    const client = fakeClient({});
    render(h(App, appProps(client, '/runs/r1')));
    await screen.findByRole('heading', { level: 2, name: /task-pipeline/ });
    act(() => client.state('unavailable'));
    const banner = await screen.findByRole('alert');
    expect(banner.textContent).toContain('The server is not answering');
    expect(screen.getByText('Server stopped')).toBeTruthy();
    expect(screen.queryByText(/The connection dropped/)).toBeNull();
    expect(screen.getAllByText(', last known').length).toBeGreaterThan(0);
    fireEvent.click(within(banner).getByRole('button', { name: 'Check again' }));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    expect(await screen.findByText('Live')).toBeTruthy();
  });

  it('says so when the server still does not answer', async () => {
    const client = fakeClient({});
    render(h(App, appProps(client, '/runs/r1')));
    await screen.findByRole('heading', { level: 2, name: /task-pipeline/ });
    act(() => client.state('unavailable'));
    client.contract = async () => {
      throw new ApiFailure({ kind: 'server', message: 'no' });
    };
    fireEvent.click(await screen.findByRole('button', { name: 'Check again' }));
    expect(await screen.findByText('Still not answering.')).toBeTruthy();
  });

  it('says a run is not found, from the first read or from the stream', async () => {
    render(
      h(
        App,
        appProps(fakeClient({ run: { kind: 'not_found', message: 'No run has this id.' } }), '/runs/gone'),
      ),
    );
    expect((await screen.findByRole('alert')).textContent).toContain('Run not found');
    cleanup();
    const client = fakeClient({});
    render(h(App, appProps(client, '/runs/r1')));
    await screen.findByRole('heading', { level: 2, name: /task-pipeline/ });
    act(() => client.fail({ kind: 'not_found', message: 'gone' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Run not found');
  });

  it('blocks when the stream refuses the token', async () => {
    const client = fakeClient({});
    render(h(App, appProps(client, '/runs/r1')));
    await screen.findByRole('heading', { level: 2, name: /task-pipeline/ });
    act(() => client.fail({ kind: 'unauthorized' }));
    expect((await screen.findByRole('alert')).textContent).toContain('needs its address');
  });

  it('blocks when the first read fails for another reason', async () => {
    render(h(App, appProps(fakeClient({ run: { kind: 'unreachable' } }), '/runs/r1')));
    expect((await screen.findByRole('alert')).textContent).toContain('The server stopped');
  });

  it('says when a run did not record its structure, and lists what it could not read', async () => {
    render(
      h(
        App,
        appProps(
          fakeClient({ run: liveRun({ structure: undefined, notes: ['line 4: not JSON'] }) }),
          '/runs/r1',
        ),
      ),
    );
    expect(await screen.findByText(/recorded before Indaba wrote down/)).toBeTruthy();
    expect(screen.getByText('line 4: not JSON')).toBeTruthy();
    expect(screen.getByText(/Failure policy: this run did not record it/)).toBeTruthy();
  });

  it('treats an address it does not know as the Runs screen', async () => {
    render(h(App, appProps(fakeClient({ runs: RUNS }), '/no/such/place')));
    expect(await screen.findByRole('heading', { level: 2, name: 'Runs' })).toBeTruthy();
  });
});

describe('the theme switch', () => {
  it('puts the chosen theme on the root and remembers it', async () => {
    const map = new Map<string, string>();
    const props = {
      ...appProps(fakeClient({})),
      store: {
        getItem: (k: string) => map.get(k) ?? null,
        setItem: (k: string, v: string) => void map.set(k, v),
      },
    };
    render(h(App, props));
    fireEvent.click(screen.getByLabelText('Dark'));
    await waitFor(() => expect(props.root.dataset.theme).toBe('dark'));
    expect(map.get('indaba.theme')).toBe('dark');
    fireEvent.click(screen.getByLabelText('System'));
    await waitFor(() => expect(props.root.dataset.theme).toBeUndefined());
  });
});

describe('a step', () => {
  const graph = buildGraph(liveRun());
  const node = (id: string) => {
    const found = graph.nodes.find((n) => n.id === id);
    if (found === undefined) throw new Error(id);
    return found;
  };

  it('shows the commands of a shell step with their exit codes', () => {
    const shell = {
      ...node('verify'),
      step: step('verify', {
        status: 'COMPLETED',
        startedAt: T(0),
        endedAt: T(2),
        runners: [runner({ spanId: 'a', name: 'shell', operation: 'execute_tool', exitCode: 0 })],
      }),
    };
    render(h(StepPanel, { node: shell, structureKnown: true, retriedBy: [], now: NOW }));
    expect(screen.getByRole('columnheader', { name: 'Exit code' })).toBeTruthy();
    expect(screen.getByText('Nothing yet.')).toBeTruthy();
  });

  it('shows agent output as text, never as markup (AC-16)', () => {
    const hostile = `<img src=x onerror=${'alert'}(1)> <a href="javascript:void(0)">x</a>`;
    const agent = {
      ...node('code'),
      step: step('code', {
        status: 'COMPLETED',
        output: [hostile],
        outputTruncated: true,
        consensus: { outcome: 'reached', rounds: 1 },
        skipped: [{ runner: 'codex', reason: 'not installed' }],
      }),
    };
    const { container } = render(
      h(StepPanel, { node: agent, structureKnown: true, retriedBy: ['verify'], now: NOW }),
    );
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('.output-box a')).toBeNull();
    expect(container.querySelector('.output-box .ln')?.textContent).toBe(hostile);
    expect(screen.getByText('Only the last part is shown.')).toBeTruthy();
    expect(screen.getByText('If verify fails, this step runs again.')).toBeTruthy();
    expect(screen.getByText('The debate ended reached after 1 round.')).toBeTruthy();
    expect(screen.getByText('Skipped codex: not installed')).toBeTruthy();
    expect(screen.getByText('No runner has started for this step yet.')).toBeTruthy();
  });

  it('draws a card with a symbol, a word and the time, and marks the selected one', () => {
    const { container } = render(
      h(StepCard, { data: { node: node('verify'), selected: true, now: NOW, retriedBy: [] } }),
    );
    const card = container.querySelector('.step-card');
    expect(card?.className).toBe('step-card running selected');
    expect(card?.textContent).toContain('running · 2 tries, 9 s');
    expect(card?.textContent).toContain('1 failed');
  });
});

describe('the discussion of a debate step', () => {
  const graph = buildGraph(liveRun());
  const node = (id: string) => {
    const found = graph.nodes.find((n) => n.id === id);
    if (found === undefined) throw new Error(id);
    return found;
  };
  const view: DiscussionView = {
    stepId: 'code',
    outcome: 'stalled',
    rounds: 2,
    messages: [
      { round: 1, sender: 'claude', type: 'CRITIQUE', content: '<b>fix the loop</b>' },
      { round: 1, sender: 'antigravity', type: 'AGREEMENT', content: 'fine' },
      { round: 2, sender: 'claude', type: 'AGREEMENT', content: 'ok' },
    ],
    ruling: { verdict: 'accept', decidedBy: 'human', note: 'ship it' },
  };
  const debating = {
    ...node('code'),
    step: step('code', { status: 'COMPLETED', consensus: { outcome: 'stalled', rounds: 2 } }),
  };
  const panel = (load: () => Promise<DiscussionView | undefined>) =>
    render(
      h(StepPanel, { node: debating, structureKnown: true, retriedBy: [], now: NOW, loadDiscussion: load }),
    );

  it('stays closed until asked, then shows the rounds, who said what and the ruling, as text', async () => {
    let asked = 0;
    const { container } = panel(async () => {
      asked += 1;
      return view;
    });
    expect(asked).toBe(0);
    fireEvent.click(screen.getByRole('button', { name: 'Show the discussion' }));
    expect(await screen.findByText('Round 2')).toBeTruthy();
    expect(screen.getByText('Round 1')).toBeTruthy();
    expect(screen.getByText(/Where each one ended: claude AGREEMENT, antigravity AGREEMENT/)).toBeTruthy();
    expect(screen.getByText('Ruling: accept, decided by human.')).toBeTruthy();
    expect(container.querySelector('b + pre, pre b')).toBeNull();
    expect(screen.getByText('<b>fix the loop</b>')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Hide the discussion' }));
    expect(screen.queryByText('Round 1')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Show the discussion' }));
    expect(await screen.findByText('Round 1')).toBeTruthy();
    expect(asked).toBe(1);
  });

  it('says plainly when no messages were kept, and when they could not be loaded', async () => {
    panel(async () => undefined);
    fireEvent.click(screen.getByRole('button', { name: 'Show the discussion' }));
    expect(await screen.findByText(/No messages were kept/)).toBeTruthy();
    cleanup();
    panel(async () => {
      throw new Error('x');
    });
    fireEvent.click(screen.getByRole('button', { name: 'Show the discussion' }));
    expect((await screen.findByRole('alert')).textContent).toContain('could not be loaded');
  });

  it('offers nothing for a step that is not a debate or when there is no server to ask', () => {
    render(
      h(StepPanel, {
        node: node('code'),
        structureKnown: true,
        retriedBy: [],
        now: NOW,
        loadDiscussion: async () => view,
      }),
    );
    expect(screen.queryByRole('button', { name: 'Show the discussion' })).toBeNull();
    cleanup();
    render(h(StepPanel, { node: debating, structureKnown: true, retriedBy: [], now: NOW }));
    expect(screen.queryByRole('button', { name: 'Show the discussion' })).toBeNull();
  });

  it('loads through the screen: a selected debate step asks the server for its own run and step', async () => {
    const run = liveRun({
      steps: [step('rfc', { status: 'COMPLETED', consensus: { outcome: 'reached', rounds: 1 } })],
    });
    const client = fakeClient({ run, discussion: view });
    render(h(App, appProps(client, '/runs/r1', '?step=rfc')));
    fireEvent.click(await screen.findByRole('button', { name: 'Show the discussion' }));
    expect(await screen.findByText('Round 1')).toBeTruthy();
  });
});

describe('text from a run that attacks the page (T-12)', () => {
  const markup = `<img src=x on${'error'}=alert(1)><${'script'}>alert(2)</${'script'}>`;
  const scriptUrl = ['java', 'script', ':alert(3)'].join('');
  /** Any element the page did not put there itself: the logo is its only image. */
  const FOREIGN = 'img:not([src="/indaba-mark.svg"]), script, iframe, object, embed';

  it('a workflow name and a run id stay text, and every link stays inside the page', async () => {
    const runs: readonly RunSummary[] = [
      {
        runId: scriptUrl,
        startedAt: T(0),
        status: 'failed',
        workflow: markup,
        cost: { usd: 0, unknown: 0, calls: 0 },
      },
    ];
    const { container } = render(h(App, appProps(fakeClient({ runs }))));
    const grid = await screen.findByRole('grid');
    expect(within(grid).getByText(markup).tagName).toBe('A');
    expect(container.querySelector(FOREIGN)).toBeNull();
    for (const link of Array.from(container.querySelectorAll('a'))) {
      const href = link.getAttribute('href') ?? '';
      expect(href.startsWith('/') || href.startsWith('#')).toBe(true);
    }
  });

  it('output, a failure reason and a runner name are shown as text, never as markup or a live link', async () => {
    const run = liveRun({
      steps: [
        step('verify', {
          status: 'FAILED',
          attempts: 1,
          reason: markup,
          history: [attempt(1, 'FAILED', 0, 3, markup)],
          runners: [runner({ spanId: 's9', name: markup, model: scriptUrl })],
          output: [markup, `[open](${scriptUrl})`, scriptUrl],
        }),
      ],
      structure: undefined,
    });
    const { container } = render(h(App, appProps(fakeClient({ run }), '/runs/r1', '?step=verify')));
    await screen.findByRole('heading', { level: 2, name: /task-pipeline/ });
    expect(screen.getAllByText(markup, { exact: false }).length).toBeGreaterThan(0);
    expect(container.querySelector(FOREIGN)).toBeNull();
    for (const link of Array.from(container.querySelectorAll('a'))) {
      expect(link.getAttribute('href') ?? '').not.toContain(scriptUrl);
    }
    expect(container.innerHTML).not.toContain('src="x"');
  });
});

describe('a run with every state, a step that retries itself and records the page cannot read (T-13)', () => {
  const states = [
    'COMPLETED',
    'RUNNING',
    'VALIDATING',
    'FAILED',
    'ESCALATED',
    'CANCELLED',
    'PENDING',
    'REWOUND',
  ];
  const words = [
    'completed',
    'running',
    'checking',
    'failed',
    'escalated',
    'cancelled',
    'pending',
    'unknown',
  ];
  const ids = states.map((s) => s.toLowerCase());
  const run = liveRun({
    status: 'running',
    structure: ids.map((id, i) => ({
      id,
      dependsOn: i === 0 ? [] : [ids[i - 1] as string],
      onFailure: id === 'failed' ? { action: 'retry_step', target: 'failed', maxRetries: 2 } : undefined,
    })),
    steps: states.map((status, i) =>
      step(ids[i] as string, {
        status,
        attempts: status === 'FAILED' ? 2 : 1,
        history:
          status === 'FAILED'
            ? [attempt(1, 'FAILED', 0, 1, 'first'), attempt(2, 'FAILED', 2, 3, 'second')]
            : [attempt(1, status, 0, 1)],
      }),
    ),
    notes: ['a record of a kind this view does not know: future_event'],
  });

  it('names every state in words in the step list, the unknown one as unknown', async () => {
    render(h(App, appProps(fakeClient({ run }), '/runs/r1')));
    await screen.findByRole('heading', { level: 2, name: /task-pipeline/ });
    const grid = screen.getByLabelText('Steps of this run. Select a step to open it.');
    for (const word of words) {
      expect(within(grid).getAllByText(word).length, word).toBeGreaterThan(0);
    }
  });

  it('draws the loop of a step that retries itself, with the retries it used', () => {
    const graph = buildGraph(run);
    expect(graph.edges.filter((e) => e.kind === 'failure')).toEqual([
      expect.objectContaining({ source: 'failed', target: 'failed', retries: { used: 2, max: 2 } }),
    ]);
    expect(graph.nodes.map((n) => n.id)).toEqual(ids);
  });

  it('lists what it could not read as plain notes instead of failing', async () => {
    render(h(App, appProps(fakeClient({ run }), '/runs/r1')));
    expect(await screen.findByText('Records this page could not read')).toBeTruthy();
    expect(screen.getByText('a record of a kind this view does not know: future_event').tagName).toBe('LI');
  });
});

describe('the graph on a phone (answer 5)', () => {
  /** A `matchMedia` that says narrow until told otherwise, and tells its listeners when that changes. */
  function fakeMedia(initial: boolean) {
    let matches = initial;
    const listeners = new Set<() => void>();
    const original = window.matchMedia;
    window.matchMedia = ((query: string) => ({
      get matches() {
        return query === NARROW && matches;
      },
      media: query,
      addEventListener: (_: string, listener: () => void) => listeners.add(listener),
      removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
    })) as unknown as typeof window.matchMedia;
    return {
      set(next: boolean) {
        matches = next;
        for (const listener of listeners) listener();
      },
      restore() {
        window.matchMedia = original;
      },
      listeners,
    };
  }

  it('runs top to bottom below 640 px, and turns back when the screen widens', async () => {
    const media = fakeMedia(true);
    try {
      const { container } = render(h(App, appProps(fakeClient({}), '/runs/r1')));
      await screen.findByRole('heading', { level: 2, name: /task-pipeline/ });
      await waitFor(() => expect(container.querySelector('.react-flow__handle-top')).not.toBeNull());
      expect(container.querySelector('.react-flow__handle-left')).toBeNull();
      act(() => media.set(false));
      await waitFor(() => expect(container.querySelector('.react-flow__handle-left')).not.toBeNull());
      expect(container.querySelector('.react-flow__handle-top')).toBeNull();
      cleanup();
      expect(media.listeners.size).toBe(0);
    } finally {
      media.restore();
    }
  });

  it('keeps the wide layout where the browser cannot say how wide it is', () => {
    const original = window.matchMedia;
    Reflect.deleteProperty(window, 'matchMedia');
    try {
      const { result } = renderHook(() => useMediaQuery(NARROW));
      expect(result.current).toBe(false);
    } finally {
      window.matchMedia = original;
    }
  });
});

/**
 * The Run panel on its own, as the Workflows screen and the rows of the Runs screen open it: the header button of the
 * Runs screen goes to the Workflows screen. Opening a run or the editor moves the address, as the App does.
 */
function PanelHarness(props: {
  readonly client: FakeClient;
  readonly closed: { count: number };
  readonly edit: boolean;
  readonly seen: boolean;
}) {
  const [seen, setSeen] = useState(props.seen);
  const [fatal, setFatal] = useState<string | undefined>(undefined);
  return h(
    'div',
    null,
    h('a', { href: '#outside' }, 'Settings'),
    fatal === undefined ? null : h('p', { role: 'alert' }, fatal),
    h(RunPanel, {
      client: props.client,
      onClose: () => {
        props.closed.count += 1;
      },
      onOpenRun: (runId: string) => window.history.pushState(null, '', `/runs/${runId}`),
      onFatal: (failure) => setFatal(failure.kind === 'unreachable' ? 'The server stopped' : failure.kind),
      noticeSeen: seen,
      onNoticeSeen: () => setSeen(true),
      pollMs: 5,
      clock,
      ...(props.edit
        ? { onEdit: (id: string) => window.history.pushState(null, '', `/workflows/${id}`) }
        : {}),
    }),
  );
}

async function openPanel(
  client: FakeClient,
  options: { readonly edit?: boolean; readonly seen?: boolean } = {},
) {
  window.history.replaceState(null, '', '/');
  const closed = { count: 0 };
  render(h(PanelHarness, { client, closed, edit: options.edit === true, seen: options.seen === true }));
  return { closed, dialog: await screen.findByRole('dialog', { name: 'Run a workflow' }) };
}

describe('Run a workflow (T-16, AC-07, AC-13, AC-14)', () => {
  const VALID = {
    id: 'w1',
    name: 'demo',
    path: 'demo.workflow.ai.yml',
    project: 'shop',
    valid: true,
    problems: [],
  };
  const BROKEN = {
    id: 'w2',
    name: 'broken',
    path: 'ci/broken.workflow.ai.yml',
    project: 'shop',
    valid: false,
    problems: ['step "x" has no runner'],
  };
  const USE = {
    runners: ['shell', 'acp'],
    commands: ['build: npm test', 'role coder: my-agent --serve'],
    permissions: ['build: runner default (unrestricted)'],
    needsPerson: ['argue'],
    fullAccessSteps: [],
  };
  const HASH = 'f'.repeat(64);

  function runnable(extra: Parameters<typeof fakeClient>[0] = {}) {
    return fakeClient({ runs: RUNS, workflows: { workflows: [VALID, BROKEN], truncated: false }, ...extra });
  }

  it('offers no Run button and says read-only when the server starts no runs', async () => {
    render(h(App, appProps(fakeClient({ runs: RUNS }))));
    await screen.findByRole('grid');
    expect(screen.queryByRole('button', { name: 'Run a workflow' })).toBeNull();
    expect(screen.getByText('Read-only')).toBeTruthy();
  });

  it('lists the workflows; one with problems cannot be run and says why', async () => {
    const client = runnable();
    const { dialog } = await openPanel(client);
    const list = await within(dialog).findByRole('list', { name: 'Workflows found in the projects served' });
    expect(within(list).getByText('demo.workflow.ai.yml in shop')).toBeTruthy();
    const broken = within(dialog).getByRole('button', { name: 'Run broken' }) as HTMLButtonElement;
    expect(broken.disabled).toBe(true);
    const described = document.getElementById(broken.getAttribute('aria-describedby') ?? '');
    expect(described?.textContent).toContain('step "x" has no runner');
    expect(within(dialog).getByText(/closing it, or Ctrl\+C in its terminal, cancels them/)).toBeTruthy();
  });

  it('shows the registry’s tags and last run, keeps hidden ones behind a toggle, and asks again on focus', async () => {
    const tagged = {
      ...VALID,
      tags: ['web', 'release'],
      hidden: false,
      lastRun: {
        runId: 'r1',
        startedAt: T(0),
        status: 'completed' as const,
        workflow: 'demo',
        cost: { usd: 0.25, unknown: 0, calls: 2 },
      },
    };
    const hidden = { ...BROKEN, id: 'w3', name: 'old', tags: [], hidden: true };
    const client = runnable({ workflows: { workflows: [tagged, BROKEN, hidden], truncated: false } });
    let asked = 0;
    const first = client.workflows.bind(client);
    client.workflows = async () => {
      asked += 1;
      return first();
    };
    const { dialog } = await openPanel(client);
    const list = await within(dialog).findByRole('list', { name: 'Workflows found in the projects served' });
    const tags = within(list).getByRole('list', { name: 'Tags' });
    expect(
      within(tags)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(['web', 'release']);
    expect(within(list).getByText(/^Last run: completed, .+, cost \$0\.25$/)).toBeTruthy();
    // A summary from a server without the registry says nothing of runs.
    expect(within(list).queryAllByText('No run yet')).toHaveLength(0);
    expect(within(dialog).queryByRole('button', { name: 'Run old' })).toBeNull();
    const toggle = within(dialog).getByRole('button', { name: 'Show the hidden workflow' });
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    const old = within(dialog).getByRole('button', { name: 'Run old' }).closest('li');
    expect(old?.textContent).toContain('hidden');
    expect(old?.textContent).toContain('No run yet');
    const before = asked;
    fireEvent(window, new Event('focus'));
    await waitFor(() => expect(asked).toBe(before + 1));
    // The list stays on screen while it is asked for again.
    expect(within(dialog).getByRole('button', { name: 'Run demo' })).toBeTruthy();
  });

  it('closes on Escape', async () => {
    const { closed, dialog } = await openPanel(runnable());
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(closed.count).toBe(1);
  });

  it('goes from the Runs header to the Workflows screen, where each row has Run', async () => {
    render(h(App, appProps(runnable())));
    fireEvent.click(await screen.findByRole('button', { name: 'Run a workflow' }));
    await screen.findByRole('heading', { name: 'Workflows', level: 2 });
    expect(window.location.pathname).toBe('/workflows');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('keeps focus inside the dialog', async () => {
    const { dialog } = await openPanel(runnable());
    await within(dialog).findByRole('button', { name: 'Run demo' });
    const focusable = [...dialog.querySelectorAll<HTMLElement>('button:not([disabled])')];
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    last?.focus();
    fireEvent.keyDown(dialog, { key: 'Tab' });
    expect(document.activeElement).toBe(first);
    first?.focus();
    fireEvent.keyDown(dialog, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(last);
  });

  it('shows what a first run will use, runs it on confirmation, and opens its run (AC-04, AC-08)', async () => {
    let call = 0;
    const client = runnable({
      startRun: (_id, hash) =>
        hash === undefined ? { kind: 'confirm', contentHash: HASH, use: USE } : undefined,
      startStatus: () =>
        ++call < 3 ? { state: 'starting' } : { state: 'running', runId: 'newer0000000000' },
    });
    const { dialog } = await openPanel(client);
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Run demo' }));
    const title = await within(dialog).findByRole('heading', { name: 'Before demo runs for the first time' });
    await waitFor(() => expect(document.activeElement).toBe(title));
    expect(within(dialog).getByText('build: npm test').tagName).toBe('CODE');
    expect(within(dialog).getByText('build: runner default (unrestricted)')).toBeTruthy();
    expect(within(dialog).getByText('argue')).toBeTruthy();
    expect(within(dialog).getByText(/cannot ask you and end as escalated/)).toBeTruthy();
    expect(within(dialog).getByText(/does not cover scripts a command calls/)).toBeTruthy();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Run it' }));
    await within(dialog).findByRole('status');
    expect(within(dialog).getByText('Starting demo...')).toBeTruthy();
    await waitFor(() => expect(window.location.pathname).toBe('/runs/newer0000000000'));
    expect(client.starts).toEqual([{ workflowId: 'w1' }, { workflowId: 'w1', confirmedHash: HASH }]);
    expect(client.statuses.length).toBe(3);
  });

  describe('what the run needs (run-readiness T-15)', () => {
    const item = (id: string, state: ReadinessResponse['items'][number]['state'], extra = {}) => ({
      id,
      kind: id.split(':')[0] ?? 'env',
      state,
      critical: false,
      message: `message of ${id}`,
      ...extra,
    });
    const report = (...items: ReadinessResponse['items'][number][]): ReadinessResponse => ({
      items,
      criticalMissing: items.filter((i) => i.critical && i.state === 'missing').length,
      needsConfirmation: items.filter((i) => i.state === 'needs-confirmation').length,
    });

    it('starts at once when nothing is open, and never shows the report (AC-13)', async () => {
      const client = runnable({ readiness: () => report(item('env:-:A', 'ready')) });
      const { dialog } = await openPanel(client);
      fireEvent.click(await within(dialog).findByRole('button', { name: 'Run demo' }));
      await waitFor(() => expect(window.location.pathname).toBe('/runs/newer0000000000'));
      expect(client.starts).toEqual([{ workflowId: 'w1' }]);
    });

    it('starts at once when the server cannot say what the run needs (AC-15)', async () => {
      const client = runnable({ readiness: () => undefined });
      const { dialog } = await openPanel(client);
      fireEvent.click(await within(dialog).findByRole('button', { name: 'Run demo' }));
      await waitFor(() => expect(window.location.pathname).toBe('/runs/newer0000000000'));
      expect(client.starts).toEqual([{ workflowId: 'w1' }]);
    });

    it('shows the open items with the critical one marked, collapses the ready ones, and starts anyway (AC-13, AC-15)', async () => {
      const client = runnable({
        readiness: () =>
          report(
            item('env:s1:KEY', 'missing', { critical: true, how: 'Export it in your shell' }),
            item('tool:s2:git', 'missing'),
            item('env:-:OK', 'ready'),
          ),
      });
      const { dialog } = await openPanel(client);
      fireEvent.click(await within(dialog).findByRole('button', { name: 'Run demo' }));
      const title = await within(dialog).findByRole('heading', { name: 'demo: what this run needs' });
      await waitFor(() => expect(document.activeElement).toBe(title));
      expect(within(dialog).getByText('1 ready, 2 to look at')).toBeTruthy();
      expect(within(dialog).getByText('Critical').closest('li')?.textContent).toContain(
        'message of env:s1:KEY',
      );
      expect(within(dialog).getByText('Missing').closest('li')?.textContent).toContain(
        'message of tool:s2:git',
      );
      expect(within(dialog).getByText('How: Export it in your shell')).toBeTruthy();
      expect(within(dialog).queryByText(/message of env:-:OK/)).toBeNull();
      expect(client.starts).toEqual([]);
      fireEvent.click(within(dialog).getByRole('button', { name: 'Start anyway' }));
      await waitFor(() => expect(window.location.pathname).toBe('/runs/newer0000000000'));
      expect(client.starts).toEqual([{ workflowId: 'w1' }]);
    });

    it('draws the text of an item as text, never as markup', async () => {
      const client = runnable({
        readiness: () =>
          report(item('decision:-:x', 'needs-confirmation', { message: '<img src=x onerror=boom>' })),
      });
      const { dialog } = await openPanel(client);
      fireEvent.click(await within(dialog).findByRole('button', { name: 'Run demo' }));
      await within(dialog).findByRole('heading', { name: 'demo: what this run needs' });
      expect(dialog.querySelector('img')).toBeNull();
      expect(within(dialog).getByText(/<img src=x onerror=boom>/)).toBeTruthy();
    });

    it('confirms an item for this run, looks again, and sends the confirmation with the start (AC-12)', async () => {
      const client = runnable({
        readiness: (confirmed) =>
          confirmed.includes('decision:-:go')
            ? report(item('decision:-:go', 'confirmed'))
            : report(item('decision:-:go', 'needs-confirmation')),
      });
      const { dialog } = await openPanel(client);
      fireEvent.click(await within(dialog).findByRole('button', { name: 'Run demo' }));
      fireEvent.click(
        await within(dialog).findByRole('button', { name: /Confirm for this run: message of/ }),
      );
      // The last open item was confirmed: the report is shown again, and only Start starts the run.
      expect(await within(dialog).findByText('Nothing is left to look at.')).toBeTruthy();
      expect(client.looks).toEqual([
        { id: 'w1', confirmed: [] },
        { id: 'w1', confirmed: ['decision:-:go'] },
      ]);
      expect(client.starts).toEqual([]);
      fireEvent.click(within(dialog).getByRole('button', { name: 'Start' }));
      await waitFor(() => expect(window.location.pathname).toBe('/runs/newer0000000000'));
      expect(client.starts).toEqual([{ workflowId: 'w1', confirmed: ['decision:-:go'] }]);
    });

    it('carries the confirmations through the confirmation of what the file uses', async () => {
      const client = runnable({
        readiness: (confirmed) =>
          report(item('decision:-:go', confirmed.length > 0 ? 'confirmed' : 'needs-confirmation')),
        startRun: (_id, hash) =>
          hash === undefined ? { kind: 'confirm', contentHash: HASH, use: USE } : undefined,
      });
      const { dialog } = await openPanel(client);
      fireEvent.click(await within(dialog).findByRole('button', { name: 'Run demo' }));
      fireEvent.click(await within(dialog).findByRole('button', { name: /Confirm for this run/ }));
      await within(dialog).findByText('Nothing is left to look at.');
      fireEvent.click(within(dialog).getByRole('button', { name: 'Start' }));
      fireEvent.click(await within(dialog).findByRole('button', { name: 'Run it' }));
      await waitFor(() => expect(window.location.pathname).toBe('/runs/newer0000000000'));
      expect(client.starts).toEqual([
        { workflowId: 'w1', confirmed: ['decision:-:go'] },
        { workflowId: 'w1', confirmed: ['decision:-:go'], confirmedHash: HASH },
      ]);
    });

    it('lets the person start while the look is still out, and drops the late answer (AC-15)', async () => {
      let release: (value: ReadinessResponse) => void = () => undefined;
      const client = runnable({
        readiness: () =>
          new Promise<ReadinessResponse>((resolve) => {
            release = resolve;
          }),
      });
      const { dialog } = await openPanel(client);
      fireEvent.click(await within(dialog).findByRole('button', { name: 'Run demo' }));
      await within(dialog).findByRole('heading', { name: 'Looking at what demo needs...' });
      fireEvent.click(within(dialog).getByRole('button', { name: 'Start' }));
      await waitFor(() => expect(window.location.pathname).toBe('/runs/newer0000000000'));
      act(() => release(report(item('env:-:A', 'missing'))));
      expect(screen.queryByRole('heading', { name: 'demo: what this run needs' })).toBeNull();
      expect(client.starts).toEqual([{ workflowId: 'w1' }]);
    });

    it('goes back to the list from the report', async () => {
      const client = runnable({ readiness: () => report(item('env:-:A', 'missing')) });
      const { dialog } = await openPanel(client);
      fireEvent.click(await within(dialog).findByRole('button', { name: 'Run demo' }));
      await within(dialog).findByRole('heading', { name: 'demo: what this run needs' });
      fireEvent.click(within(dialog).getByRole('button', { name: 'Back to the list' }));
      expect(await within(dialog).findByRole('button', { name: 'Run demo' })).toBeTruthy();
      expect(client.starts).toEqual([]);
    });
  });

  it('lists the steps with full access every time, and sends the hash only after they were shown (AC-05)', async () => {
    const steps = [{ stepId: 'build', runners: ['claude-code', 'codex'] }];
    const client = runnable({
      // A file confirmed before: only the full-access list stands between the press and the run.
      startRun: (_id, _hash, fullHash) =>
        fullHash === undefined ? { kind: 'full_access', contentHash: HASH, steps } : undefined,
    });
    const { dialog } = await openPanel(client);
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Run demo' }));
    await within(dialog).findByRole('heading', { name: 'demo has steps with full access' });
    expect(within(dialog).getByText('build (claude-code, codex)').tagName).toBe('CODE');
    expect(within(dialog).getByRole('alert').textContent).toContain(
      "this step's agent can change anything and run anything and nobody approves it",
    );
    expect(client.starts).toEqual([{ workflowId: 'w1' }]);

    fireEvent.click(within(dialog).getByRole('button', { name: 'Run it with full access' }));
    await waitFor(() => expect(window.location.pathname).toBe('/runs/newer0000000000'));
    expect(client.starts).toEqual([
      { workflowId: 'w1' },
      { workflowId: 'w1', fullAccessConfirmedHash: HASH },
    ]);
  });

  it('shows the full-access steps in the first-run confirmation and confirms both in one press (AC-05)', async () => {
    const use = { ...USE, fullAccessSteps: [{ stepId: 'build', runners: ['codex'] }] };
    const client = runnable({
      startRun: (_id, hash) => (hash === undefined ? { kind: 'confirm', contentHash: HASH, use } : undefined),
    });
    const { dialog } = await openPanel(client);
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Run demo' }));
    await within(dialog).findByRole('heading', { name: 'Before demo runs for the first time' });
    expect(within(dialog).getByText('build (codex)')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Run it' }));
    await waitFor(() => expect(window.location.pathname).toBe('/runs/newer0000000000'));
    expect(client.starts.at(-1)).toEqual({
      workflowId: 'w1',
      confirmedHash: HASH,
      fullAccessConfirmedHash: HASH,
    });
  });

  it('sends one start for a double click (AC-07)', async () => {
    let release: (answer: StartAnswer) => void = () => undefined;
    const client = runnable();
    client.startRun = async (workflowId) => {
      client.starts.push({ workflowId });
      return new Promise<StartAnswer>((resolve) => {
        release = resolve;
      });
    };
    const { dialog } = await openPanel(client);
    const run = await within(dialog).findByRole('button', { name: 'Run demo' });
    fireEvent.click(run);
    fireEvent.click(run);
    // the press goes through a look at the report first; a second one meanwhile sends nothing more (AC-07)
    await waitFor(() => expect(client.starts).toHaveLength(1));
    fireEvent.click(run);
    expect(client.starts).toHaveLength(1);
    await act(async () => release({ kind: 'refused', code: 'too_many_runs', problems: [] }));
  });

  it('says a refusal in plain words with the next action, never a status (AC-14)', async () => {
    const client = runnable({
      startRun: () => ({ kind: 'refused', code: 'workflow_invalid', problems: ['steps is missing'] }),
    });
    const { dialog } = await openPanel(client);
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Run demo' }));
    const alert = await within(dialog).findByRole('alert');
    expect(alert.textContent).toContain('This workflow has problems, so it cannot run.');
    expect(alert.textContent).toContain('steps is missing');
    expect(alert.textContent).toContain('Fix the problems shown, then try again.');
    expect(alert.textContent).not.toMatch(/\b4\d\d\b/);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Back to the list' }));
    await within(dialog).findByRole('button', { name: 'Run demo' });

    client.startRun = async () => ({ kind: 'refused', code: 'something_new', problems: [] });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Run demo' }));
    expect((await within(dialog).findByRole('alert')).textContent).toContain(
      'The server did not start this run.',
    );
  });

  it('shows why a run that never started failed, and offers to try again (AC-15)', async () => {
    const client = runnable({
      startStatus: () => ({ state: 'failed', failure: 'OPENROUTER_API_KEY is not set' }),
    });
    const { dialog } = await openPanel(client);
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Run demo' }));
    const alert = await within(dialog).findByRole('alert');
    expect(alert.textContent).toContain('The run did not start');
    expect(alert.textContent).toContain('OPENROUTER_API_KEY is not set');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(client.starts).toHaveLength(2));
  });

  it('tells the person once a session that closing indaba ui stops the runs (AC-11)', async () => {
    const client = runnable({ startStatus: () => ({ state: 'starting' }) });
    const { dialog } = await openPanel(client);
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Run demo' }));
    await within(dialog).findByText('Starting demo...');
    cleanup();
    const again = await openPanel(runnable(), { seen: true });
    await within(again.dialog).findByRole('button', { name: 'Run demo' });
    expect(within(again.dialog).queryByText(/cancels them/)).toBeNull();
  });

  it('says so when no workflow was found, or the search stopped at its limit', async () => {
    const client = fakeClient({ runs: [], workflows: { workflows: [], truncated: true } });
    render(h(App, appProps(client)));
    expect(await screen.findByText(/Run a workflow from here, or start one in a terminal/)).toBeTruthy();
    cleanup();
    const { dialog } = await openPanel(client);
    expect(await within(dialog).findByText(/No workflow file was found/)).toBeTruthy();
    expect(within(dialog).getByText(/the search stopped at its limit/)).toBeTruthy();
  });
});

describe('Stop (T-17, AC-09, AC-10, AC-13)', () => {
  it('offers Stop only for a live run this server started', async () => {
    render(h(App, appProps(fakeClient({ canStop: false }), '/runs/r1')));
    await screen.findByRole('heading', { name: /task-pipeline/ });
    expect(screen.queryByRole('button', { name: /Stop/ })).toBeNull();
    cleanup();
    render(
      h(App, appProps(fakeClient({ canStop: true, run: liveRun({ status: 'completed' }) }), '/runs/r1')),
    );
    await screen.findByRole('heading', { name: /task-pipeline/ });
    expect(screen.queryByRole('button', { name: /Stop/ })).toBeNull();
  });

  it('names the run and asks first; keeping it running sends nothing', async () => {
    const client = fakeClient({ canStop: true });
    render(h(App, appProps(client, '/runs/r1')));
    const stop = await screen.findByRole('button', { name: 'Stop the run of task-pipeline' });
    fireEvent.click(stop);
    const ask = await screen.findByRole('alertdialog', { name: 'Stop task-pipeline?' });
    await waitFor(() => expect(document.activeElement?.textContent).toBe('Stop task-pipeline?'));
    expect(ask.textContent).toContain('its worktree is removed');
    fireEvent.keyDown(ask, { key: 'Escape' });
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'Stop the run of task-pipeline' }),
    );
    expect(client.stops).toEqual([]);
  });

  it('stops on confirmation, says it is stopping, and goes when the run has ended', async () => {
    const client = fakeClient({ canStop: true });
    render(h(App, appProps(client, '/runs/r1')));
    fireEvent.click(await screen.findByRole('button', { name: 'Stop the run of task-pipeline' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Stop the run' }));
    expect(await screen.findByText('Stopping...')).toBeTruthy();
    expect(client.stops).toEqual(['r1']);
    act(() => client.push(liveRun({ status: 'cancelled', endedAt: T(31) })));
    await waitFor(() => expect(screen.queryByText('Stopping...')).toBeNull());
    expect(screen.queryByRole('button', { name: /Stop/ })).toBeNull();
  });

  it('says plainly when the run cannot be stopped from here', async () => {
    const client = fakeClient({ canStop: true, stopRun: { kind: 'refused', code: 'not_started_here' } });
    render(h(App, appProps(client, '/runs/r1')));
    fireEvent.click(await screen.findByRole('button', { name: 'Stop the run of task-pipeline' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Stop the run' }));
    expect((await screen.findByRole('alert')).textContent).toContain(
      'can only be stopped where it was started',
    );
  });
});

describe('the source view (T-10, T-11, AC-09 to AC-13)', () => {
  const TEXT = 'version: "1.0"\nname: demo\nsteps:\n  - id: a\n';
  const HASH = 'a'.repeat(64);
  const WF = {
    id: 'w1',
    name: 'demo',
    path: 'demo.workflow.ai.yml',
    project: 'shop',
    valid: true,
    problems: [],
  };
  const SOURCE: WorkflowSourceResponse = { workflow: WF, text: TEXT, contentHash: HASH, problems: [] };

  function editable(extra: Parameters<typeof fakeClient>[0] = {}) {
    return fakeClient({
      runs: RUNS,
      workflows: { workflows: [WF], truncated: false },
      source: SOURCE,
      check: () => [],
      ...extra,
    });
  }

  function open(client: FakeClient, confirm: (m: string) => boolean = () => true) {
    const props = appProps(client, `/workflows/${WF.id}`);
    const win = Object.assign(Object.create(window) as typeof window, {
      confirm,
      location: window.location,
      history: window.history,
      addEventListener: window.addEventListener.bind(window),
      removeEventListener: window.removeEventListener.bind(window),
    });
    render(h(App, { ...props, win, checkDelayMs: 5, pollMs: 5 }));
  }

  const editor = async () => (await screen.findByLabelText('The workflow file')) as HTMLTextAreaElement;

  it('opens from Edit in the Run panel, by an address of its own', async () => {
    const { dialog } = await openPanel(editable(), { edit: true });
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Edit demo' }));
    expect(window.location.pathname).toBe('/workflows/w1');
  });

  it('offers no Edit when the server does not open files', async () => {
    const { dialog } = await openPanel(
      fakeClient({ runs: RUNS, workflows: { workflows: [WF], truncated: false } }),
    );
    await within(dialog).findByRole('button', { name: 'Run demo' });
    expect(within(dialog).queryByRole('button', { name: 'Edit demo' })).toBeNull();
  });

  it('shows the text with line numbers and the file it is', async () => {
    open(editable());
    await editor();
    expect(screen.getByText('demo.workflow.ai.yml in shop')).toBeTruthy();
    const gutter = document.querySelector('.source-gutter');
    expect(gutter?.textContent).toBe('12345');
    expect(screen.getByText('No problems: indaba validate would accept this.')).toBeTruthy();
  });

  it('checks a draft after a pause and shows only the latest answer', async () => {
    const client = editable({
      check: (text) =>
        text.includes('[') ? [{ message: 'invalid YAML: at line 2, column 3', line: 2, column: 3 }] : [],
    });
    open(client);
    const area = await editor();
    fireEvent.change(area, { target: { value: `${TEXT}x: [` } });
    expect(await screen.findByText('Not saved yet.')).toBeTruthy();
    expect(await screen.findByRole('heading', { name: 'One problem' })).toBeTruthy();
    expect(client.checks.at(-1)).toBe(`${TEXT}x: [`);
  });

  it('puts the caret at a problem’s line and column', async () => {
    const client = editable({
      source: { ...SOURCE, problems: [{ message: 'invalid YAML: here', line: 2, column: 3 }] },
    });
    open(client);
    const area = await editor();
    fireEvent.click(await screen.findByRole('button', { name: 'Go to line 2: invalid YAML: here' }));
    expect(document.activeElement).toBe(area);
    expect(area.selectionStart).toBe(TEXT.indexOf('name') + 2);
  });

  it('indents with Tab, and lets Tab leave after Escape, so the keyboard is never trapped', async () => {
    open(editable());
    const area = await editor();
    area.focus();
    area.setSelectionRange(0, 0);
    expect(fireEvent.keyDown(area, { key: 'Tab' })).toBe(false);
    expect(area.value.startsWith('  version')).toBe(true);
    fireEvent.keyDown(area, { key: 'Escape' });
    expect(fireEvent.keyDown(area, { key: 'Tab' })).toBe(true);
  });

  it('saves against the hash it read, says so, and offers Run once the saved file is valid (AC-03, AC-09)', async () => {
    const client = editable();
    open(client);
    const area = await editor();
    const save = screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement;
    const run = screen.getByRole('button', { name: 'Run' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.change(area, { target: { value: `${TEXT}# note\n` } });
    expect(run.disabled).toBe(true);
    fireEvent.click(save);
    await waitFor(() => expect(client.saves).toEqual([{ text: `${TEXT}# note\n`, baseHash: HASH }]));
    expect(await screen.findByText('Saved.')).toBeTruthy();
    await waitFor(() => expect(run.disabled).toBe(false));
    // The next save starts from the new hash.
    fireEvent.change(area, { target: { value: `${TEXT}# again\n` } });
    fireEvent.click(save);
    await waitFor(() => expect(client.saves.at(-1)?.baseHash).toBe('d'.repeat(64)));
  });

  it('runs the saved workflow from its own Run, through the confirmation (AC-07)', async () => {
    const client = editable({
      startRun: (_id, hash) =>
        hash === undefined
          ? {
              kind: 'confirm',
              contentHash: HASH,
              use: {
                runners: ['shell'],
                commands: [],
                permissions: [],
                needsPerson: [],
                fullAccessSteps: [],
              },
            }
          : undefined,
    });
    open(client);
    await editor();
    fireEvent.click(screen.getByRole('button', { name: 'Run' }));
    const dialog = await screen.findByRole('dialog');
    expect(
      await within(dialog).findByRole('heading', { name: 'Before demo runs for the first time' }),
    ).toBeTruthy();
    expect(client.starts).toEqual([{ workflowId: 'w1' }]);
  });

  it('says a text saved with problems cannot run until they are fixed (C-01)', async () => {
    const client = editable({
      save: () => ({
        kind: 'saved',
        contentHash: 'e'.repeat(64),
        problems: [{ message: 'steps is missing' }],
      }),
    });
    open(client);
    const area = await editor();
    fireEvent.change(area, { target: { value: 'name: x\n' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Saved, with problems: it cannot run until they are fixed.')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Run' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('steps is missing')).toBeTruthy();
  });

  it('lets no check of an older draft replace what the save answered', async () => {
    let answerCheck: (problems: readonly WorkflowProblem[]) => void = () => undefined;
    const client = editable({
      save: () => ({
        kind: 'saved',
        contentHash: 'e'.repeat(64),
        problems: [{ message: 'steps is missing' }],
      }),
    });
    client.checkWorkflow = async (text) => {
      client.checks.push(text);
      return new Promise((resolve) => {
        answerCheck = resolve;
      });
    };
    open(client);
    const area = await editor();
    fireEvent.change(area, { target: { value: 'name: x\n' } });
    // The check of the draft starts, and has not answered when Save is pressed.
    await waitFor(() => expect(client.checks).toHaveLength(1));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('steps is missing')).toBeTruthy();
    await act(async () => answerCheck([]));
    expect(screen.getByText('steps is missing')).toBeTruthy();
  });

  it('shows a conflict with the disk’s version and lets the person choose (AC-04, AC-12)', async () => {
    const DISK = 'version: "1.0"\nname: theirs\nsteps: []\n';
    const client = editable({
      save: (_t, base) =>
        base === HASH
          ? { kind: 'changed', current: { text: DISK, contentHash: 'f'.repeat(64) } }
          : { kind: 'saved', contentHash: 'd'.repeat(64), problems: [] },
    });
    open(client);
    const area = await editor();
    fireEvent.change(area, { target: { value: `${TEXT}# mine\n` } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('The file changed on disk after you opened it');
    expect((within(alert).getByLabelText('The version on disk') as HTMLTextAreaElement).value).toBe(DISK);
    expect(area.value).toBe(`${TEXT}# mine\n`);
    fireEvent.click(within(alert).getByRole('button', { name: 'Keep mine and save' }));
    await waitFor(() =>
      expect(client.saves.at(-1)).toEqual({ text: `${TEXT}# mine\n`, baseHash: 'f'.repeat(64) }),
    );
    await waitFor(() =>
      expect(screen.queryByText('The file changed on disk after you opened it')).toBeNull(),
    );
  });

  it('takes the disk’s version when the person chooses it', async () => {
    const DISK = 'version: "1.0"\nname: theirs\nsteps: []\n';
    const client = editable({
      save: () => ({ kind: 'changed', current: { text: DISK, contentHash: 'f'.repeat(64) } }),
    });
    open(client);
    const area = await editor();
    fireEvent.change(area, { target: { value: 'mine' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Use the version on disk' }));
    await waitFor(() => expect(area.value).toBe(DISK));
    expect(screen.getByText('Saved.')).toBeTruthy();
  });

  it('says plainly when a save was refused, and keeps the person’s text', async () => {
    const client = editable({ save: () => ({ kind: 'refused', code: 'not_saved' }) });
    open(client);
    const area = await editor();
    fireEvent.change(area, { target: { value: 'mine' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect((await screen.findByRole('alert')).textContent).toContain(
      'The file could not be saved; it is as it was.',
    );
    expect(area.value).toBe('mine');
  });

  it('asks before leaving with unsaved changes, by Back or the header (AC-11)', async () => {
    const asked: string[] = [];
    let answer = false;
    open(editable(), (message) => {
      asked.push(message);
      return answer;
    });
    const area = await editor();
    fireEvent.click(screen.getByRole('link', { name: '← Workflows' }));
    expect(asked).toEqual([]);
    expect(window.location.pathname).toBe('/workflows');
    cleanup();
    open(editable(), (message) => {
      asked.push(message);
      return answer;
    });
    fireEvent.change(await editor(), { target: { value: 'changed' } });
    fireEvent.click(screen.getByRole('link', { name: '← Workflows' }));
    expect(asked).toHaveLength(1);
    expect(window.location.pathname).toBe('/workflows/w1');
    fireEvent.click(screen.getByRole('link', { name: 'Settings' }));
    expect(asked).toHaveLength(2);
    expect(window.location.pathname).toBe('/workflows/w1');
    answer = true;
    fireEvent.click(screen.getByRole('link', { name: 'Settings' }));
    expect(window.location.pathname).toBe('/settings');
    expect(area).toBeTruthy();
  });

  it('says why a file cannot be opened', async () => {
    open(
      editable({
        source: {
          kind: 'server',
          message: 'This workflow file is larger than 1 MiB, so the page does not open or save it.',
        },
      }),
    );
    expect((await screen.findByRole('alert')).textContent).toContain('larger than 1 MiB');
    expect(screen.queryByLabelText('The workflow file')).toBeNull();
  });
});

describe('the source view and the Run panel when things go wrong (test gaps)', () => {
  const TEXT = 'version: "1.0"\nname: demo\nsteps:\n  - id: a\n';
  const WF = {
    id: 'w1',
    name: 'demo',
    path: 'demo.workflow.ai.yml',
    project: 'shop',
    valid: true,
    problems: [],
  };
  const SOURCE: WorkflowSourceResponse = {
    workflow: WF,
    text: TEXT,
    contentHash: 'a'.repeat(64),
    problems: [],
  };
  const gone = new ApiFailure({ kind: 'unreachable' });

  function editable(extra: Parameters<typeof fakeClient>[0] = {}) {
    return fakeClient({
      runs: RUNS,
      workflows: { workflows: [WF], truncated: false },
      source: SOURCE,
      check: () => [],
      ...extra,
    });
  }
  function open(client: FakeClient) {
    render(h(App, { ...appProps(client, `/workflows/${WF.id}`), checkDelayMs: 5, pollMs: 5 }));
  }
  const editor = async () => (await screen.findByLabelText('The workflow file')) as HTMLTextAreaElement;

  it('asks for the address again when the token is refused while opening a file', async () => {
    open(editable({ source: { kind: 'unauthorized' } }));
    expect((await screen.findByRole('alert')).textContent).toContain('This page needs its address');
  });

  it('says the server stopped when a check of the draft cannot reach it', async () => {
    const client = editable();
    client.checkWorkflow = async () => {
      throw gone;
    };
    open(client);
    fireEvent.change(await editor(), { target: { value: `${TEXT}x: 1\n` } });
    expect((await screen.findByRole('alert')).textContent).toContain('The server stopped');
  });

  it('says the server stopped when a save cannot reach it, and shows Saving... meanwhile', async () => {
    let fail: () => void = () => undefined;
    const client = editable();
    client.saveWorkflowSource = () =>
      new Promise((_resolve, reject) => {
        fail = () => reject(gone);
      });
    open(client);
    fireEvent.change(await editor(), { target: { value: 'changed' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findAllByText('Saving...')).not.toHaveLength(0);
    await act(async () => fail());
    expect((await screen.findByRole('alert')).textContent).toContain('The server stopped');
  });

  it('has the browser ask before the tab closes with unsaved changes, and not once they are saved', async () => {
    open(editable());
    const area = await editor();
    const unload = () => {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(unload()).toBe(false);
    fireEvent.change(area, { target: { value: 'changed' } });
    await waitFor(() => expect(unload()).toBe(true));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByText('Saved.');
    // The listener goes in the effect after the render that says "Saved.": wait for it, as above.
    await waitFor(() => expect(unload()).toBe(false));
  });

  it('lets a Ctrl+click on Back open a new tab instead of leaving', async () => {
    open(editable());
    await editor();
    const back = screen.getByRole('link', { name: '← Workflows' });
    // The page leaves a modified click to the browser (a new tab): it does not prevent its default.
    expect(fireEvent.click(back, { ctrlKey: true })).toBe(true);
    // A plain click it handles itself.
    cleanup();
    open(editable());
    await editor();
    expect(fireEvent.click(screen.getByRole('link', { name: '← Workflows' }))).toBe(false);
  });

  it('scrolls the line numbers with the text', async () => {
    open(editable());
    const area = await editor();
    const gutter = document.querySelector('.source-gutter') as HTMLDivElement;
    area.scrollTop = 40;
    fireEvent.scroll(area);
    expect(gutter.scrollTop).toBe(area.scrollTop);
  });

  it('closes the Run panel opened from the editor and goes back to the text', async () => {
    open(editable({ startStatus: () => ({ state: 'starting' }) }));
    await editor();
    fireEvent.click(screen.getByRole('button', { name: 'Run' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(await editor()).toBeTruthy();
  });

  it('says the server stopped when a start, or the question after it, cannot reach it', async () => {
    const client = editable();
    client.startRun = async () => {
      throw gone;
    };
    const first = await openPanel(client);
    fireEvent.click(await within(first.dialog).findByRole('button', { name: 'Run demo' }));
    expect((await screen.findByRole('alert')).textContent).toContain('The server stopped');
    cleanup();
    const asking = editable();
    asking.startStatus = async () => {
      throw gone;
    };
    const second = await openPanel(asking);
    fireEvent.click(await within(second.dialog).findByRole('button', { name: 'Run demo' }));
    expect((await screen.findByRole('alert')).textContent).toContain('The server stopped');
  });

  it('brings focus back into the dialog with Shift+Tab when it has gone outside', async () => {
    const { dialog } = await openPanel(editable());
    await within(dialog).findByRole('button', { name: 'Run demo' });
    const outside = screen.getByRole('link', { name: 'Settings' });
    outside.focus();
    fireEvent.keyDown(dialog, { key: 'Tab', shiftKey: true });
    const buttons = [...dialog.querySelectorAll<HTMLElement>('button:not([disabled])')];
    expect(document.activeElement).toBe(buttons[buttons.length - 1]);
  });
});

describe('the reasoning of a step', () => {
  const graph = buildGraph(liveRun());
  const node = (id: string) => {
    const found = graph.nodes.find((n) => n.id === id);
    if (found === undefined) throw new Error(id);
    return found;
  };

  it('shows it as text in a section of its own, shut by default, apart from the output (AC-11)', () => {
    const hostile = `<img src=x onerror=${'alert'}(1)>`;
    const agent = {
      ...node('code'),
      step: step('code', {
        status: 'COMPLETED',
        output: ['the answer'],
        thoughts: [hostile, 'second line'],
        partialThought: 'tail',
      }),
    };
    const { container } = render(
      h(StepPanel, { node: agent, structureKnown: true, retriedBy: [], now: NOW }),
    );
    const details = container.querySelector('details.reasoning');
    expect(details).not.toBeNull();
    expect(details?.hasAttribute('open')).toBe(false);
    expect(details?.querySelector('img')).toBeNull();
    expect(details?.querySelector('pre')?.textContent).toBe(`${hostile}\nsecond line\ntail`);
    expect(screen.getByText('Reasoning')).toBeTruthy();
    // The output is in the box of lines, not a pre; the reasoning is the one pre.
    expect(container.querySelectorAll('pre')).toHaveLength(1);
    expect(container.querySelector('.output-box')?.textContent).toBe('the answer');
  });

  it('draws no section for a step that did not think', () => {
    const { container } = render(
      h(StepPanel, {
        node: { ...node('code'), step: step('code', { output: ['x'] }) },
        structureKnown: true,
        retriedBy: [],
        now: NOW,
      }),
    );
    expect(container.querySelector('details.reasoning')).toBeNull();
  });
});

describe('the output of a debate, one call at a time (specs/message-rendering, AC-05)', () => {
  const graph = buildGraph(liveRun());
  const node = (id: string) => {
    const found = graph.nodes.find((n) => n.id === id);
    if (found === undefined) throw new Error(id);
    return found;
  };
  const hostile = `<img src=x onerror=${'alert'}(1)>`;

  it('shows each call under a heading naming its participant, runner, model, round and message type', () => {
    const debate = {
      ...node('code'),
      step: step('code', {
        status: 'COMPLETED',
        output: ['PROPOSAL: use a map', `AGREEMENT: ${hostile}`],
        runners: [
          runner({ spanId: 'c1', participant: 'agent1', model: 'sonnet', round: 1 }),
          runner({ spanId: 'c2', participant: 'agent2', round: 1 }),
        ],
        blocks: [
          { spanId: 'c1', lines: ['PROPOSAL: use a map'], partialLine: '' },
          { spanId: 'c2', lines: [`AGREEMENT: ${hostile}`], partialLine: '' },
        ],
        blocksDropped: 2,
      }),
    };
    const { container } = render(
      h(StepPanel, { node: debate, structureKnown: true, retriedBy: [], now: NOW }),
    );
    fireEvent.click(screen.getByRole('checkbox', { name: 'Show source' }));
    const lines = [...container.querySelectorAll('.output-box .ln')].map((e) => e.textContent);
    expect(lines).toEqual([
      '── agent1 · claude-code (sonnet) · round 1 · PROPOSAL ──',
      'PROPOSAL: use a map',
      '── agent2 · claude-code · round 1 · AGREEMENT ──',
      `AGREEMENT: ${hostile}`,
    ]);
    expect(container.querySelector('img')).toBeNull();
    expect(screen.getByText('2 earlier calls were not kept.')).toBeTruthy();
  });

  it('shows a step of one call as one block of text, with no heading, as before', () => {
    const single = {
      ...node('code'),
      step: step('code', {
        status: 'COMPLETED',
        output: ['done'],
        runners: [runner({ spanId: 'c1' })],
        blocks: [{ spanId: 'c1', lines: ['done'], partialLine: '' }],
      }),
    };
    const { container } = render(
      h(StepPanel, { node: single, structureKnown: true, retriedBy: [], now: NOW }),
    );
    expect(container.querySelector('section.call')).toBeNull();
    expect(container.querySelector('.markdown')?.textContent).toBe('done');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Show source' }));
    expect(container.querySelector('.output-box .ln')?.textContent).toBe('done');
    expect(container.querySelectorAll('.output-box .ln')).toHaveLength(1);
  });
});

describe('the model notice (specs/model-mismatch-notice, C-02)', () => {
  const graph = buildGraph(liveRun());
  const node = (id: string) => {
    const found = graph.nodes.find((n) => n.id === id);
    if (found === undefined) throw new Error(id);
    return found;
  };

  it('says above a single call that the tool ran another model', () => {
    const single = {
      ...node('code'),
      step: step('code', {
        status: 'COMPLETED',
        output: ['done'],
        runners: [runner({ spanId: 'c1', requestedModel: 'haiku', model: 'claude-sonnet-5-5' })],
        blocks: [{ spanId: 'c1', lines: ['done'], partialLine: '' }],
      }),
    };
    const { container } = render(
      h(StepPanel, { node: single, structureKnown: true, retriedBy: [], now: NOW }),
    );
    expect(container.querySelector('p.note')?.textContent).toBe(
      'asked for haiku; claude-code ran claude-sonnet-5-5',
    );
  });

  it('keeps the notice when the call printed nothing (review finding)', () => {
    const silent = {
      ...node('code'),
      step: step('code', {
        status: 'FAILED',
        output: [],
        runners: [runner({ spanId: 'c1', requestedModel: 'haiku', model: 'claude-sonnet-5-5' })],
      }),
    };
    const { container } = render(
      h(StepPanel, { node: silent, structureKnown: true, retriedBy: [], now: NOW }),
    );
    expect(container.querySelector('p.note')?.textContent).toBe(
      'asked for haiku; claude-code ran claude-sonnet-5-5',
    );
    expect(screen.getByText('Nothing yet.')).toBeTruthy();
  });

  it('names the participant of a debate call whose model differs', () => {
    const debate = {
      ...node('code'),
      step: step('code', {
        status: 'COMPLETED',
        output: ['PROPOSAL: a', 'AGREEMENT: b'],
        runners: [
          runner({
            spanId: 'c1',
            participant: 'agent1',
            requestedModel: 'sonnet',
            model: 'claude-sonnet-5-5',
          }),
          runner({
            spanId: 'c2',
            participant: 'agent2',
            requestedModel: 'haiku',
            model: 'claude-sonnet-5-5',
          }),
        ],
        blocks: [
          { spanId: 'c1', lines: ['PROPOSAL: a'], partialLine: '' },
          { spanId: 'c2', lines: ['AGREEMENT: b'], partialLine: '' },
        ],
      }),
    };
    const { container } = render(
      h(StepPanel, { node: debate, structureKnown: true, retriedBy: [], now: NOW }),
    );
    // The notice names the participant, so it stays unambiguous above the one box of output.
    expect(container.querySelectorAll('p.note')).toHaveLength(1);
    expect(container.querySelector('p.note')?.textContent).toBe(
      'agent2: asked for haiku; claude-code ran claude-sonnet-5-5',
    );
  });

  it('renders ownership change requests on the step panel (AC-16)', () => {
    const ownedNode = {
      ...node('code'),
      step: step('code', { status: 'RUNNING' }),
    };
    const { container } = render(
      h(StepPanel, {
        node: ownedNode,
        structureKnown: true,
        retriedBy: [],
        now: NOW,
        ownershipRequests: [
          { id: '#2', stepId: 'code', owner: 'core', status: 'open', startedAt: T(1) },
          { id: '#3', stepId: 'code', owner: 'core', status: 'accepted', startedAt: T(2), endedAt: T(3) },
        ],
      }),
    );
    expect(container.textContent).toContain('Change requests');
    expect(container.textContent).toContain('#2 to owner core: open');
    expect(container.textContent).toContain('#3 to owner core: accepted');
  });
});

describe('the run page (specs/run-details-redesign)', () => {
  const FULL_ID = 'abcdef0123456789abcdef0123456789';
  const PIPELINE: WorkflowSummary = {
    id: 'w1',
    name: 'task-pipeline',
    path: 'ci/task.workflow.ai.yml',
    project: 'shop',
    valid: true,
    problems: [],
  };
  const registry = (...workflows: WorkflowSummary[]) => ({ workflows, truncated: false });
  const memory = () => {
    const kept = new Map<string, string>();
    return {
      kept,
      store: {
        getItem: (key: string) => kept.get(key) ?? null,
        setItem: (key: string, value: string) => {
          kept.set(key, value);
        },
      },
    };
  };
  const heading = () => screen.findByRole('heading', { level: 2, name: /task-pipeline/ });

  describe('the header (AC-01 to AC-04)', () => {
    it('shows the start, the duration and the id cut to 8 characters, and copies the whole id', async () => {
      const writeText = vi.fn().mockResolvedValue(undefined);
      vi.stubGlobal('navigator', { clipboard: { writeText } });
      render(h(App, appProps(fakeClient({}), `/runs/${FULL_ID}`)));
      await heading();
      expect(screen.getByText(/Started today 12:00, running for 30 s, run abcdef01…/)).toBeTruthy();
      expect(screen.getByRole('link', { name: '← Runs' })).toBeTruthy();
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Copy the whole run id' }));
      });
      expect(writeText).toHaveBeenCalledWith(FULL_ID);
      expect(screen.getByRole('button', { name: 'Copy the whole run id' }).textContent).toBe('Copied');
      vi.unstubAllGlobals();
    });

    it('says when the id could not be copied', async () => {
      vi.stubGlobal('navigator', {});
      render(h(App, appProps(fakeClient({}), `/runs/${FULL_ID}`)));
      await heading();
      fireEvent.click(screen.getByRole('button', { name: 'Copy the whole run id' }));
      expect(screen.getByRole('button', { name: 'Copy the whole run id' }).textContent).toBe(
        'Could not copy',
      );
      vi.unstubAllGlobals();
    });

    it('stops the duration counting while the tab is hidden, and catches up when it is shown', async () => {
      let t = NOW;
      const ticking = { now: () => t, timeZone: 'UTC' };
      const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
      render(h(App, { ...appProps(fakeClient({}), '/runs/r1'), clock: ticking, tickMs: 10 }));
      await heading();
      expect(screen.getByText(/running for 30 s/)).toBeTruthy();
      t += 60_000;
      await new Promise((resolve) => setTimeout(resolve, 60));
      expect(screen.getByText(/running for 30 s/)).toBeTruthy();
      hidden.mockReturnValue(false);
      await waitFor(() => expect(screen.getByText(/running for 1 min 30 s/)).toBeTruthy());
      t += 1000;
      await waitFor(() => expect(screen.getByText(/running for 1 min 31 s/)).toBeTruthy());
      hidden.mockReturnValue(true);
      t += 1000;
      act(() => {
        document.dispatchEvent(new Event('visibilitychange'));
      });
      expect(screen.getByText(/running for 1 min 31 s/)).toBeTruthy();
      hidden.mockReturnValue(false);
      act(() => {
        document.dispatchEvent(new Event('visibilitychange'));
      });
      await waitFor(() => expect(screen.getByText(/running for 1 min 32 s/)).toBeTruthy());
      hidden.mockRestore();
    });

    it('opens the workflow on the Graph tab when the registry has it', async () => {
      const client = fakeClient({ workflows: registry(PIPELINE), check: () => [] });
      render(h(App, appProps(client, '/runs/r1')));
      await heading();
      const edit = await screen.findByRole('button', { name: 'Edit workflow' });
      await waitFor(() => expect((edit as HTMLButtonElement).disabled).toBe(false));
      fireEvent.click(edit);
      expect(window.location.pathname).toBe('/workflows/w1');
      expect(window.location.search).toBe('?view=graph');
    });

    it('disables Edit workflow with the reason when the registry does not have the file or cannot open files', async () => {
      render(h(App, appProps(fakeClient({ workflows: registry(), check: () => [] }), '/runs/r1')));
      await heading();
      const edit = screen.getByRole('button', { name: 'Edit workflow' }) as HTMLButtonElement;
      expect(edit.disabled).toBe(true);
      expect(edit.title).toContain('not in the registry');
      cleanup();
      render(h(App, appProps(fakeClient({ workflows: registry(PIPELINE) }), '/runs/r1')));
      await heading();
      const unopened = screen.getByRole('button', { name: 'Edit workflow' }) as HTMLButtonElement;
      await waitFor(() => expect(unopened.disabled).toBe(true));
    });

    it('starts the workflow again through the start panel with its confirmations, and opens the new run', async () => {
      const client = fakeClient({
        run: liveRun({ status: 'failed', endedAt: T(31) }),
        workflows: registry(PIPELINE),
        readiness: () => undefined,
      });
      render(h(App, { ...appProps(client, '/runs/r1'), pollMs: 5 }));
      await heading();
      const runAgain = (await screen.findByRole('button', { name: 'Run again' })) as HTMLButtonElement;
      await waitFor(() => expect(runAgain.disabled).toBe(false));
      expect(runAgain.title).toBe('Starts the workflow again. The inputs of earlier runs are not replayed.');
      expect(runAgain.className).toBe('primary');
      fireEvent.click(runAgain);
      await waitFor(() => expect(client.starts).toHaveLength(1));
      expect(client.starts[0]?.workflowId).toBe('w1');
      await waitFor(() => expect(window.location.pathname).toBe('/runs/newer0000000000'));
    });

    it('closes the start panel without starting', async () => {
      const client = fakeClient({
        run: liveRun({ status: 'failed', endedAt: T(31) }),
        workflows: registry(PIPELINE),
        readiness: () => new Promise(() => undefined),
      });
      render(h(App, appProps(client, '/runs/r1')));
      await heading();
      const runAgain = (await screen.findByRole('button', { name: 'Run again' })) as HTMLButtonElement;
      await waitFor(() => expect(runAgain.disabled).toBe(false));
      fireEvent.click(runAgain);
      const dialog = await screen.findByRole('dialog');
      fireEvent.keyDown(dialog, { key: 'Escape' });
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(client.starts).toEqual([]);
    });

    it.each([
      ['while the run is running', liveRun(), registry(PIPELINE), 'still running'],
      [
        'when the workflow is not in the registry',
        liveRun({ status: 'failed' }),
        registry(),
        'not in the registry',
      ],
      [
        'when the workflow is invalid',
        liveRun({ status: 'failed' }),
        registry({ ...PIPELINE, valid: false, problems: ['x'] }),
        'has problems',
      ],
    ])('disables Run again %s, and says why', async (_name, run, workflows, reason) => {
      render(h(App, appProps(fakeClient({ run, workflows }), '/runs/r1')));
      await heading();
      const runAgain = (await screen.findByRole('button', { name: 'Run again' })) as HTMLButtonElement;
      await waitFor(() => expect(runAgain.title).toContain(reason));
      expect(runAgain.disabled).toBe(true);
    });

    it('picks the workflow whose last run is this run when several share a name', async () => {
      const other = { ...PIPELINE, id: 'w2', path: 'other.workflow.ai.yml' };
      const mine = {
        ...PIPELINE,
        id: 'w3',
        path: 'mine.workflow.ai.yml',
        lastRun: {
          runId: 'r1',
          startedAt: T(0),
          status: 'failed' as const,
          workflow: 'task-pipeline',
          cost: { usd: 0, unknown: 0, calls: 0 },
        },
      };
      expect(workflowOf([other, mine], 'task-pipeline', 'r1')?.id).toBe('w3');
      expect(workflowOf([other, mine], 'task-pipeline', 'zzz')?.id).toBe('w2');
      expect(workflowOf([other], 'unknown', 'r1')).toBeUndefined();
      expect(workflowOf(undefined, 'task-pipeline', 'r1')).toBeUndefined();
      expect(workflowOf([other], undefined, 'r1')).toBeUndefined();
    });

    it('makes Stop run the primary action of a running run, and Run again the primary one afterwards', async () => {
      const client = fakeClient({ canStop: true, workflows: registry(PIPELINE) });
      render(h(App, appProps(client, '/runs/r1')));
      const stop = await screen.findByRole('button', { name: 'Stop the run of task-pipeline' });
      expect(stop.textContent).toBe('Stop run');
      expect((screen.getByRole('button', { name: 'Run again' }) as HTMLButtonElement).className).toBe('');
      expect(screen.queryByRole('button', { name: /Resume/ })).toBeNull();
      act(() => client.push(liveRun({ status: 'failed', endedAt: T(31) })));
      await waitFor(() =>
        expect((screen.getByRole('button', { name: 'Run again' }) as HTMLButtonElement).className).toBe(
          'primary',
        ),
      );
    });
  });

  describe('the step graph (AC-05 to AC-08)', () => {
    it('collapses to its heading and a button, remembers it in the browser, and expands again', async () => {
      const { kept, store } = memory();
      const first = render(h(App, { ...appProps(fakeClient({}), '/runs/r1'), store }));
      await heading();
      const button = screen.getByRole('button', { name: 'Collapse graph' });
      expect(button.getAttribute('aria-expanded')).toBe('true');
      expect(document.querySelector('.graph-canvas')).not.toBeNull();
      fireEvent.click(button);
      const expand = screen.getByRole('button', { name: 'Expand graph' });
      expect(expand.getAttribute('aria-expanded')).toBe('false');
      expect(document.querySelector('.graph-canvas')).toBeNull();
      expect(kept.get('indaba.run.graphCollapsed')).toBe('true');
      first.unmount();
      render(h(App, { ...appProps(fakeClient({}), '/runs/r1'), store }));
      await heading();
      expect(document.querySelector('.graph-canvas')).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Expand graph' }));
      expect(document.querySelector('.graph-canvas')).not.toBeNull();
      expect(kept.get('indaba.run.graphCollapsed')).toBe('false');
    });
  });

  describe('the tries of a step (AC-09, AC-11)', () => {
    const open = async () => {
      render(h(App, appProps(fakeClient({}), '/runs/r1', '?step=code')));
      return within(await screen.findByRole('article'));
    };

    it('shows the tabs with a state word each, the newest open, and one try of the page at a time', async () => {
      const panel = await open();
      const tabs = panel.getAllByRole('tab');
      const { symbol } = stepLook('COMPLETED');
      expect(tabs.map((tab) => tab.textContent)).toEqual([
        `${symbol}Try 1, completed`,
        `${symbol}Try 2 · latest, completed`,
      ]);
      expect(tabs.map((tab) => tab.getAttribute('aria-selected'))).toEqual(['false', 'true']);
      expect(tabs.map((tab) => tab.tabIndex)).toEqual([-1, 0]);
      expect(panel.getByRole('tabpanel')).toBeTruthy();
      expect(panel.getByText('try 2 of 2')).toBeTruthy();
    });

    it('follows the ARIA tab pattern: arrows move and wrap, Home and End jump', async () => {
      const panel = await open();
      const [first, second] = panel.getAllByRole('tab');
      if (first === undefined || second === undefined) throw new Error('tabs');
      fireEvent.keyDown(second, { key: 'ArrowRight' });
      expect(first.getAttribute('aria-selected')).toBe('true');
      expect(document.activeElement).toBe(first);
      fireEvent.keyDown(first, { key: 'ArrowLeft' });
      expect(second.getAttribute('aria-selected')).toBe('true');
      fireEvent.keyDown(second, { key: 'Home' });
      expect(first.getAttribute('aria-selected')).toBe('true');
      fireEvent.keyDown(first, { key: 'End' });
      expect(second.getAttribute('aria-selected')).toBe('true');
      fireEvent.keyDown(second, { key: 'ArrowUp' });
      expect(first.getAttribute('aria-selected')).toBe('true');
      fireEvent.keyDown(first, { key: 'ArrowDown' });
      expect(second.getAttribute('aria-selected')).toBe('true');
      fireEvent.keyDown(second, { key: 'x' });
      expect(second.getAttribute('aria-selected')).toBe('true');
    });

    it('shows only the output of the shown try', async () => {
      const run = liveRun({
        steps: [
          step('build', {
            status: 'FAILED',
            attempts: 2,
            history: [attempt(1, 'FAILED', 0, 10, 'exit 2'), attempt(2, 'FAILED', 20, 30, 'exit 1')],
            runners: [
              runner({
                spanId: 'a',
                name: 'shell',
                operation: 'execute_tool',
                startedAt: T(1),
                endedAt: T(3),
                exitCode: 2,
              }),
              runner({
                spanId: 'b',
                name: 'shell',
                operation: 'execute_tool',
                startedAt: T(21),
                endedAt: T(25),
                exitCode: 1,
              }),
            ],
            blocks: [
              { spanId: 'a', lines: ['first try output'], partialLine: '' },
              { spanId: 'b', lines: ['second try output'], partialLine: '' },
            ],
            output: ['first try output', 'second try output'],
          }),
        ],
        structure: undefined,
      });
      render(h(App, appProps(fakeClient({ run }), '/runs/r1')));
      const panel = within(await screen.findByRole('article'));
      expect(panel.getByText('second try output')).toBeTruthy();
      expect(panel.queryByText('first try output')).toBeNull();
      fireEvent.click(panel.getByRole('tab', { name: /Try 1/ }));
      expect(panel.getByText('first try output')).toBeTruthy();
      expect(panel.queryByText('second try output')).toBeNull();
    });

    it('opens on the try that failed when the newest ended well after several failed', async () => {
      const run = liveRun({
        steps: [
          step('build', {
            status: 'COMPLETED',
            attempts: 3,
            history: [
              attempt(1, 'FAILED', 0, 4),
              attempt(2, 'ESCALATED', 5, 9),
              attempt(3, 'COMPLETED', 10, 12),
            ],
          }),
        ],
        structure: undefined,
      });
      render(h(App, appProps(fakeClient({ run }), '/runs/r1')));
      const panel = within(await screen.findByRole('article'));
      expect(panel.getByRole('tab', { name: /Try 2/ }).getAttribute('aria-selected')).toBe('true');
      expect(panel.getByText('try 2 of 3')).toBeTruthy();
    });

    it('goes back to the default try when the chosen one is gone from a bounded history', async () => {
      const client = fakeClient({});
      render(h(App, appProps(client, '/runs/r1', '?step=code')));
      const panel = within(await screen.findByRole('article'));
      fireEvent.click(panel.getByRole('tab', { name: /Try 1/ }));
      expect(panel.getByText('try 1 of 2')).toBeTruthy();
      act(() =>
        client.push(
          liveRun({
            steps: [
              step('code', {
                status: 'COMPLETED',
                attempts: 3,
                history: [attempt(2, 'COMPLETED', 15, 20), attempt(3, 'COMPLETED', 25, 30)],
              }),
            ],
          }),
        ),
      );
      await waitFor(() => expect(panel.getByText('try 3 of 2')).toBeTruthy());
    });
  });

  describe('what happened (AC-10)', () => {
    const shellRun = () =>
      liveRun({
        steps: [
          step('build', {
            status: 'FAILED',
            attempts: 1,
            history: [attempt(1, 'FAILED', 0, 10, 'exit 2')],
            runners: [
              runner({
                spanId: 'a',
                name: 'shell',
                operation: 'execute_tool',
                startedAt: T(1),
                endedAt: T(3),
                exitCode: 0,
              }),
              runner({
                spanId: 'b',
                name: 'shell',
                operation: 'execute_tool',
                startedAt: T(4),
                endedAt: T(9),
                exitCode: 2,
              }),
            ],
            blocks: [
              { spanId: 'a', lines: ['> install', 'ok'], partialLine: '' },
              { spanId: 'b', lines: ['> test', 'FAIL a.test.ts'], partialLine: '' },
            ],
            output: ['> install', 'ok', '> test', 'FAIL a.test.ts'],
          }),
        ],
        structure: undefined,
      });

    it('lists each command with its runner, exit code as a mark and a digit, and time', async () => {
      render(h(App, appProps(fakeClient({ run: shellRun() }), '/runs/r1')));
      const panel = within(await screen.findByRole('article'));
      const rows = panel.getAllByRole('row').slice(1);
      expect(rows.map((row) => row.textContent)).toEqual([
        '1shellshell✓ 0succeeded, 02 s',
        '2shellshell✗ 2failed, 25 s',
      ]);
      expect(rows[0]?.querySelector('.exit.ok')).not.toBeNull();
      expect(rows[1]?.querySelector('.exit.failed')).not.toBeNull();
      expect(panel.getAllByRole('button', { name: 'shell' })[0]?.title).toBe('shell');
    });

    it('selects a command and scrolls the output to where it begins', async () => {
      render(h(App, appProps(fakeClient({ run: shellRun() }), '/runs/r1')));
      const panel = within(await screen.findByRole('article'));
      expect(document.querySelector('.ln.focused')).toBeNull();
      const [, second] = panel.getAllByRole('button', { name: 'shell' });
      if (second === undefined) throw new Error('row');
      fireEvent.click(second);
      expect(second.getAttribute('aria-current')).toBe('true');
      // The call begins at its heading; its own output follows.
      expect(document.querySelector('.ln.focused')?.textContent).toBe('── shell ──');
      expect(document.querySelector('.ln.focused')?.nextElementSibling?.textContent).toBe('> test');
      expect(document.querySelectorAll('.output-box .ln')).toHaveLength(6);
    });

    it('says when no commands were recorded for the shown try', async () => {
      const run = liveRun({
        steps: [
          step('build', {
            status: 'COMPLETED',
            attempts: 2,
            history: [attempt(1, 'FAILED', 0, 10), attempt(2, 'COMPLETED', 20, 30)],
            runners: [runner({ spanId: 'a', startedAt: T(1), endedAt: T(3) })],
            blocks: [{ spanId: 'a', lines: ['x'], partialLine: '' }],
          }),
        ],
        structure: undefined,
      });
      render(h(App, appProps(fakeClient({ run }), '/runs/r1')));
      const panel = within(await screen.findByRole('article'));
      expect(panel.getByText('No commands were recorded for this step.')).toBeTruthy();
    });

    it('selects a call of an agent too, and keeps the failure policy under the output (AC-14)', async () => {
      const run = liveRun({
        steps: [
          step('code', {
            status: 'COMPLETED',
            attempts: 1,
            history: [attempt(1, 'COMPLETED', 0, 10)],
            runners: [runner({ spanId: 'a', startedAt: T(1), endedAt: T(3) })],
            blocks: [{ spanId: 'a', lines: ['reply'], partialLine: '' }],
          }),
        ],
        structure: [
          { id: 'code', dependsOn: [], onFailure: { action: 'retry_step', target: 'code', maxRetries: 2 } },
        ],
      });
      render(h(App, appProps(fakeClient({ run }), '/runs/r1')));
      const panel = within(await screen.findByRole('article'));
      fireEvent.click(panel.getByRole('button', { name: 'claude-code' }));
      expect(panel.getByText('Failure policy: retry up to 2 times, then escalate.')).toBeTruthy();
    });
  });

  describe('the step list (AC-16)', () => {
    it('shows a badge for a step with several tries and keeps them closed unless it is selected or in trouble', async () => {
      render(h(App, appProps(fakeClient({}), '/runs/r1')));
      const list = within(await screen.findByRole('list', { name: /Steps of this run/ }));
      expect(list.getAllByText('2 tries')).toHaveLength(2);
      // verify is the running step, so it is selected and open; code is neither, so it is closed.
      const toggles = list.getAllByRole('button', { name: /Show or hide the tries of/ });
      expect(toggles.map((t) => [t.getAttribute('aria-label'), t.getAttribute('aria-expanded')])).toEqual([
        ['Show or hide the tries of code', 'false'],
        ['Show or hide the tries of verify', 'true'],
      ]);
      expect(list.getByText('try 1')).toBeTruthy();
      expect(list.getAllByText(/^try \d$/)).toHaveLength(2);
      const code = toggles[0];
      if (code === undefined) throw new Error('toggle');
      fireEvent.click(code);
      expect(code.getAttribute('aria-expanded')).toBe('true');
      expect(list.getAllByText(/^try \d$/)).toHaveLength(4);
      fireEvent.click(code);
      expect(code.getAttribute('aria-expanded')).toBe('false');
      expect(list.getAllByText(/^try \d$/)).toHaveLength(2);
    });

    it('opens a step that failed or escalated, and shows no badge for a step that ran once', async () => {
      const run = liveRun({
        status: 'failed',
        steps: [
          step('one', { status: 'COMPLETED', attempts: 1, history: [attempt(1, 'COMPLETED', 0, 1)] }),
          step('two', {
            status: 'FAILED',
            attempts: 2,
            history: [attempt(1, 'FAILED', 2, 3), attempt(2, 'FAILED', 4, 5)],
          }),
        ],
        structure: undefined,
      });
      render(h(App, appProps(fakeClient({ run }), '/runs/r1', '?step=one')));
      const list = within(await screen.findByRole('list', { name: /Steps of this run/ }));
      expect(list.getAllByText('2 tries')).toHaveLength(1);
      expect(list.getAllByRole('button', { name: /Show or hide/ })).toHaveLength(1);
      expect(
        list.getByRole('button', { name: /Show or hide the tries of two/ }).getAttribute('aria-expanded'),
      ).toBe('true');
    });

    it('selects a step by its name, by keyboard', async () => {
      render(h(App, appProps(fakeClient({}), '/runs/r1')));
      const list = within(await screen.findByRole('list', { name: /Steps of this run/ }));
      const rfc = list.getByRole('button', { name: 'rfc' });
      rfc.focus();
      fireEvent.click(rfc);
      await waitFor(() => expect(window.location.search).toBe('?step=rfc'));
      expect(rfc.getAttribute('aria-current')).toBe('true');
    });
  });

  describe('the cost card (AC-17)', () => {
    it('explains in words, behind an (i) button, why the total is partial', async () => {
      render(h(App, appProps(fakeClient({}), '/runs/r1')));
      await heading();
      const info = screen.getByRole('button', { name: 'Why is the total partial or unknown?' });
      expect(info.getAttribute('aria-expanded')).toBe('false');
      expect(screen.queryByText(/have no price/)).toBeNull();
      fireEvent.click(info);
      expect(info.getAttribute('aria-expanded')).toBe('true');
      expect(
        screen.getByText(/1 of 2 model calls have no price, so the total counts only the others/),
      ).toBeTruthy();
      fireEvent.click(info);
      expect(screen.queryByText(/have no price/)).toBeNull();
    });

    it('says the cost is unknown, not zero, when no call had a price', async () => {
      const run = liveRun({ cost: { usd: 0, unknown: 2, calls: 2 } });
      render(h(App, appProps(fakeClient({ run }), '/runs/r1')));
      await heading();
      expect(screen.getAllByText('unknown').length).toBeGreaterThan(0);
      fireEvent.click(screen.getByRole('button', { name: 'Why is the total partial or unknown?' }));
      expect(screen.getByText(/None of the 2 model calls have a price/)).toBeTruthy();
    });

    it('says the one call has no price in the singular', async () => {
      const run = liveRun({ cost: { usd: 0, unknown: 1, calls: 1 } });
      render(h(App, appProps(fakeClient({ run }), '/runs/r1')));
      await heading();
      fireEvent.click(screen.getByRole('button', { name: 'Why is the total partial or unknown?' }));
      expect(screen.getByText(/None of the 1 model call has a price/)).toBeTruthy();
    });

    it('offers no (i) when every call has a price, and draws no budget', async () => {
      const run = liveRun({ cost: { usd: 0.5, unknown: 0, calls: 2 } });
      render(h(App, appProps(fakeClient({ run }), '/runs/r1')));
      await heading();
      expect(screen.queryByRole('button', { name: 'Why is the total partial or unknown?' })).toBeNull();
      expect(screen.queryByText(/Budget/)).toBeNull();
      expect(screen.getByText('$0.50')).toBeTruthy();
    });

    it('draws a bar for a step with a known cost and none for a step whose cost is unknown', async () => {
      render(h(App, appProps(fakeClient({}), '/runs/r1')));
      const table = within(
        await screen.findByRole('table', { name: 'The cost of each step that called a model' }),
      );
      const rows = table.getAllByRole('row').slice(1);
      expect(rows[0]?.querySelector('[role="img"]')?.getAttribute('aria-label')).toBe(
        '100% of the known cost',
      );
      expect(rows[1]?.querySelector('[role="img"]')).toBeNull();
      expect(screen.getByText(/share of the costs that are known/)).toBeTruthy();
    });
  });
});

describe('the Runs screen, redesigned (specs/runs-screen-redesign)', () => {
  const DEMO = {
    id: 'w1',
    name: 'release-notes',
    path: 'release.workflow.ai.yml',
    project: 'shop',
    valid: true,
    problems: [],
  };
  const MORE: readonly RunSummary[] = [
    ...RUNS.map((run) =>
      run.runId === 'older0000000000' ? { ...run, endedAt: T(14), goal: 'Write the release notes' } : run,
    ),
    {
      runId: 'broken0000000000',
      startedAt: T(5),
      endedAt: T(8),
      status: 'failed',
      workflow: 'deploy',
      stoppedAt: 'build',
      cost: { usd: 0, unknown: 0, calls: 0 },
    },
  ];
  const withStep: readonly RunSummary[] = MORE.map((run) =>
    run.runId === 'newer0000000000' ? { ...run, stoppedAt: 'write' } : run,
  );
  const rows = (): string[] =>
    within(screen.getByRole('grid', { name: 'Runs on this machine' }))
      .getAllByRole('link')
      .map((a) => a.textContent ?? '');
  const figure = (label: string): string =>
    within(screen.getByRole('group', { name: label })).getByText(
      (_, element) => element?.tagName === 'STRONG',
    ).textContent ?? '';

  it('shows the strip from every run of the workflow, and says at least when a cost is partial', async () => {
    render(h(App, appProps(fakeClient({ runs: withStep }))));
    await screen.findByRole('grid');
    expect(figure('Active runs')).toBe('1');
    expect(figure('Needs attention')).toBe('1');
    expect(figure('Success rate (7 days)')).toBe('33%');
    expect(figure('Total cost (7 days)')).toBe('at least $0.52');
  });

  it('reads "no finished runs" and "unknown" rather than 0%, and $0.00', async () => {
    const live: RunSummary = { ...(RUNS[1] as RunSummary), cost: { usd: 0, unknown: 2, calls: 2 } };
    render(h(App, appProps(fakeClient({ runs: [live] }))));
    await screen.findByRole('grid');
    expect(figure('Success rate (7 days)')).toBe('no finished runs');
    expect(figure('Total cost (7 days)')).toBe('unknown');
  });

  it('filters by state with pills one at a time, and the strip does not follow them', async () => {
    render(h(App, appProps(fakeClient({ runs: withStep }))));
    await screen.findByRole('grid');
    expect(rows()).toHaveLength(4);
    const all = screen.getByRole('button', { name: 'All' });
    expect(all.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Failed' }));
    expect(all.getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByRole('button', { name: 'Failed' }).getAttribute('aria-pressed')).toBe('true');
    expect(rows()).toEqual(['deploy']);
    expect(figure('Active runs')).toBe('1');
    expect(screen.getByText('1 of 4 runs')).toBeTruthy();
  });

  it('filters by workflow, and the strip follows the dropdown', async () => {
    render(h(App, appProps(fakeClient({ runs: withStep }))));
    await screen.findByRole('grid');
    const select = screen.getByRole('combobox', { name: 'Workflow' });
    expect([...select.querySelectorAll('option')].map((o) => o.textContent)).toEqual([
      'All workflows',
      'deploy',
      'release-notes',
      'task-pipeline',
    ]);
    fireEvent.change(select, { target: { value: 'release-notes' } });
    expect(rows()).toEqual(['release-notes']);
    expect(figure('Active runs')).toBe('0');
    expect(figure('Success rate (7 days)')).toBe('100%');
    fireEvent.change(select, { target: { value: '' } });
    expect(rows()).toHaveLength(4);
  });

  it('searches the run id, the workflow and the goal, and says so when nothing matches', async () => {
    render(h(App, appProps(fakeClient({ runs: withStep }))));
    await screen.findByRole('grid');
    const search = screen.getByRole('searchbox', { name: 'Search by run id, workflow or goal' });
    fireEvent.change(search, { target: { value: 'BROKEN00' } });
    expect(rows()).toEqual(['deploy']);
    fireEvent.change(search, { target: { value: 'release notes' } });
    expect(rows()).toEqual(['release-notes']);
    fireEvent.change(search, { target: { value: 'zzz' } });
    expect(await screen.findByText('No run matches.')).toBeTruthy();
    expect(screen.queryByRole('grid')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(rows()).toHaveLength(4);
  });

  it('shows the goal under the name and the step after the state, only where the run says so', async () => {
    render(h(App, appProps(fakeClient({ runs: withStep }))));
    const grid = await screen.findByRole('grid');
    expect(within(grid).getByText('Write the release notes').getAttribute('title')).toBe(
      'Write the release notes',
    );
    expect(within(grid).getByText('@ write').getAttribute('title')).toBe('at step write');
    expect(within(grid).getByText('@ build')).toBeTruthy();
    expect(within(grid).queryByText(/@ .*older/)).toBeNull();
    expect(within(grid).getAllByText(/^@ /)).toHaveLength(2);
  });

  it('shows the duration of a finished run, of a running run, and a dash for a run with no end', async () => {
    render(h(App, appProps(fakeClient({ runs: withStep }))));
    const grid = await screen.findByRole('grid');
    expect(within(grid).getByText('14 s')).toBeTruthy(); // older: T(0) to T(14)
    expect(within(grid).getByText('3 s')).toBeTruthy(); // broken: T(5) to T(8)
    expect(within(grid).getByText('10 s')).toBeTruthy(); // running: T(20) to now, T(30)
    expect(within(grid).getByText('–')).toBeTruthy(); // escalated with no end
  });

  it('copies the whole run id from its button without opening the run', async () => {
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(window.navigator, 'clipboard', { value: { writeText }, configurable: true });
    render(h(App, appProps(fakeClient({ runs: withStep }))));
    const grid = await screen.findByRole('grid');
    fireEvent.click(within(grid).getByRole('button', { name: 'Copy the run id broken0000000000' }));
    expect(writeText).toHaveBeenCalledWith('broken0000000000');
    expect(await within(grid).findByText('Copied')).toBeTruthy();
    expect(window.location.pathname).toBe('/');
    expect(within(grid).getByText('broken00…').getAttribute('title')).toBe('broken0000000000');
  });

  it('says so when the id cannot be copied', async () => {
    Object.defineProperty(window.navigator, 'clipboard', {
      value: {
        writeText: async () => {
          throw new Error('refused');
        },
      },
      configurable: true,
    });
    render(h(App, appProps(fakeClient({ runs: withStep }))));
    const grid = await screen.findByRole('grid');
    fireEvent.click(within(grid).getByRole('button', { name: 'Copy the run id broken0000000000' }));
    expect(await within(grid).findByText('The run id could not be copied.')).toBeTruthy();
    Object.defineProperty(window.navigator, 'clipboard', { value: undefined, configurable: true });
    fireEvent.click(within(grid).getByRole('button', { name: 'Copy the run id older0000000000' }));
    expect(await within(grid).findAllByText('The run id could not be copied.')).not.toHaveLength(0);
  });

  it('counts up the duration of a running run each second, and stops while the tab is hidden', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    try {
      let t = NOW;
      const ticking = { now: () => t, timeZone: 'UTC' };
      render(h(App, { ...appProps(fakeClient({ runs: withStep })), clock: ticking }));
      const grid = await screen.findByRole('grid');
      expect(within(grid).getByText('10 s')).toBeTruthy();
      t += 5000;
      act(() => {
        vi.advanceTimersByTime(1000);
      });
      expect(within(grid).getByText('15 s')).toBeTruthy();
      Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
      act(() => {
        document.dispatchEvent(new Event('visibilitychange'));
      });
      t += 5000;
      act(() => {
        vi.advanceTimersByTime(3000);
      });
      expect(within(grid).getByText('15 s')).toBeTruthy();
      Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
      act(() => {
        document.dispatchEvent(new Event('visibilitychange'));
      });
      expect(within(grid).getByText('20 s')).toBeTruthy();
    } finally {
      Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
      vi.useRealTimers();
    }
  });

  describe('row actions', () => {
    const runnable = (extra: Parameters<typeof fakeClient>[0] = {}) =>
      fakeClient({ runs: withStep, workflows: { workflows: [DEMO], truncated: false }, ...extra });

    it('offers no action on a read-only server', async () => {
      render(h(App, appProps(fakeClient({ runs: withStep }))));
      const grid = await screen.findByRole('grid');
      expect(within(grid).queryByRole('button', { name: /^Stop/ })).toBeNull();
      expect(within(grid).queryByRole('button', { name: /^Run .* again$/ })).toBeNull();
    });

    it('stops a running run it started, after asking, and says it is stopping', async () => {
      const client = runnable({ canStop: true });
      render(h(App, appProps(client)));
      fireEvent.click(await screen.findByRole('button', { name: 'Stop the run of task-pipeline' }));
      const dialog = await screen.findByRole('dialog', { name: 'Stop task-pipeline?' });
      expect(window.location.pathname).toBe('/');
      fireEvent.click(within(dialog).getByRole('button', { name: 'Keep it running' }));
      expect(client.stops).toEqual([]);
      fireEvent.click(screen.getByRole('button', { name: 'Stop the run of task-pipeline' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Stop the run' }));
      expect(await screen.findByText('Stopping...')).toBeTruthy();
      expect(client.stops).toEqual(['newer0000000000']);
    });

    it('takes "Stopping..." away when the run is no longer running', async () => {
      const client = runnable({ canStop: true });
      render(h(App, appProps(client)));
      fireEvent.click(await screen.findByRole('button', { name: 'Stop the run of task-pipeline' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Stop the run' }));
      expect(await screen.findByText('Stopping...')).toBeTruthy();
      client.runs = async () =>
        withStep.map((run) =>
          run.runId === 'newer0000000000' ? { ...run, status: 'cancelled' as const, endedAt: T(25) } : run,
        );
      act(() => client.announce({ id: 2, kind: 'run_ended', run: withStep[1] as RunSummary }));
      await waitFor(() => expect(screen.queryByText('Stopping...')).toBeNull());
    });

    it('disables Stop with the reason for a run this server did not start, and shows a refusal', async () => {
      render(h(App, appProps(runnable({ canStop: false }))));
      const stop = await screen.findByRole('button', { name: 'Stop the run of task-pipeline' });
      expect((stop as HTMLButtonElement).disabled).toBe(true);
      expect(stop.getAttribute('title')).toBe('Only a run this server started can be stopped here.');
      cleanup();
      render(
        h(App, appProps(runnable({ canStop: true, stopRun: { kind: 'refused', code: 'not_started_here' } }))),
      );
      fireEvent.click(await screen.findByRole('button', { name: 'Stop the run of task-pipeline' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Stop the run' }));
      expect((await screen.findByRole('alert')).textContent).toContain(
        'can only be stopped where it was started',
      );
      cleanup();
      render(h(App, appProps(runnable({ canStop: true, stopRun: { kind: 'refused', code: 'other' } }))));
      fireEvent.click(await screen.findByRole('button', { name: 'Stop the run of task-pipeline' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Stop the run' }));
      expect((await screen.findByRole('alert')).textContent).toContain('could not be stopped');
    });

    it('runs a finished run again through the Run panel, with its confirmations, without opening the run', async () => {
      const client = runnable({ canStop: true });
      render(h(App, { ...appProps(client), pollMs: 5 }));
      fireEvent.click(await screen.findByRole('button', { name: 'Run release-notes again' }));
      expect(window.location.pathname).toBe('/');
      await screen.findByRole('dialog');
      await waitFor(() => expect(client.looks.map((look) => look.id)).toContain('w1'));
    });

    it('explains why a finished run cannot be run again', async () => {
      render(h(App, appProps(runnable())));
      const grid = await screen.findByRole('grid');
      const missing = await within(grid).findByRole('button', { name: 'Run deploy again' });
      expect((missing as HTMLButtonElement).disabled).toBe(true);
      expect(missing.getAttribute('title')).toContain('no longer in the registry');
      cleanup();
      const broken = { ...DEMO, valid: false, problems: ['no runner'] };
      render(
        h(
          App,
          appProps(fakeClient({ runs: withStep, workflows: { workflows: [broken], truncated: false } })),
        ),
      );
      const invalid = await screen.findByRole('button', { name: 'Run release-notes again' });
      expect((invalid as HTMLButtonElement).disabled).toBe(true);
      expect(invalid.getAttribute('title')).toContain('has problems');
      cleanup();
      const twin = { ...DEMO, id: 'w2', path: 'other/release.workflow.ai.yml' };
      render(
        h(
          App,
          appProps(fakeClient({ runs: withStep, workflows: { workflows: [DEMO, twin], truncated: false } })),
        ),
      );
      const same = await screen.findByRole('button', { name: 'Run release-notes again' });
      expect(same.getAttribute('title')).toContain('More than one workflow');
    });

    it('says on Run again that the earlier inputs are not replayed, and goes through the Run panel', async () => {
      const client = runnable();
      render(h(App, { ...appProps(client), pollMs: 5 }));
      const again = await screen.findByRole('button', { name: 'Run release-notes again' });
      expect(again.textContent).toBe('Run again');
      expect(again.getAttribute('title')).toContain('not replayed');
      fireEvent.click(again);
      await screen.findByRole('dialog');
      // The same path as Run: the panel looks at what the workflow needs, and nothing of the earlier run is sent.
      await waitFor(() => expect(client.looks.map((look) => look.id)).toContain('w1'));
      expect(client.starts.every((start) => start.workflowId === 'w1' && start.confirmed === undefined)).toBe(
        true,
      );
    });

    it('shows a run with no goal as the workflow name alone, with no empty subtitle line', async () => {
      render(h(App, appProps(fakeClient({ runs: withStep }))));
      const grid = await screen.findByRole('grid');
      const plain = within(grid).getByText('task-pipeline').closest('.run-name');
      expect(plain?.querySelector('.run-goal')).toBeNull();
      expect(plain?.children).toHaveLength(1);
      const withGoal = within(grid).getByText('release-notes').closest('.run-name');
      expect(withGoal?.querySelector('.run-goal')?.textContent).toBe('Write the release notes');
    });

    it('offers no Run again for a run that did not name its workflow', async () => {
      render(h(App, appProps(runnable())));
      await screen.findByRole('button', { name: 'Run release-notes again' });
      expect(screen.queryByRole('button', { name: 'Run unnamed again' })).toBeNull();
    });
  });
});

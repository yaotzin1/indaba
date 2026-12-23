// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { EditorResponse, JsonObject, WorkflowEdit } from '@indaba/core';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createElement as h } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type AssistantApi, proposedStepIds } from '../src/assistant-api.js';
import type { Client } from '../src/client.js';
import {
  buildWorkflowGraph,
  MAX_ROW_WIDTH,
  markNew,
  NODE_HEIGHT,
  NODE_WIDTH,
  type RunGraph,
  withProposedSteps,
  wrapRows,
} from '../src/graph-model.js';
import { messages } from '../src/messages.js';
import { openingX, routeLabelAt, routePath, stepZoom, ZOOM_MAX, ZOOM_MIN } from '../src/ui/RunGraph.js';
import { SourceScreen } from '../src/ui/SourceScreen.js';
import type { Store } from '../src/ui/theme.js';
import {
  DEFAULT_VIEW_SETTINGS,
  effectiveDirection,
  readViewSettings,
  writeViewSettings,
} from '../src/view-settings.js';

afterEach(cleanup);

/** specs/graph-view-controls: the stored choices, the wrapped layout, the toolbar, the cards and the New mark. */

function memoryStore(initial: Record<string, string> = {}): Store & { readonly data: Map<string, string> } {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
  };
}

const refusing: Store = {
  getItem: () => {
    throw new Error('blocked');
  },
  setItem: () => {
    throw new Error('blocked');
  },
};

describe('the stored view settings (AC-02, AC-03)', () => {
  it('reads nothing, bad JSON, a non-object and a refusing store as the default', () => {
    expect(readViewSettings(undefined)).toEqual(DEFAULT_VIEW_SETTINGS);
    expect(readViewSettings(memoryStore())).toEqual(DEFAULT_VIEW_SETTINGS);
    expect(readViewSettings(memoryStore({ 'indaba.graph-view': '{nope' }))).toEqual(DEFAULT_VIEW_SETTINGS);
    expect(readViewSettings(memoryStore({ 'indaba.graph-view': '[1]' }))).toEqual(DEFAULT_VIEW_SETTINGS);
    expect(readViewSettings(memoryStore({ 'indaba.graph-view': '7' }))).toEqual(DEFAULT_VIEW_SETTINGS);
    expect(readViewSettings(refusing)).toEqual(DEFAULT_VIEW_SETTINGS);
  });

  it('ignores a direction that is neither word and keeps the grid choice', () => {
    const stored = JSON.stringify({ direction: 'diagonal', grid: false });
    expect(readViewSettings(memoryStore({ 'indaba.graph-view': stored }))).toEqual({ grid: false });
    expect(readViewSettings(memoryStore({ 'indaba.graph-view': '{"grid":"no"}' }))).toEqual({ grid: true });
  });

  it('round-trips a choice, and a refusing store does not throw', () => {
    const store = memoryStore();
    writeViewSettings(store, { direction: 'vertical', grid: false });
    expect(readViewSettings(store)).toEqual({ direction: 'vertical', grid: false });
    writeViewSettings(store, { grid: true });
    expect(store.data.get('indaba.graph-view')).toBe('{"grid":true}');
    expect(() => writeViewSettings(refusing, { grid: true })).not.toThrow();
    expect(() => writeViewSettings(undefined, { grid: true })).not.toThrow();
  });

  it('defaults to the screen width until a choice is made, and then holds on every width', () => {
    expect(effectiveDirection({ grid: true }, false)).toBe('horizontal');
    expect(effectiveDirection({ grid: true }, true)).toBe('vertical');
    expect(effectiveDirection({ direction: 'horizontal', grid: true }, true)).toBe('horizontal');
    expect(effectiveDirection({ direction: 'vertical', grid: true }, false)).toBe('vertical');
  });
});

const chain = (count: number, extra: (i: number) => JsonObject = () => ({})): JsonObject => ({
  version: '1.0',
  steps: Array.from({ length: count }, (_, i) => ({
    id: `s${i}`,
    runner: 'shell',
    commands: ['x'],
    ...(i === 0 ? {} : { depends_on: [`s${i - 1}`] }),
    ...extra(i),
  })),
});

const overlaps = (graph: RunGraph, a: { x: number; y: number }, b: { x: number; y: number }): boolean =>
  graph.nodes.some((node) => {
    const left = Math.min(a.x, b.x);
    const right = Math.max(a.x, b.x);
    const top = Math.min(a.y, b.y);
    const bottom = Math.max(a.y, b.y);
    return right > node.x && left < node.x + NODE_WIDTH && bottom > node.y && top < node.y + NODE_HEIGHT;
  });

describe('the wrapped horizontal layout (AC-05 to AC-07)', () => {
  it('keeps a graph that fits in one row, and never wraps the vertical direction', () => {
    const short = buildWorkflowGraph(chain(5), [], 'LR');
    expect(new Set(short.nodes.map((n) => n.y)).size).toBe(1);
    expect(short.edges.every((e) => e.bends === undefined)).toBe(true);
    expect(wrapRows(short, MAX_ROW_WIDTH)).toBe(short);
    const column = buildWorkflowGraph(chain(14), [], 'TB');
    expect(column.nodes.every((n) => n.x === column.nodes[0]?.x)).toBe(true);
    expect(wrapRows(column, 100)).toBe(column);
  });

  it('cuts a long chain into rows of whole ranks that start under each other', () => {
    const graph = buildWorkflowGraph(chain(14), [], 'LR');
    const rows = [...new Set(graph.nodes.map((n) => n.y))];
    expect(rows).toHaveLength(3);
    expect(graph.width).toBeLessThanOrEqual(MAX_ROW_WIDTH);
    // Six ranks fit in 1,600 px; the order of the ranks is kept and each row starts at the left.
    const perRow = rows.map((y) => graph.nodes.filter((n) => n.y === y).map((n) => n.id));
    expect(perRow[0]).toEqual(['s0', 's1', 's2', 's3', 's4', 's5']);
    expect(perRow[1]).toEqual(['s6', 's7', 's8', 's9', 's10', 's11']);
    expect(perRow[2]).toEqual(['s12', 's13']);
    expect(graph.nodes.find((n) => n.id === 's6')?.x).toBe(0);
    expect(graph.nodes.find((n) => n.id === 's12')?.x).toBe(0);
    expect(graph.height).toBeGreaterThan(rows[2] ?? 0);
  });

  it('never splits a rank: parallel steps stay in the row of their rank', () => {
    const doc: JsonObject = {
      version: '1.0',
      steps: [
        ...Array.from({ length: 8 }, (_, i) => ({
          id: `a${i}`,
          runner: 'shell',
          commands: ['x'],
          ...(i === 0 ? {} : { depends_on: [`a${i - 1}`] }),
        })),
        { id: 'b3', runner: 'shell', commands: ['x'], depends_on: ['a2'] },
        { id: 'b7', runner: 'shell', commands: ['x'], depends_on: ['a6'] },
      ],
    };
    const graph = buildWorkflowGraph(doc, [], 'LR');
    const row = (id: string): number | undefined => graph.nodes.find((n) => n.id === id)?.y;
    const sameRank = graph.nodes.filter((n) => n.x === graph.nodes.find((m) => m.id === 'a3')?.x);
    expect(new Set(sameRank.map((n) => n.y)).size).toBe(sameRank.length);
    expect(sameRank.map((n) => n.id).sort()).toEqual(['a3', 'b3']);
    expect(row('a3')).toBeLessThan(row('a7') ?? 0);
  });

  it('gives the same positions for the same workflow every time', () => {
    const first = buildWorkflowGraph(chain(14), [], 'LR');
    const second = buildWorkflowGraph(chain(14), [], 'LR');
    expect(second).toEqual(first);
  });

  it('draws a route between rows through the gaps, never over a card', () => {
    const graph = buildWorkflowGraph(
      chain(14, (i) =>
        i === 13 ? { on_failure: { action: 'retry_step', target: 's1', max_retries: 2 } } : {},
      ),
      [],
      'LR',
    );
    const crossing = graph.edges.filter((e) => e.bends !== undefined);
    // Two steps of the chain join their neighbour in the next row, and the failure route goes from row 3 to row 1.
    expect(crossing.map((e) => e.id).sort()).toEqual(['failure:s13->s1', 'waits:s11->s12', 'waits:s5->s6']);
    for (const edge of crossing) {
      const bends = edge.bends ?? [];
      for (let i = 1; i < bends.length; i += 1) {
        const a = bends[i - 1];
        const b = bends[i];
        expect(a !== undefined && b !== undefined && !overlaps(graph, a, b)).toBe(true);
      }
    }
    // A route of waiting and a failure route never share a lane, so neither hides the other.
    const lanes = (id: string): Set<number> =>
      new Set((graph.edges.find((e) => e.id === id)?.bends ?? []).map((p) => p.y));
    const waitsLanes = lanes('waits:s5->s6');
    expect([...lanes('failure:s13->s1')].some((y) => waitsLanes.has(y))).toBe(false);
    // A step's neighbour in the same row keeps the ordinary edge.
    expect(graph.edges.find((e) => e.id === 'waits:s0->s1')?.bends).toBeUndefined();
  });

  it('routes a dependency that skips a row through the margin at the left', () => {
    const doc = chain(14, (i) => (i === 13 ? { depends_on: ['s12', 's2'] } : {}));
    const graph = buildWorkflowGraph(doc, [], 'LR');
    const skip = graph.edges.find((e) => e.id === 'waits:s2->s13');
    expect(skip?.bends?.some((p) => p.x < 0)).toBe(true);
  });

  it('leaves an edge alone when a step has no place or the target is in an earlier row', () => {
    const graph = buildWorkflowGraph(chain(14), [], 'LR');
    const odd: RunGraph = {
      ...graph,
      edges: [
        ...graph.edges,
        { id: 'waits:s13->s0', source: 's13', target: 's0', kind: 'waits', done: false },
        { id: 'waits:ghost->s0', source: 'ghost', target: 's0', kind: 'waits', done: false },
      ],
    };
    const wrapped = wrapRows({ ...odd, nodes: graph.nodes.map((n) => ({ ...n })) }, 800);
    expect(wrapped.edges.find((e) => e.id === 'waits:s13->s0')?.bends).toBeUndefined();
    expect(wrapped.edges.find((e) => e.id === 'waits:ghost->s0')?.bends).toBeUndefined();
  });

  it('returns an empty graph unchanged', () => {
    const empty = buildWorkflowGraph({ version: '1.0', steps: [] }, [], 'LR');
    expect(wrapRows(empty, 10)).toBe(empty);
  });
});

describe('the failure label (AC-07)', () => {
  it('reads as one sentence with the retries as recorded', () => {
    const words = messages.graph.card;
    expect(words.edgeRetry('verify_fixes', 'fix', 2)).toBe(
      'If verify_fixes fails: retry fix (up to 2 times)',
    );
    expect(words.edgeRetry('a', 'b', 1)).toBe('If a fails: retry b (up to 1 time)');
    expect(words.edgeRetry('approval_gate', 'review', 0)).toBe('If approval_gate fails: return to review');
  });
});

describe('what a card says of its step (AC-12)', () => {
  it('gives the kind, the goal or role as one line, and the number of commands', () => {
    const doc: JsonObject = {
      version: '1.0',
      roles: { writer: { runner: 'claude-code' }, critic: { runner: 'claude-code' } },
      steps: [
        { id: 'plan', runner: 'claude-code', goal: 'Write the plan\nfor the site.' },
        { id: 'build', runner: 'shell', commands: ['a', 'b', 'c'] },
        { id: 'ask', runner: 'openrouter', goal: 'Summarise' },
        { id: 'decide', role: 'writer', consensus_with: ['critic'], decision_type: 'consensus' },
        { id: 'gate' },
        { id: 'by-role', role: 'writer' },
      ],
    };
    const graph = buildWorkflowGraph(doc, [], 'LR', new Set(['openrouter']));
    const meta = (id: string) => graph.nodes.find((n) => n.id === id)?.draft;
    expect(meta('plan')).toMatchObject({ kind: 'agent', subtitle: 'Write the plan for the site.' });
    expect(meta('build')).toMatchObject({ kind: 'shell', commandCount: 3 });
    expect(meta('ask')).toMatchObject({ kind: 'api', subtitle: 'Summarise' });
    expect(meta('decide')).toMatchObject({ kind: 'debate', subtitle: 'writer' });
    expect(meta('gate')).toMatchObject({ kind: 'control', subtitle: '' });
    expect(meta('by-role')).toMatchObject({ kind: 'agent', subtitle: 'writer' });
    expect(meta('plan')?.commandCount).toBeUndefined();
  });
});

describe('the steps of a pending proposal (AC-14)', () => {
  const add = (id: unknown): WorkflowEdit => ({ op: 'addStep', step: { id: id as string, runner: 'shell' } });

  it('names the ids that addStep edits add, once each, and nothing else', () => {
    const edits: WorkflowEdit[] = [
      add('c'),
      add('c'),
      add(''),
      add(7),
      { op: 'removeStep', id: 'a' },
      { op: 'set', path: ['name'], value: 'x' },
      add('d'),
    ];
    expect([...proposedStepIds(edits)]).toEqual(['c', 'd']);
    expect(proposedStepIds([]).size).toBe(0);
  });

  it('adds them to a copy of the draft, leaves out an id that exists, and marks them New', () => {
    const doc = chain(2);
    const edits = [add('s1'), add('fresh'), add('fresh')];
    const preview = withProposedSteps(doc, edits);
    expect([...preview.added]).toEqual(['fresh']);
    expect((preview.value['steps'] as JsonObject[]).map((s) => s['id'])).toEqual(['s0', 's1', 'fresh']);
    expect((doc['steps'] as JsonObject[]).length).toBe(2);
    expect(withProposedSteps(doc, []).value).toBe(doc);
    const graph = markNew(buildWorkflowGraph(preview.value, [], 'LR'), preview.added);
    expect(graph.nodes.map((n) => n.draft?.isNew === true)).toEqual([false, false, true]);
    const plain = buildWorkflowGraph(doc, [], 'LR');
    expect(markNew(plain, new Set())).toBe(plain);
  });
});

describe('the zoom and the routes of the canvas (AC-08, AC-09)', () => {
  it('moves in steps of 25% between 25% and 200%', () => {
    expect(stepZoom(1, 1)).toBe(1.25);
    expect(stepZoom(1, -1)).toBe(0.75);
    expect(stepZoom(0.8, 1)).toBe(1);
    expect(stepZoom(0.8, -1)).toBe(0.75);
    expect(stepZoom(ZOOM_MAX, 1)).toBe(ZOOM_MAX);
    expect(stepZoom(ZOOM_MIN, -1)).toBe(ZOOM_MIN);
  });

  it('draws a straight path through the points and puts the label on the longest level run', () => {
    const points = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 50 },
      { x: 110, y: 50 },
    ];
    expect(routePath(points)).toBe('M 0 0 L 10 0 L 10 50 L 110 50');
    expect(routeLabelAt(points)).toEqual({ x: 60, y: 50 });
    expect(routeLabelAt([])).toEqual({ x: 0, y: 0 });
  });
});

const INFO: EditorResponse = {
  schema: JSON.parse(
    readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'workflow-schema.json'), 'utf8'),
  ) as JsonObject,
  catalog: {
    catalog: 1,
    runners: [{ name: 'shell', description: 'Runs command lines.' }],
    guards: [],
    arbiters: [],
    voters: [],
    prompts: [],
    values: { decisionTypes: [], isolation: [], failureActions: [], mcpPolicies: [], promptAdditions: [] },
  },
};

const DOC: JsonObject = {
  version: '1.0',
  name: 'site',
  steps: [
    { id: 'a', runner: 'shell', commands: ['x', 'y', 'z'] },
    { id: 'b', runner: 'shell', commands: ['y'], depends_on: ['a'], goal: 'Check the build' },
  ],
};
const TEXT = `${JSON.stringify(DOC, null, 2)}\n`;

function client(assistant: AssistantApi | undefined): Client {
  return {
    ...(assistant === undefined ? {} : { assistant }),
    contract: async () => ({ contractVersion: '1.4.0' }),
    workflowSource: async () => ({
      workflow: {
        id: 'w1',
        name: 'site',
        path: 'site.workflow.ai.yml',
        project: 'shop',
        valid: true,
        problems: [],
      },
      text: TEXT,
      contentHash: 'a'.repeat(64),
      problems: [],
    }),
    editor: async () => INFO,
    checkWorkflow: async () => [],
    editWorkflow: async (text: string) => ({
      kind: 'edited',
      text,
      value: JSON.parse(text) as JsonObject,
      problems: [],
    }),
  } as unknown as Client;
}

const open = (c: Client, store: Store | undefined, from?: 'runs' | 'workflows') =>
  render(
    h(SourceScreen, {
      client: c,
      workflowId: 'w1',
      navigate: () => undefined,
      onFatal: () => undefined,
      leaveGuard: { current: undefined },
      confirm: () => true,
      canRun: false,
      noticeSeen: true,
      onNoticeSeen: () => undefined,
      checkDelayMs: 5,
      store,
      ...(from === undefined ? {} : { from }),
    }),
  );

const showGraph = async (): Promise<void> => {
  await screen.findByLabelText(/^Name/);
  fireEvent.click(screen.getByRole('button', { name: 'Graph' }));
  await screen.findByRole('toolbar', { name: 'Canvas controls' });
};

describe('the Layout control (AC-01 to AC-04)', () => {
  it('shows on the Graph tab only, as two buttons that say which is pressed', async () => {
    open(client(undefined), memoryStore());
    await screen.findByLabelText(/^Name/);
    expect(screen.queryByText('Layout')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Graph' }));
    const group = await screen.findByRole('group', { name: 'Layout' });
    const horizontal = group.querySelector('button:nth-of-type(1)');
    const vertical = group.querySelector('button:nth-of-type(2)');
    expect(horizontal?.textContent).toBe('Horizontal');
    expect(vertical?.textContent).toBe('Vertical');
    expect(horizontal?.getAttribute('aria-pressed')).toBe('true');
    expect(vertical?.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(screen.getByRole('button', { name: 'Source' }));
    expect(screen.queryByText('Layout')).toBeNull();
  });

  it('keeps a choice in the browser only, and starts from a stored one', async () => {
    const store = memoryStore();
    const view = open(client(undefined), store);
    await showGraph();
    fireEvent.click(screen.getByRole('button', { name: 'Vertical' }));
    expect(screen.getByRole('button', { name: 'Vertical' }).getAttribute('aria-pressed')).toBe('true');
    expect(store.data.get('indaba.graph-view')).toBe('{"direction":"vertical","grid":true}');
    // The handles of a vertical graph sit at the top and the bottom of a card.
    await waitFor(() => expect(document.querySelector('.react-flow__handle-top')).toBeTruthy());
    view.unmount();
    open(client(undefined), store);
    await showGraph();
    expect(screen.getByRole('button', { name: 'Vertical' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'Horizontal' }).getAttribute('aria-pressed')).toBe('false');
  });

  it('works when the browser refuses storage', async () => {
    open(client(undefined), refusing);
    await showGraph();
    fireEvent.click(screen.getByRole('button', { name: 'Vertical' }));
    expect(screen.getByRole('button', { name: 'Vertical' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('leads back to the screen the person came from, and to Workflows when that is not known', async () => {
    const view = open(client(undefined), undefined, 'runs');
    await screen.findByLabelText(/^Name/);
    expect(screen.getByRole('link', { name: '← Runs' })).toBeTruthy();
    view.unmount();
    open(client(undefined), undefined);
    await screen.findByLabelText(/^Name/);
    expect(screen.getByRole('link', { name: '← Workflows' })).toBeTruthy();
  });
});

describe('the canvas toolbar (AC-08 to AC-10)', () => {
  it('zooms in steps, fits, and keeps the grid choice', async () => {
    const store = memoryStore();
    open(client(undefined), store);
    await showGraph();
    const value = (): string => document.querySelector('.zoom-value')?.textContent ?? '';
    expect(value()).toBe('100%');
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    expect(value()).toBe('125%');
    fireEvent.click(screen.getByRole('button', { name: 'Zoom out' }));
    fireEvent.click(screen.getByRole('button', { name: 'Zoom out' }));
    expect(value()).toBe('75%');
    const frame = document.querySelector('.graph-frame') as HTMLElement;
    fireEvent.keyDown(frame, { key: '+' });
    expect(value()).toBe('100%');
    fireEvent.keyDown(frame, { key: '-' });
    expect(value()).toBe('75%');
    fireEvent.keyDown(frame, { key: '=' });
    fireEvent.keyDown(frame, { key: '0' });
    fireEvent.keyDown(frame, { key: 'x' });
    fireEvent.keyDown(frame, { key: '+', ctrlKey: true });
    expect(value()).toBe('100%');
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Fit' }));
      fireEvent.click(screen.getByRole('button', { name: 'Auto-layout' }));
    });
    const canvas = document.querySelector('.graph-canvas') as HTMLElement;
    expect(canvas.className).toContain('grid');
    fireEvent.click(screen.getByRole('button', { name: 'Grid' }));
    expect(canvas.className).not.toContain('grid');
    expect(screen.getByRole('button', { name: 'Grid' }).getAttribute('aria-pressed')).toBe('false');
    expect(store.data.get('indaba.graph-view')).toBe('{"grid":false}');
  });

  it('disables a zoom button at its limit', async () => {
    open(client(undefined), memoryStore());
    await showGraph();
    const out = screen.getByRole('button', { name: 'Zoom out' }) as HTMLButtonElement;
    for (let i = 0; i < 3; i += 1) fireEvent.click(out);
    expect(out.disabled).toBe(true);
    const into = screen.getByRole('button', { name: 'Zoom in' }) as HTMLButtonElement;
    for (let i = 0; i < 8; i += 1) fireEvent.click(into);
    expect(into.disabled).toBe(true);
  });
});

describe('the dot grid of the editor (AC-08)', () => {
  const styles = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../src/styles.css'), 'utf8');

  it('is painted by the canvas only, so that Grid off leaves no dots', () => {
    const panel = /\n\.graph-panel \{[^}]*\}/.exec(styles)?.[0] ?? '';
    expect(panel).toContain('background-color');
    expect(panel).not.toContain('gradient');
    expect(styles).toMatch(/\n\.graph-canvas\.grid \{[^}]*radial-gradient/);
  });
});

describe('the expanded canvas (AC-02, AC-04)', () => {
  const expand = (): void => {
    fireEvent.click(screen.getByRole('button', { name: 'Expand the canvas' }));
  };
  const expanded = () => within(document.querySelector('.graph-editor.expanded') as HTMLElement);

  it('has the Layout control, which changes the direction', async () => {
    const store = memoryStore();
    open(client(undefined), store);
    await showGraph();
    expand();
    const layout = within(expanded().getByRole('group', { name: 'Layout' }));
    fireEvent.click(layout.getByRole('button', { name: 'Vertical' }));
    expect(layout.getByRole('button', { name: 'Vertical' }).getAttribute('aria-pressed')).toBe('true');
    expect(store.data.get('indaba.graph-view')).toBe('{"direction":"vertical","grid":true}');
  });

  it('names the expand button by its label alone, with no pressed state', async () => {
    open(client(undefined), memoryStore());
    await showGraph();
    expect(screen.getByRole('button', { name: 'Expand the canvas' }).getAttribute('aria-pressed')).toBeNull();
    expand();
    expect(screen.getByRole('button', { name: 'Back to the page' }).getAttribute('aria-pressed')).toBeNull();
  });
});

describe('the selected step after the canvas is laid out again (AC-04)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('keeps the left edge while the card fits there, and else centres the card', () => {
    expect(openingX(undefined, 0.8, 300)).toBe(16);
    expect(openingX(0, 0.8, 300)).toBe(16);
    expect(openingX(1000, 0.8, 600)).toBe(300 - (1000 + NODE_WIDTH / 2) * 0.8);
  });

  it('pans to the selected step when expanding and when the direction changes', async () => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(300);
    open(client(undefined), memoryStore({ 'indaba.graph-view': '{"direction":"horizontal"}' }));
    await showGraph();
    fireEvent.click(
      within(screen.getByRole('navigation', { name: messages.form.stepListLabel })).getByRole('button', {
        name: 'b',
      }),
    );
    const x = buildWorkflowGraph(DOC, [], 'LR').nodes[1]?.x ?? 0;
    const want = `translate(${openingX(x, 0.8, 300)}px`;
    const transform = (): string =>
      (document.querySelector('.react-flow__viewport') as HTMLElement).style.transform;
    fireEvent.click(screen.getByRole('button', { name: 'Expand the canvas' }));
    await waitFor(() => expect(transform()).toContain(want));
    const layout = () =>
      within(
        within(document.querySelector('.graph-editor') as HTMLElement).getByRole('group', { name: 'Layout' }),
      );
    fireEvent.click(layout().getByRole('button', { name: 'Vertical' }));
    fireEvent.click(layout().getByRole('button', { name: 'Horizontal' }));
    await waitFor(() => expect(transform()).toContain(want));
  });
});

describe('the step cards (AC-12, AC-13)', () => {
  it('show the kind, the subtitle and the number of commands', async () => {
    open(client(undefined), memoryStore());
    await showGraph();
    const card = document.querySelector('.step-card .name[title="b"]')?.closest('.step-card');
    expect(card?.querySelector('.badge.kind')?.textContent).toBe('Shell');
    expect(card?.querySelector('.sub')?.getAttribute('title')).toBe('Check the build');
    expect(card?.querySelector('.pill')?.textContent).toBe('1 command');
    const first = document.querySelector('.step-card .name[title="a"]')?.closest('.step-card');
    expect(first?.querySelector('.pill')?.textContent).toBe('3 commands');
    expect(first?.className).toContain('selected');
  });
});

describe('the New mark of a pending proposal (AC-14)', () => {
  const api = (): AssistantApi => ({
    profiles: async () => ({
      profiles: [{ name: 'local', kind: 'agent', runner: 'claude', where: 'w' }],
      problems: [],
    }),
    pack: async () => ({ text: 'p', chars: 1, parts: ['format'], omitted: [] }),
    start: async () => ({
      ok: true,
      value: { sessionId: 's', disclosure: { profile: 'local', where: 'w', packChars: 1, documents: [] } },
    }),
    setContext: async () => ({
      ok: true,
      value: { disclosure: { profile: 'local', where: 'w', packChars: 1, documents: [] } },
    }),
    message: async () => ({
      ok: true,
      value: {
        reply: {
          kind: 'proposal',
          summary: 'Add a deploy step.',
          edits: [
            { op: 'addStep', step: { id: 'deploy', runner: 'shell', commands: ['ship'] }, reason: 'why' },
            { op: 'addStep', step: { id: 'a', runner: 'shell' }, reason: 'already there' },
          ],
        },
        usage: {},
      },
    }),
    answer: async () => ({ ok: false, code: 'x', message: 'x' }),
    accept: async () => ({ ok: false, code: 'x', message: 'x' }),
    cancel: async () => undefined,
    forget: async () => undefined,
  });

  const propose = async (): Promise<void> => {
    await showGraph();
    fireEvent.click(screen.getByRole('button', { name: 'Open the assistant' }));
    fireEvent.change(await screen.findByLabelText('Model'), { target: { value: 'local' } });
    fireEvent.click(screen.getByLabelText(/I understand where this content goes/));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Start the conversation' }));
    });
    fireEvent.change(await screen.findByLabelText('What should the workflow do differently?'), {
      target: { value: 'deploy' },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    });
    await screen.findByText('Add a deploy step.');
  };

  it('draws the added step dashed and marked New, lists it, and removes it when it is discarded', async () => {
    open(client(api()), memoryStore());
    await propose();
    const card = document.querySelector('.step-card.new');
    expect(card?.querySelector('.name')?.textContent).toBe('deploy');
    expect(card?.querySelector('.new-mark')?.textContent).toBe('New');
    // A step that the draft already has is not drawn as New, and the new one is in the list for screen readers.
    expect(document.querySelectorAll('.step-card.new')).toHaveLength(1);
    expect(screen.getByText(/deploy \(new: proposed by the assistant/)).toBeTruthy();
    // Nothing was added to the draft: the source is unchanged.
    fireEvent.click(screen.getByRole('button', { name: 'Source' }));
    expect(((await screen.findByLabelText('The workflow file')) as HTMLTextAreaElement).value).not.toContain(
      'deploy',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Graph' }));
    await screen.findByRole('toolbar', { name: 'Canvas controls' });
    expect(document.querySelector('.step-card.new')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Discard/ }));
    await waitFor(() => expect(document.querySelector('.step-card.new')).toBeNull());
    expect(screen.queryByText(/deploy \(new/)).toBeNull();
  });
});

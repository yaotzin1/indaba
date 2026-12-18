// @vitest-environment happy-dom
import type { WorkGraphResponse, WorkGraphSummary, WorkLayout, WorkLayoutNode } from '@indaba/core';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createElement as h } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiFailure, type Client, createClient } from '../src/client.js';
import { messages } from '../src/messages.js';
import { hrefOf, parseRoute } from '../src/ui/router.js';
import { WorkScreen, type WorkScreenProps } from '../src/ui/WorkScreen.js';
import { dayOf, HOME, labelPlace, MAX_SCALE, ruleKind, search, shorten, zoomAt } from '../src/work-model.js';

const layout = vi.hoisted(() => vi.fn());
vi.mock('@indaba/core', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  layoutWorkGraph: layout,
}));

const SUMMARY: WorkGraphSummary = {
  version: 1,
  project: 'demo',
  head: 'abc',
  shallow: true,
  stoppedAt: 'def',
  commitCount: 9,
  largeCommits: 1,
  grouping: {
    layout: 'source-folders',
    modules: 3,
    covered: 212,
    considered: 240,
    examples: ['<i>auth</i>', 'billing'],
  },
  features: [
    {
      name: 'login',
      commits: 5,
      fileCount: 2,
      firstTime: 0,
      lastTime: 86_400,
      rules: { trailer: 4, scope: 1 },
    },
    { name: '<b>search</b>', commits: 4, fileCount: 1, firstTime: 0, lastTime: 0, rules: { ticket: 4 } },
  ],
  files: [
    { path: 'src/a.ts', earlier: ['src/old.ts'], touches: [[0, 3]], with: [[1, 2]] },
    {
      path: 'src/b.ts',
      touches: [
        [0, 1],
        [1, 4],
      ],
    },
  ],
};

const node = (
  id: string,
  kind: WorkLayoutNode['kind'],
  patch: Partial<WorkLayoutNode> = {},
): WorkLayoutNode => ({
  id,
  kind,
  label: id.slice(id.indexOf(':') + 1),
  x: 0,
  y: 0,
  r: 8,
  count: 2,
  unit: 'commits',
  guessed: false,
  ...patch,
});

const DRAWN: WorkLayout = {
  nodes: [
    node('project', 'project', { r: 26 }),
    node('feature:login', 'feature', { x: 235 }),
    node('feature:<b>search</b>', 'feature', { x: -235, guessed: true }),
    node('group:shared', 'group', { y: 235, count: 3 }),
    node('file:src/a.ts', 'file', { x: 425 }),
    node('more:files:feature:login', 'more', { x: 400, y: 100, count: 7, unit: 'files' }),
  ],
  links: [
    { from: 'feature:login', to: 'file:src/a.ts', weight: 3, kind: 'primary' },
    { from: 'feature:<b>search</b>', to: 'file:src/a.ts', weight: 1, kind: 'secondary' },
    { from: 'feature:login', to: 'file:gone', weight: 1, kind: 'primary' },
  ],
  folded: { features: 0, files: 7, shared: 3 },
};

beforeEach(() => layout.mockReturnValue(DRAWN));
afterEach(() => {
  cleanup();
  layout.mockReset();
});

const OK: WorkGraphResponse = { root: 0, roots: ['demo'], state: 'ok', graph: SUMMARY };

function show(answer: () => Promise<WorkGraphResponse | undefined>, patch: Partial<WorkScreenProps> = {}) {
  const props: WorkScreenProps = {
    client: { workGraph: answer } as unknown as Client,
    root: 0,
    navigate: vi.fn(),
    onFatal: vi.fn(),
    onRetry: vi.fn(),
    ...patch,
  };
  return { props, ...render(h(WorkScreen, props)) };
}

const nodeOf = (container: HTMLElement, id: string): Element => {
  const found = [...container.querySelectorAll('[data-node]')].find(
    (n) => n.getAttribute('data-node') === id,
  );
  if (found === undefined) {
    throw new Error(`no node ${id}`);
  }
  return found;
};

describe('the Graph screen', () => {
  it('draws the nodes and links of the layout, with repository names as text only', async () => {
    const { container } = show(async () => OK);
    await screen.findByRole('group', { name: 'Graph of demo' });
    expect(container.querySelectorAll('[data-node]')).toHaveLength(6);
    expect(container.querySelectorAll('.work-canvas line')).toHaveLength(2);
    expect(container.querySelector('b')).toBeNull();
    expect(container.querySelector('.work-canvas a')).toBeNull();
    const guessed = nodeOf(container, 'feature:<b>search</b>');
    expect(guessed.querySelector('.mark')?.textContent).toBe('?');
    expect(guessed.getAttribute('aria-label')).toContain('guessed');
    expect(screen.getByText(/This clone is shallow/)).toBeTruthy();
    expect(screen.getByText(/only its newest part/)).toBeTruthy();
    expect(screen.getByText(/7 files and 3 shared files/)).toBeTruthy();
  });

  it('says which folders Auto took, above the toolbar in the picture and the list', async () => {
    const { container } = show(async () => OK);
    await screen.findByRole('group', { name: 'Graph of demo' });
    const said =
      'Auto grouping: 3 source folders, such as <i>auth</i> and billing, hold 212 of 240 files, not counting docs, tests and tooling folders. Other rules also apply.';
    const line = () => container.querySelector('.work-grouping');
    expect(line()?.textContent).toBe(said);
    expect(line()?.nextElementSibling?.className).toBe('work-toolbar');
    fireEvent.click(screen.getByRole('button', { name: 'Show as list' }));
    expect(line()?.textContent).toBe(said);
  });

  it('highlights the neighbours of a hovered or focused node', async () => {
    const { container } = show(async () => OK);
    await screen.findByRole('group', { name: 'Graph of demo' });
    fireEvent.pointerEnter(nodeOf(container, 'feature:login'));
    expect(nodeOf(container, 'file:src/a.ts').classList.contains('dim')).toBe(false);
    expect(nodeOf(container, 'group:shared').classList.contains('dim')).toBe(true);
    expect(container.querySelectorAll('.work-link.lit')).toHaveLength(1);
    fireEvent.pointerLeave(nodeOf(container, 'feature:login'));
    expect(container.querySelectorAll('.dim')).toHaveLength(0);
    fireEvent.focus(nodeOf(container, 'group:shared'));
    expect(nodeOf(container, 'feature:login').classList.contains('dim')).toBe(true);
    fireEvent.blur(nodeOf(container, 'group:shared'));
    expect(container.querySelectorAll('.dim')).toHaveLength(0);
  });

  it('shows the details of a clicked node, and opens and focuses through the layout options', async () => {
    const { container } = show(async () => OK);
    await screen.findByRole('group', { name: 'Graph of demo' });
    fireEvent.click(nodeOf(container, 'feature:login'));
    const panel = screen.getByRole('complementary', { name: 'Details' });
    expect(within(panel).getByText('Indaba-Feature trailer, recorded: 4').className).toBe(
      'work-rule recorded',
    );
    expect(within(panel).getByText('commit scope, guessed: 1').closest('li')?.className).toBe(
      'work-rule guessed',
    );
    fireEvent.click(within(panel).getByText('Open'));
    expect(layout).toHaveBeenLastCalledWith(SUMMARY, { open: 'feature:login' });
    fireEvent.click(within(panel).getByText('Close'));
    expect(layout).toHaveBeenLastCalledWith(SUMMARY, {});
    fireEvent.click(within(panel).getByText('Focus on this'));
    expect(layout).toHaveBeenLastCalledWith(SUMMARY, { focus: 'feature:login' });
    fireEvent.click(screen.getAllByText('Back to the overview')[0] as HTMLElement);
    expect(layout).toHaveBeenLastCalledWith(SUMMARY, {});

    fireEvent.click(within(panel).getByText('src/a.ts'));
    expect(within(panel).getByText('Earlier called src/old.ts')).toBeTruthy();
    fireEvent.click(within(panel).getByText('src/b.ts'));
    // src/b.ts is not drawn, so it is brought to the centre.
    expect(layout).toHaveBeenLastCalledWith(SUMMARY, { focus: 'file:src/b.ts' });
    fireEvent.click(within(panel).getByText('Clear selection'));
    expect(within(panel).getByText('Select a node to read about it.')).toBeTruthy();
  });

  it('describes the project and the folded nodes', async () => {
    const { container } = show(async () => OK);
    await screen.findByRole('group', { name: 'Graph of demo' });
    const panel = screen.getByRole('complementary', { name: 'Details' });
    fireEvent.click(nodeOf(container, 'project'));
    expect(within(panel).getByText('Commits too large to link files')).toBeTruthy();
    expect(within(panel).queryByText('Focus on this')).toBeNull();
    fireEvent.click(nodeOf(container, 'group:shared'));
    expect(within(panel).getByRole('heading', { name: 'Shared files (3)' })).toBeTruthy();
    fireEvent.click(nodeOf(container, 'more:files:feature:login'));
    expect(within(panel).getByRole('heading', { name: '7 more files' })).toBeTruthy();
    expect(within(panel).getByRole('heading', { name: 'Files not in the picture (1)' })).toBeTruthy();
    expect(within(panel).getByRole('button', { name: 'src/b.ts' })).toBeTruthy();
    expect(within(panel).queryByRole('button', { name: 'src/a.ts' })).toBeNull();
    expect(within(panel).queryByText('Open')).toBeNull();
  });

  it('is used from the keyboard: arrows move, Enter selects, keys zoom and pan', async () => {
    const { container } = show(async () => OK);
    await screen.findByRole('group', { name: 'Graph of demo' });
    const world = () => container.querySelector('.work-world')?.getAttribute('transform');
    const project = nodeOf(container, 'project');
    expect(project.getAttribute('tabindex')).toBe('0');
    fireEvent.keyDown(project, { key: 'ArrowRight' });
    const next = nodeOf(container, 'feature:login');
    expect(next.getAttribute('tabindex')).toBe('0');
    fireEvent.keyDown(next, { key: 'Enter' });
    expect(next.getAttribute('aria-pressed')).toBe('true');
    fireEvent.keyDown(next, { key: 'Escape' });
    expect(next.getAttribute('aria-pressed')).toBe('false');
    fireEvent.keyDown(next, { key: '+' });
    expect(world()).toBe('translate(0 0) scale(1.3)');
    fireEvent.keyDown(next, { key: '-' });
    fireEvent.keyDown(next, { key: 'ArrowLeft', shiftKey: true });
    expect(world()).toBe('translate(60 0) scale(1)');
    fireEvent.keyDown(next, { key: '0' });
    fireEvent.keyDown(next, { key: '+', ctrlKey: true });
    fireEvent.keyDown(next, { key: 'x' });
    expect(world()).toBe('translate(0 0) scale(1)');
  });

  it('zooms by wheel and buttons and pans by dragging', async () => {
    const { container } = show(async () => OK);
    const svg = await screen.findByRole('group', { name: 'Graph of demo' });
    const world = () => container.querySelector('.work-world')?.getAttribute('transform');
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    expect(world()).toBe('translate(0 0) scale(1.3)');
    fireEvent.click(screen.getByRole('button', { name: 'Zoom out' }));
    fireEvent.wheel(svg, { deltaY: -1 });
    await waitFor(() => expect(world()).toBe('translate(0 0) scale(1.3)'));
    fireEvent.click(screen.getByRole('button', { name: 'Show the whole graph' }));
    fireEvent.pointerDown(svg, { button: 0, buttons: 1, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(svg, { buttons: 1, clientX: 11, clientY: 10 });
    expect(world()).toBe('translate(0 0) scale(1)');
    fireEvent.pointerMove(svg, { buttons: 1, clientX: 30, clientY: 25 });
    fireEvent.pointerUp(svg);
    fireEvent.pointerMove(svg, { clientX: 90, clientY: 90 });
    expect(world()).toBe('translate(20 15) scale(1)');
    // The click that ends a drag selects nothing.
    fireEvent.click(nodeOf(container, 'project'));
    expect(nodeOf(container, 'project').getAttribute('aria-pressed')).toBe('false');
  });

  it('drags only with the main button, and ends a drag whose release it did not hear', async () => {
    const { container } = show(async () => OK);
    const svg = await screen.findByRole('group', { name: 'Graph of demo' });
    const world = () => container.querySelector('.work-world')?.getAttribute('transform');
    fireEvent.pointerDown(svg, { button: 2, buttons: 2, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(svg, { buttons: 2, clientX: 60, clientY: 60 });
    fireEvent.pointerDown(svg, { button: 0, buttons: 1, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(svg, { buttons: 0, clientX: 60, clientY: 60 });
    fireEvent.pointerMove(svg, { buttons: 1, clientX: 90, clientY: 90 });
    expect(world()).toBe('translate(0 0) scale(1)');
  });

  it('puts the view back on focus, narrows the list, and asks for the first folder instead of an unknown one', async () => {
    const { container } = show(async () => OK);
    await screen.findByRole('group', { name: 'Graph of demo' });
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    fireEvent.click(nodeOf(container, 'feature:login'));
    fireEvent.click(screen.getByRole('button', { name: 'Focus on this' }));
    expect(container.querySelector('.work-world')?.getAttribute('transform')).toBe('translate(0 0) scale(1)');
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'no such name' } });
    fireEvent.click(screen.getByRole('button', { name: 'Show as list' }));
    expect(container.querySelectorAll('tbody tr')).toHaveLength(0);
    cleanup();
    const navigate = vi.fn();
    show(async () => undefined, { root: 5, navigate });
    await waitFor(() => expect(navigate).toHaveBeenCalledWith({ name: 'graph', root: 0 }));
  });

  it('searches every feature and file by name', async () => {
    const { container } = show(async () => OK);
    await screen.findByRole('group', { name: 'Graph of demo' });
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'b.ts' } });
    expect(screen.getByText('1 match')).toBeTruthy();
    expect(nodeOf(container, 'project').classList.contains('dim')).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'src/b.ts' }));
    expect(layout).toHaveBeenLastCalledWith(SUMMARY, { focus: 'file:src/b.ts' });
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'login' } });
    expect(nodeOf(container, 'feature:login').classList.contains('found')).toBe(true);
  });

  it('lists every feature and file, a hundred rows at a time', async () => {
    const many: WorkGraphSummary = {
      ...SUMMARY,
      files: Array.from({ length: 130 }, (_, i) => ({
        path: `f/${i}.ts`,
        touches: [[0, 1] as const],
        with: [[0, 2] as const],
      })),
    };
    show(async () => ({ ...OK, graph: many }));
    fireEvent.click(await screen.findByRole('button', { name: 'Show as list' }));
    expect(screen.getByRole('rowheader', { name: 'login' })).toBeTruthy();
    expect(screen.queryByRole('rowheader', { name: 'f/0.ts' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Files \(130\)/ }));
    expect(screen.getByRole('rowheader', { name: 'f/99.ts' })).toBeTruthy();
    expect(screen.queryByRole('rowheader', { name: 'f/100.ts' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Show 30 more' }));
    expect(screen.getByRole('rowheader', { name: 'f/129.ts' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Show as picture' }));
    expect(screen.getByRole('group', { name: 'Graph of demo' })).toBeTruthy();
  });

  it('offers a folder picker only with several folders', async () => {
    const { props } = show(async () => ({ ...OK, roots: ['demo', 'other'] }));
    fireEvent.change(await screen.findByRole('combobox'), { target: { value: '1' } });
    expect(props.navigate).toHaveBeenCalledWith({ name: 'graph', root: 1 });
  });

  it('says it is loading, and says what a folder without a graph is', async () => {
    show(() => new Promise(() => undefined));
    expect(screen.getByRole('status').textContent).toContain('Reading the history');
    cleanup();
    for (const [answer, text] of [
      [{ root: 0, roots: ['demo'], state: 'not_git_repository' }, 'This folder is not a git repository'],
      [{ ...OK, graph: { ...SUMMARY, commitCount: 0 } }, 'No commits yet'],
      [undefined, 'This server does not offer the graph.'],
    ] as const) {
      show(async () => answer);
      expect(await screen.findByRole('heading', { name: text })).toBeTruthy();
      cleanup();
    }
  });

  it('offers to try again after an error, and hands a lost server to the page', async () => {
    const failed = show(async () => {
      throw new ApiFailure({ kind: 'server', message: 'git failed' });
    });
    expect(await screen.findByText('git failed')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(failed.props.onRetry).toHaveBeenCalled();
    cleanup();
    show(async () => {
      throw new Error('boom');
    });
    expect(await screen.findByText('Something went wrong while the page read it.')).toBeTruthy();
    cleanup();
    const lost = show(async () => {
      throw new ApiFailure({ kind: 'unreachable' });
    });
    await waitFor(() => expect(lost.props.onFatal).toHaveBeenCalledWith({ kind: 'unreachable' }));
  });
});

describe('the graph address, client and helpers', () => {
  it('keeps the folder in the address', () => {
    expect(parseRoute('/graph', '?root=2')).toEqual({ name: 'graph', root: 2 });
    expect(parseRoute('/graph', '?root=x')).toEqual({ name: 'graph', root: 0 });
    expect(hrefOf({ name: 'graph', root: 0 })).toBe('/graph');
    expect(hrefOf({ name: 'graph', root: 2 })).toBe('/graph?root=2');
  });

  const clientFor = (body: unknown, status = 200) => {
    const urls: string[] = [];
    const fetch = (async (url: unknown) => {
      urls.push(String(url));
      return new Response(JSON.stringify(body), { status });
    }) as typeof globalThis.fetch;
    return { urls, client: createClient({ token: ['t', 'x'].join('-'), fetch }) };
  };

  it('asks for the graph of one folder and refuses an answer it cannot draw', async () => {
    const good = clientFor(OK);
    expect(await good.client.workGraph(1)).toEqual(OK);
    expect(good.urls).toEqual(['/api/v1/graph?root=1']);
    expect(await clientFor({ code: 'none', message: 'no' }, 404).client.workGraph(0)).toBeUndefined();
    const broken = { ...SUMMARY, files: [{ path: 'a', touches: [[9, 1]] }] };
    await expect(clientFor({ ...OK, graph: broken }).client.workGraph(0)).rejects.toThrow(ApiFailure);
    await expect(clientFor({}, 500).client.workGraph(0)).rejects.toThrow(ApiFailure);
  });

  it('refuses a graph whose grouping it cannot say', async () => {
    const none = { layout: 'none', modules: 0, covered: 0, considered: 2, examples: [] };
    const few = { ...SUMMARY, grouping: { ...none, reason: 'too-few-files' } };
    expect(await clientFor({ ...OK, graph: few }).client.workGraph(0)).toMatchObject({ graph: few });
    const { grouping } = SUMMARY;
    for (const broken of [
      undefined,
      { ...grouping, layout: 'folders' },
      { ...grouping, modules: -1 },
      { ...grouping, covered: '2' },
      { ...grouping, considered: undefined },
      { ...grouping, examples: ['a', 'b', 'c'] },
      { ...grouping, examples: [1] },
      { ...grouping, reason: 'too-few-files' },
      none,
      { ...none, reason: 'other' },
    ]) {
      const answer = { ...OK, graph: { ...SUMMARY, grouping: broken } };
      await expect(clientFor(answer).client.workGraph(0)).rejects.toThrow(ApiFailure);
    }
  });

  it('words every grouping and names the layout rule', () => {
    const { grouping } = SUMMARY;
    for (const [layout, folders] of [
      ['packages', 'packages'],
      ['containers', 'module folders'],
      ['source-folders', 'source folders'],
      ['top-folders', 'top-level folders'],
    ] as const) {
      expect(messages.work.grouping({ ...grouping, layout })).toContain(`3 ${folders}, such as`);
    }
    const none = { layout: 'none', modules: 0, covered: 0, considered: 2, examples: [] } as const;
    expect(messages.work.grouping({ ...none, reason: 'too-few-files' })).toBe(
      'Auto grouping: no project folders are used, because there are fewer than 6 files to judge, not counting docs, tests and tooling folders. Other rules still apply.',
    );
    expect(messages.work.grouping({ ...none, reason: 'no-clear-modules' })).toBe(
      'Auto grouping: no project folders are used, because no clear set of modules was found. Other rules still apply.',
    );
    expect(messages.work.rule('layout', 'guessed', 3)).toBe('project folder, guessed: 3');
    expect(ruleKind('layout')).toBe('guessed');
  });

  it('zooms within bounds, shortens names and places labels', () => {
    expect(zoomAt(HOME, 100).k).toBe(MAX_SCALE);
    expect(zoomAt(HOME, 2, 10, 10)).toEqual({ k: 2, x: -10, y: -10 });
    expect(shorten('abcdefghij', 5)).toBe('ab…ij');
    expect(labelPlace(node('a', 'file', { x: -100 }), true).anchor).toBe('end');
    expect(labelPlace(node('a', 'file', { x: 100 }), true).anchor).toBe('start');
    expect(labelPlace(node('a', 'feature'), false).anchor).toBe('middle');
    expect(search(SUMMARY, ' ')).toEqual([]);
    expect([ruleKind('trailer'), ruleKind('merge'), ruleKind('unsorted')]).toEqual([
      'recorded',
      'guessed',
      'none',
    ]);
    expect(dayOf(0)).toBe('1970-01-01');
    expect(dayOf(Number.NaN)).toBe('');
  });
});

// @vitest-environment happy-dom
import {
  DEFAULT_WORK_SETTINGS,
  type WorkGraphResponse,
  type WorkGraphSummary,
  type WorkLayout,
  type WorkLayoutNode,
} from '@indaba/core';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { createElement as h } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Client } from '../src/client.js';
import { messages } from '../src/messages.js';
import { WorkScreen } from '../src/ui/WorkScreen.js';
import {
  activitySteps,
  arcPath,
  coupledFeatures,
  featurePackages,
  isGuessed,
  labelPlace,
  packageNames,
  packageOf,
  paintOf,
  wedgePath,
} from '../src/work-model.js';
import { readAllLines, readColourMode, saveAllLines, saveColourMode } from '../src/work-view-settings.js';

const layout = vi.hoisted(() => vi.fn());
vi.mock('@indaba/core', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  layoutWorkGraph: layout,
}));

const SUMMARY: WorkGraphSummary = {
  version: 1,
  project: 'demo',
  head: 'abc',
  shallow: false,
  stoppedAt: null,
  commitCount: 253,
  largeCommits: 0,
  grouping: {
    mode: 'auto',
    shared: 'one',
    choices: [
      { mode: 'auto', count: 3, examples: ['core', 'web'] },
      { mode: 'specs', count: 2, examples: ['login'] },
      { mode: 'releases', count: 1, examples: ['v1'] },
    ],
    layout: 'packages',
    modules: 2,
    covered: 4,
    considered: 4,
    examples: ['core', 'web'],
  },
  unsortedCommits: [],
  features: [
    { name: 'login', commits: 10, fileCount: 2, firstTime: 0, lastTime: 86_400, rules: { trailer: 10 } },
    { name: 'search', commits: 0, fileCount: 1, firstTime: 0, lastTime: 0, rules: { ticket: 4 } },
    { name: 'billing', commits: 5, fileCount: 1, firstTime: 0, lastTime: 0, rules: { scope: 5 } },
  ],
  files: [
    { path: 'packages/core/a.ts', touches: [[0, 3]], with: [[1, 2]] },
    {
      path: 'packages/web/b.ts',
      touches: [
        [0, 1],
        [1, 2],
      ],
      with: [[0, 2]],
    },
    { path: 'packages/web/c.ts', touches: [[2, 1]] },
    { path: 'README.md', touches: [[2, 1]] },
  ],
};

const at = (id: string, kind: WorkLayoutNode['kind'], x: number, y: number, more = {}): WorkLayoutNode => ({
  id,
  kind,
  label: id.slice(id.indexOf(':') + 1),
  x,
  y,
  r: 8,
  count: 2,
  unit: 'commits',
  guessed: false,
  ...more,
});

const DRAWN: WorkLayout = {
  nodes: [
    at('project', 'project', 0, 0),
    at('feature:login', 'feature', 235, 0),
    at('feature:search', 'feature', 0, 235),
    at('feature:billing', 'feature', -235, 0, { guessed: true }),
    at('group:unsorted', 'group', 0, -235, { count: 4 }),
    at('file:packages/core/a.ts', 'file', 425, 10, { parent: 'feature:login' }),
  ],
  links: [{ from: 'feature:login', to: 'file:packages/core/a.ts', weight: 3, kind: 'primary' }],
  folded: { features: 0, files: 0, shared: 0 },
};

const OK: WorkGraphResponse = {
  root: 0,
  roots: ['demo', 'other'],
  state: 'ok',
  graph: SUMMARY,
  settings: DEFAULT_WORK_SETTINGS,
  settingsState: 'none',
};

beforeEach(() => layout.mockReturnValue(DRAWN));
afterEach(() => {
  cleanup();
  layout.mockReset();
  localStorage.clear();
});

const show = () =>
  render(
    h(WorkScreen, {
      client: { workGraph: async () => OK } as unknown as Client,
      root: 0,
      navigate: vi.fn(),
      onFatal: vi.fn(),
      onRetry: vi.fn(),
    }),
  );

const nodeOf = (container: HTMLElement, id: string): Element =>
  [...container.querySelectorAll('[data-node]')].find((n) => n.getAttribute('data-node') === id) as Element;

describe('the pure parts of the redesign', () => {
  it('puts every feature on one of five steps by its commits against the busiest', () => {
    const steps = activitySteps(
      new Map([
        ['a', 100],
        ['b', 50],
        ['c', 21],
        ['d', 1],
        ['e', 0],
      ]),
    );
    expect([...steps.values()]).toEqual([4, 2, 1, 0, 0]);
  });

  it('gives equal activity one step, and no activity the lowest', () => {
    expect([
      ...activitySteps(
        new Map([
          ['a', 7],
          ['b', 7],
        ]),
      ).values(),
    ]).toEqual([4, 4]);
    expect([
      ...activitySteps(
        new Map([
          ['a', 0],
          ['b', 0],
        ]),
      ).values(),
    ]).toEqual([0, 0]);
    expect(activitySteps(new Map()).size).toBe(0);
  });

  it('names the package of a path', () => {
    expect(packageOf('packages/core/src/a.ts')).toBe('core');
    expect(packageOf('scripts/build.mjs')).toBe('scripts');
    expect(packageOf('README.md')).toBe('(root)');
    expect(packageOf('packages/loose.ts')).toBe('packages');
  });

  it('gives a feature the package that holds most of its files, and colours by it', () => {
    const packages = featurePackages(SUMMARY);
    expect(packages.get('feature:login')).toBe('core');
    expect(packages.get('feature:search')).toBe('web');
    expect(packages.get('feature:billing')).toBe('(root)');
    expect(packageNames(packages)).toEqual(['(root)', 'core', 'web']);
    const paint = paintOf(SUMMARY, 'package', () => false);
    expect(paint.get('feature:login')).toBe('pkg-1');
    expect(paint.get('feature:billing')).toBe('pkg-0');
  });

  it('colours by activity and by recorded against guessed', () => {
    const activity = paintOf(SUMMARY, 'activity', () => false);
    expect(activity.get('feature:login')).toBe('act-4');
    expect(activity.get('feature:search')).toBe('act-0');
    const recorded = paintOf(SUMMARY, 'recorded', (name) => isGuessed(SUMMARY, name));
    expect(recorded.get('feature:login')).toBe('rec-recorded');
    expect(recorded.get('feature:search')).toBe('rec-guessed');
  });

  it('finds the features that change together through the files', () => {
    const coupled = coupledFeatures(SUMMARY);
    expect(coupled.get('feature:login')).toEqual([['feature:search', 1]]);
    expect(coupled.get('feature:search')).toEqual([['feature:login', 1]]);
    expect(coupled.has('feature:billing')).toBe(false);
    expect(coupledFeatures({ ...SUMMARY, files: [{ path: 'x', touches: [], with: [[9, 1]] }] }).size).toBe(0);
  });

  it('draws arcs and wedges as paths', () => {
    expect(arcPath(100, 0, Math.PI / 2)).toBe('M 100 0 A 100 100 0 0 1 0 100');
    expect(arcPath(100, 0, Math.PI * 1.5)).toContain(' 0 1 1 ');
    expect(wedgePath(100, 0, Math.PI / 2)).toBe('M 0 0 L 100 0 A 100 100 0 0 1 0 100 Z');
  });

  it('reads every label left to right', () => {
    const node = (x: number, y: number): WorkLayoutNode => at('feature:x', 'feature', x, y);
    expect(labelPlace(node(100, 0), true)).toMatchObject({ rotate: 0, anchor: 'start' });
    expect(labelPlace(node(0, 100), true)).toMatchObject({ rotate: 90, anchor: 'start' });
    expect(labelPlace(node(-100, 0), true)).toMatchObject({ rotate: 360, anchor: 'end' });
    expect(labelPlace(node(0, -100), true)).toMatchObject({ rotate: -90, anchor: 'start' });
    expect(labelPlace(node(-100, -1), true).anchor).toBe('end');
  });

  it('keeps the colour and the lines in the browser as fixed words', () => {
    expect(readColourMode()).toBe('package');
    saveColourMode('activity');
    expect(readColourMode()).toBe('activity');
    localStorage.setItem('indaba.graph.colour', 'rainbow');
    expect(readColourMode()).toBe('package');
    expect(readAllLines()).toBe(false);
    saveAllLines(true);
    expect(readAllLines()).toBe(true);
    saveAllLines(false);
    expect(readAllLines()).toBe(false);
  });

  it('survives storage that is blocked', () => {
    const blocked = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(readColourMode()).toBe('package');
    expect(readAllLines()).toBe(false);
    expect(() => saveColourMode('recorded')).not.toThrow();
    expect(() => saveAllLines(true)).not.toThrow();
    blocked.mockRestore();
    set.mockRestore();
  });
});

describe('the redesigned screen', () => {
  it('has a one-row header with the counts, the search, the list switch and the folder', async () => {
    const { container } = show();
    await screen.findByRole('group', { name: 'Graph of demo' });
    const bar = container.querySelector('.work-bar') as HTMLElement;
    expect(within(bar).getByRole('heading', { name: 'Graph' })).toBeTruthy();
    const pills = [...bar.querySelectorAll('.work-count')].map((p) => p.textContent);
    expect(pills).toEqual(['253 commits', '4 files', '3 packages']);
    expect(bar.querySelector('.work-count')?.getAttribute('title')).toBe(messages.work.pills.commitsTitle);
    expect(within(bar).getByPlaceholderText('Find a feature or a file')).toBeTruthy();
    expect(within(bar).getByRole('button', { name: 'Show as list' })).toBeTruthy();
    expect(within(bar).getByRole('combobox')).toBeTruthy();
    expect(container.querySelector('.work-period-line')).toBeNull();
  });

  it('keeps the legend on one line, with a keys popover that closes with Escape and returns focus', async () => {
    const { container } = show();
    await screen.findByRole('group', { name: 'Graph of demo' });
    const legend = within(container.querySelector('.work-legend') as HTMLElement);
    for (const text of ['Feature (recorded)', 'Feature (guessed)', 'Folded group', 'Changed together']) {
      expect(legend.getByText(text)).toBeTruthy();
    }
    expect(screen.queryByRole('dialog')).toBeNull();
    const opener = screen.getByRole('button', { name: 'Keyboard keys' });
    fireEvent.click(opener);
    expect(opener.getAttribute('aria-expanded')).toBe('true');
    const popover = screen.getByRole('dialog', { name: 'Keyboard keys' });
    expect(within(popover).getByText('Shift and arrow keys')).toBeTruthy();
    fireEvent.keyDown(opener, { key: 'Tab' });
    expect(screen.getByRole('dialog')).toBeTruthy();
    fireEvent.keyDown(opener, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(opener);
    // Escape with nothing open does nothing here, and the keys of the picture are not heard from the legend.
    fireEvent.keyDown(opener, { key: 'Escape' });
    fireEvent.keyDown(opener, { key: '0' });
  });

  it('floats one bar of view controls with the zoom in percent', async () => {
    const { container } = show();
    await screen.findByRole('group', { name: 'Graph of demo' });
    const bar = within(container.querySelector('.work-zoom') as HTMLElement);
    expect(bar.getByLabelText('Zoom').textContent).toBe('100%');
    fireEvent.click(bar.getByRole('button', { name: 'Zoom in' }));
    expect(bar.getByLabelText('Zoom').textContent).toBe('130%');
    fireEvent.click(bar.getByRole('button', { name: 'Zoom out' }));
    for (const name of ['Turn left', 'Turn right', 'Show the whole graph']) {
      expect(bar.getByRole('button', { name }).getAttribute('title')).toBe(name);
    }
  });

  it('draws one arc per feature, sized by its files, and no file until zoomed or chosen', async () => {
    const { container } = show();
    await screen.findByRole('group', { name: 'Graph of demo' });
    const arcs = [...container.querySelectorAll('.work-arc')];
    expect(arcs).toHaveLength(3);
    expect(arcs[0]?.querySelector('title')?.textContent).toBe('login: 2 files');
    expect(nodeOf(container, 'file:packages/core/a.ts')).toBeUndefined();
    fireEvent.click(arcs[0] as Element);
    expect(container.querySelector('.work-arc.selected')).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Inspect' })).toBeTruthy();
    fireEvent.pointerEnter(arcs[1] as Element);
    fireEvent.pointerLeave(arcs[1] as Element);
    fireEvent.click(nodeOf(container, 'feature:login'));
    expect(nodeOf(container, 'file:packages/core/a.ts')).toBeTruthy();
  });

  it('colours by the mode chosen, remembers it, and keeps the dash for a guess', async () => {
    const { container } = show();
    await screen.findByRole('group', { name: 'Graph of demo' });
    expect(nodeOf(container, 'feature:login').classList.contains('pkg-1')).toBe(true);
    fireEvent.click(screen.getByRole('radio', { name: 'Activity / Hotspots' }));
    expect(nodeOf(container, 'feature:login').classList.contains('act-4')).toBe(true);
    expect(nodeOf(container, 'feature:search').classList.contains('act-0')).toBe(true);
    expect(localStorage.getItem('indaba.graph.colour')).toBe('activity');
    expect(container.querySelector('.work-scale')).toBeTruthy();
    expect(screen.getByText('fewer commits – more commits')).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: 'Recorded vs Guessed' }));
    expect(nodeOf(container, 'feature:login').classList.contains('rec-recorded')).toBe(true);
    expect(nodeOf(container, 'feature:billing').classList.contains('guessed')).toBe(true);
    expect(container.querySelector('.work-arc.rec-guessed.guessed')).toBeTruthy();
    // The folded group is not coloured by any mode.
    expect(nodeOf(container, 'group:unsorted').className).not.toMatch(/rec-|act-|pkg-/);
  });

  it('starts from the stored colour mode', async () => {
    saveColourMode('recorded');
    const { container } = show();
    await screen.findByRole('group', { name: 'Graph of demo' });
    expect(nodeOf(container, 'feature:login').classList.contains('rec-recorded')).toBe(true);
    expect(screen.getByRole<HTMLInputElement>('radio', { name: 'Recorded vs Guessed' }).checked).toBe(true);
  });

  it('keeps the view settings on a tab and the dashed lines on a stored checkbox', async () => {
    const { container } = show();
    await screen.findByRole('group', { name: 'Graph of demo' });
    expect(screen.getByRole('radio', { name: 'Auto (recommended)' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Specs' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Releases' })).toBeTruthy();
    expect(screen.queryByRole('radio', { name: 'Folders' })).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: 'Between two dates' }));
    expect(screen.getByLabelText('From date')).toBeTruthy();
    expect(screen.getByText('7d')).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Last year' })).toBeTruthy();
    expect(container.querySelectorAll('path.work-link.cochange')).toHaveLength(0);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Show all dashed lines' }));
    expect(localStorage.getItem('indaba.graph.allLines')).toBe('true');
    expect(container.querySelectorAll('path.work-link.cochange')).toHaveLength(1);
  });

  it('inspects a feature with its kind, its files in pages of fifty and what it changes with', async () => {
    const many: WorkGraphSummary = {
      ...SUMMARY,
      features: [
        { ...(SUMMARY.features[0] as WorkGraphSummary['features'][number]), fileCount: 120 },
        ...SUMMARY.features.slice(1),
      ],
      files: [
        ...SUMMARY.files,
        ...Array.from({ length: 118 }, (_, i) => ({
          path: `packages/core/gen${i}.ts`,
          touches: [[0, 1]] as const,
        })),
      ].map((file) => ({ ...file, touches: file.touches.map(([a, b]) => [a, b] as const) })),
    };
    const { container } = render(
      h(WorkScreen, {
        client: { workGraph: async () => ({ ...OK, graph: many }) } as unknown as Client,
        root: 0,
        navigate: vi.fn(),
        onFatal: vi.fn(),
        onRetry: vi.fn(),
      }),
    );
    await screen.findByRole('group', { name: 'Graph of demo' });
    fireEvent.click(nodeOf(container, 'feature:login'));
    const panel = screen.getByRole('region', { name: 'Inspect' });
    expect(within(panel).getByText('Feature (recorded)')).toBeTruthy();
    expect(within(panel).getByText('Often changed with')).toBeTruthy();
    expect(
      within(panel)
        .getAllByRole('button')
        .filter((b) => b.className.includes('work-pick')),
    ).toHaveLength(51);
    fireEvent.click(within(panel).getByRole('button', { name: 'Show 50 more' }));
    expect(within(panel).getByRole('button', { name: 'Show 20 more' })).toBeTruthy();
    fireEvent.click(within(panel).getByRole('button', { name: 'Show 20 more' }));
    expect(within(panel).queryByRole('button', { name: /^Show \d+ more$/ })).toBeNull();
    fireEvent.click(nodeOf(container, 'feature:billing'));
    expect(
      within(screen.getByRole('region', { name: 'Inspect' })).getByText('Feature (guessed)'),
    ).toBeTruthy();
    fireEvent.click(nodeOf(container, 'group:unsorted'));
    expect(within(screen.getByRole('region', { name: 'Inspect' })).getByText('Folded group')).toBeTruthy();
  });
});

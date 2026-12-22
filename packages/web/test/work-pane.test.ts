// @vitest-environment happy-dom
import {
  DEFAULT_WORK_SETTINGS,
  type WorkGraphResponse,
  type WorkGraphSummary,
  type WorkSettings,
} from '@indaba/core';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createElement as h } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type Client, createClient } from '../src/client.js';
import { WorkScreen } from '../src/ui/WorkScreen.js';
import { ALL_TIME, choosePeriod, movedBetween, spanOf, withHandMade } from '../src/work-model.js';
import { rulesMessages } from '../src/work-rules-messages.js';

// specs/work-graph-feature-rules, AC-14 to AC-18: the side pane, the effect of a choice and the period.

afterEach(() => {
  cleanup();
  localStorage.clear();
});

const NOW = Date.parse('2026-03-31T12:00:00Z');

const feature = (name: string, commits: number, fileCount: number, rules: object) => ({
  name,
  commits,
  fileCount,
  firstTime: 86_400,
  lastTime: 86_400,
  rules,
});

const BEFORE: WorkGraphSummary = {
  version: 1,
  project: 'demo',
  head: 'abc',
  shallow: false,
  stoppedAt: null,
  commitCount: 2,
  largeCommits: 0,
  grouping: {
    mode: 'auto',
    shared: 'one',
    choices: [],
    layout: 'none',
    modules: 0,
    covered: 0,
    considered: 2,
    examples: [],
    reason: 'too-few-files',
  },
  features: [feature('login', 1, 1, { scope: 1 }), feature('unsorted', 1, 1, { unsorted: 1 })],
  files: [
    { path: 'a.ts', touches: [[0, 1]] },
    { path: 'loose.ts', touches: [[1, 1]] },
  ],
  unsortedCommits: [{ id: 'a'.repeat(40), time: 86_400, subject: 'x' }],
};

const AFTER: WorkGraphSummary = {
  ...BEFORE,
  features: [feature('login', 1, 1, { scope: 1 }), feature('Billing', 1, 1, { chosen: 1 })],
  unsortedCommits: [],
};

const answer = (
  graph: WorkGraphSummary,
  settings: WorkSettings = DEFAULT_WORK_SETTINGS,
): WorkGraphResponse => ({
  root: 0,
  roots: ['demo'],
  state: 'ok',
  graph,
  settings,
  settingsState: 'saved',
});

const RULE = { kind: 'file', target: 'loose.ts', feature: 'Billing' } as const;
const CHOSEN: WorkSettings = { ...DEFAULT_WORK_SETTINGS, assignments: [RULE] };

function show(...answers: WorkGraphResponse[]) {
  let reads = 0;
  const workGraph = vi.fn<Client['workGraph']>(async () => {
    reads += 1;
    return answers[Math.min(reads, answers.length) - 1];
  });
  const saveWorkSettings = vi.fn<Client['saveWorkSettings']>(async () => ({ settingsState: 'saved' }));
  const client = { workGraph, saveWorkSettings } as unknown as Client;
  const view = render(
    h(WorkScreen, { client, root: 0, navigate: vi.fn(), onFatal: vi.fn(), onRetry: vi.fn() }),
  );
  return { workGraph, saveWorkSettings, ...view };
}

const press = (name: string): void => {
  fireEvent.click(screen.getByRole('button', { name }));
};
const node = (container: HTMLElement, id: string): Element =>
  [...container.querySelectorAll('[data-node]')].find((n) => n.getAttribute('data-node') === id) as Element;

const openRules = (): void => {
  fireEvent.click(screen.getByRole('tab', { name: 'Rules' }));
};

const assignLoose = (): void => {
  openRules();
  const box = screen
    .getAllByRole('checkbox')
    .find((b) => b.parentElement?.children[1]?.textContent === 'loose.ts');
  fireEvent.click(box as HTMLElement);
  fireEvent.change(screen.getByLabelText('Feature name'), { target: { value: 'Billing' } });
  press('Save rule');
};

describe('the side pane', () => {
  it('is on the right, moves to the left and stays there, hides and comes back', async () => {
    const { container } = show(answer(BEFORE));
    await screen.findByRole('complementary', { name: 'Organise graph' });
    const layout = () => container.querySelector('.work-layout') as Element;
    expect(layout().lastElementChild?.tagName).toBe('ASIDE');
    press('Move to left');
    expect(layout().firstElementChild?.tagName).toBe('ASIDE');
    expect(localStorage.getItem('indaba.graph.paneSide')).toBe('left');
    press('Hide panel');
    expect(screen.queryByRole('complementary')).toBeNull();
    fireEvent.click(node(container, 'feature:login'));
    expect(screen.getByRole('region', { name: 'Inspect' })).toBeTruthy();
    press('Close details');
    press('Show panel');
    expect(screen.getByRole('button', { name: 'Move to right' })).toBeTruthy();
  });

  it('keeps what is ticked in the rules while the view tab is open', async () => {
    show(answer(BEFORE));
    await screen.findByRole('complementary');
    openRules();
    fireEvent.click(screen.getByRole('checkbox', { name: /loose\.ts/ }));
    expect(screen.getByText('2. Selected (1)')).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'View' }));
    expect(screen.queryByRole('checkbox', { name: /loose\.ts/ })).toBeNull();
    openRules();
    expect(screen.getByText('2. Selected (1)')).toBeTruthy();
  });

  it('moves between the tabs with the arrow keys and shows one panel at a time', async () => {
    show(answer(BEFORE));
    await screen.findByRole('complementary');
    const view = screen.getByRole('tab', { name: 'View' });
    const rules = screen.getByRole('tab', { name: 'Rules' });
    expect(view.getAttribute('aria-selected')).toBe('true');
    expect(rules.getAttribute('aria-selected')).toBe('false');
    expect(screen.getByRole('tabpanel', { name: 'View' })).toBeTruthy();
    fireEvent.keyDown(view, { key: 'ArrowRight' });
    expect(rules.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(rules);
    expect(screen.queryByRole('tabpanel', { name: 'View' })).toBeNull();
    fireEvent.keyDown(rules, { key: 'ArrowRight' });
    expect(view.getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(view, { key: 'End' });
    expect(rules.getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(rules, { key: 'Home' });
    expect(view.getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(view, { key: 'x' });
    expect(view.getAttribute('aria-selected')).toBe('true');
  });

  it('jumps from the unsorted circle to the unsorted items', async () => {
    const { container } = show(answer(BEFORE));
    await screen.findByRole('complementary');
    fireEvent.click(node(container, 'group:unsorted'));
    press('Pick unsorted items');
    expect(screen.getByRole('tab', { name: 'Rules' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('heading', { name: 'Unsorted files (1)' })).toBeTruthy();
  });
});

describe('the place of step 3', () => {
  it('is below the scrolling body from the start, and ticking keeps it there', async () => {
    const two: WorkGraphSummary = {
      ...BEFORE,
      files: [...BEFORE.files, { path: 'other.ts', touches: [[1, 1]] }],
    };
    const { container } = show(answer(two));
    const pane = await screen.findByRole('complementary');
    const dock = pane.querySelector('.work-dock') as HTMLElement;
    const body = pane.querySelector('.work-pane-body') as HTMLElement;
    expect(body.contains(dock)).toBe(false);
    expect(pane.lastElementChild?.contains(dock)).toBe(true);
    expect(dock.textContent).toContain(rulesMessages.idle);
    const rows = [...container.querySelectorAll<HTMLInputElement>('.work-pick-list input')];
    fireEvent.click(rows[0] as HTMLElement);
    expect(pane.querySelector('.work-dock')).toBe(dock);
    expect(dock.className).toBe('work-dock');
    expect(dock.textContent).toContain(rulesMessages.nextName(1));
    fireEvent.click(rows[1] as HTMLElement);
    expect(rows.map((row) => row.checked).slice(0, 2)).toEqual([true, true]);
    fireEvent.change(screen.getByLabelText('Feature name'), { target: { value: 'Billing' } });
    expect(dock.textContent).toContain(rulesMessages.willCreate('Billing'));
  });

  it('ends the pane at the bottom of the window, wherever the pane starts', async () => {
    const top = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ top: 240 } as DOMRect);
    show(answer(BEFORE));
    const pane = await screen.findByRole('complementary');
    expect(pane.style.getPropertyValue('--pane-top')).toBe('240px');
    top.mockReturnValue({ top: -50 } as DOMRect);
    fireEvent.scroll(window);
    expect(pane.style.getPropertyValue('--pane-top')).toBe('12px');
    top.mockRestore();
  });
});

describe('what moved', () => {
  it('counts the files and the changes, in the singular and the plural', () => {
    const { moved } = rulesMessages.effect;
    expect(moved('a', 2, 1)).toBe('Updated "a": 1 file (from 2 changes) moved into it.');
    expect(moved('a', 1, 3)).toBe('Updated "a": 3 files (from 1 change) moved into it.');
    expect(moved('a', 0, 1)).toBe('Updated "a": 1 file moved into it.');
  });
});

describe('the effect of a rule', () => {
  it('draws, badges and highlights the feature and says what moved, until dismissed', async () => {
    const { container, saveWorkSettings } = show(answer(BEFORE), answer(AFTER, CHOSEN));
    await screen.findByRole('complementary');
    assignLoose();
    expect(await screen.findByText('Updated "Billing": 1 file (from 1 change) moved into it.')).toBeTruthy();
    expect(saveWorkSettings).toHaveBeenCalledWith(0, CHOSEN);
    expect(node(container, 'feature:Billing').classList.contains('updated')).toBe(true);
    expect(node(container, 'feature:Billing').querySelector('.badge')?.textContent).toBe('Updated');
    press('Show as list');
    expect(container.querySelector('.work-updated-row th')?.textContent).toBe('BillingUpdated');
    press('Dismiss');
    expect(container.querySelector('.work-updated-row')).toBeNull();
    expect(screen.queryByText(/moved into it/)).toBeNull();
  });

  it('draws a feature that holds no commit, and says why nothing moved', async () => {
    const { container } = show(answer(BEFORE), answer(BEFORE, CHOSEN));
    await screen.findByRole('complementary');
    assignLoose();
    expect(await screen.findByText(/another rule claimed those changes/)).toBeTruthy();
    expect(node(container, 'feature:Billing')).toBeTruthy();
  });

  it('says what an undo took away', async () => {
    show(answer(AFTER, CHOSEN), answer(BEFORE));
    await screen.findByRole('complementary');
    openRules();
    press('Undo');
    expect(
      await screen.findByText('Undid rule for loose.ts: 1 commit and 1 file left "Billing".'),
    ).toBeTruthy();
  });
});

describe('the period', () => {
  it('asks for the days, says which are shown, and offers all time when none hold a change', async () => {
    const none = { ...BEFORE, commitCount: 0, features: [], files: [], unsortedCommits: [] };
    const { workGraph } = show(answer(BEFORE), answer(none), answer(BEFORE));
    expect(
      await screen.findByText('Showing all time: 2 commits (saved sets of changes) across 2 files.'),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: 'Last 7 days' }));
    expect(await screen.findByRole('heading', { name: 'No changes in this period' })).toBeTruthy();
    const span = workGraph.mock.calls[1]?.[1];
    expect(Date.parse(`${span?.until}`) - Date.parse(`${span?.since}`)).toBe(6 * 86_400_000);
    expect(screen.getByRole('complementary')).toBeTruthy();
    press('Show all time');
    expect(await screen.findByText(/^Showing all time/)).toBeTruthy();
    expect(workGraph.mock.calls[2]).toEqual([0]);
  });

  it('keeps the graph while two dates are in the wrong order', async () => {
    const { workGraph } = show(answer(BEFORE));
    await screen.findByRole('complementary');
    fireEvent.click(screen.getByRole('radio', { name: 'Between two dates' }));
    await screen.findByText(/^Showing Between two dates/);
    fireEvent.change(screen.getByLabelText('From date'), { target: { value: '9999-01-01' } });
    expect(screen.getByRole('alert', { hidden: false })).toBeTruthy();
    expect(screen.getByText('Choose a start date that is on or before the end date.')).toBeTruthy();
    expect(workGraph).toHaveBeenCalledTimes(2);
  });

  it('counts days back from today, both ends included', () => {
    expect(spanOf(ALL_TIME, NOW)).toBe('all');
    expect(spanOf({ ...ALL_TIME, choice: '30' }, NOW)).toEqual({ since: '2026-03-02', until: '2026-03-31' });
    expect(spanOf({ ...ALL_TIME, choice: 'year' }, NOW)).toEqual({
      since: '2025-04-01',
      until: '2026-03-31',
    });
    const custom = choosePeriod(ALL_TIME, 'custom', NOW);
    expect(custom).toEqual({ choice: 'custom', from: '2026-03-02', to: '2026-03-31' });
    expect(spanOf({ ...custom, from: '' }, NOW)).toBe('invalid');
    expect(choosePeriod(custom, '7', NOW).from).toBe('2026-03-02');
  });

  it('is asked of the server with both days', async () => {
    const fetched = vi.fn(async () => new Response('{}', { status: 404 }));
    const client = createClient({ token: 't', fetch: fetched as unknown as typeof fetch });
    await client.workGraph(0, { since: '2026-01-01', until: '2026-01-31' });
    expect(String((fetched.mock.calls[0] as unknown[])[0])).toContain(
      '/graph?root=0&since=2026-01-01&until=2026-01-31',
    );
  });
});

describe('the pure parts', () => {
  it('adds a feature of a rule that holds nothing, except under releases', () => {
    expect(withHandMade(BEFORE, CHOSEN).features.map((f) => f.name)).toContain('Billing');
    expect(withHandMade(AFTER, CHOSEN)).toBe(AFTER);
    const releases = { ...BEFORE, grouping: { ...BEFORE.grouping, mode: 'releases' as const } };
    expect(withHandMade(releases, CHOSEN)).toBe(releases);
  });

  it('counts a file the feature already held when more of its changes moved in', () => {
    const more: WorkGraphSummary = { ...AFTER, files: [{ path: 'loose.ts', touches: [[1, 2]] }] };
    expect(movedBetween(AFTER, more, 'Billing')).toEqual({ commits: 0, files: 1 });
    expect(movedBetween(more, AFTER, 'Billing')).toEqual({ commits: 0, files: -1 });
  });

  it('counts what moved', () => {
    expect(movedBetween(BEFORE, AFTER, 'Billing')).toEqual({ commits: 1, files: 1 });
    expect(movedBetween(AFTER, BEFORE, 'Billing')).toEqual({ commits: -1, files: -1 });
  });
});

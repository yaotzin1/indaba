// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_WORK_SETTINGS,
  WORK_ASSIGNMENT_LIMIT,
  type WorkGraphSummary,
  type WorkSettings,
} from '@indaba/core';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createElement as h } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WorkRules } from '../src/ui/WorkRules.js';
import { rulesMessages as words } from '../src/work-rules-messages.js';

// specs/work-graph-feature-rules, AC-07, AC-10, AC-15 and AC-16: rules of your own.

afterEach(cleanup);

const ID = 'abcdef0123'.repeat(4);
const COMMIT = `1970-01-02 — <b>fix</b> (${ID.slice(0, 7)})`;

const SUMMARY: WorkGraphSummary = {
  version: 1,
  project: 'demo',
  head: ID,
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
    considered: 3,
    examples: [],
    reason: 'too-few-files',
  },
  features: [
    { name: 'login', commits: 1, fileCount: 1, firstTime: 0, lastTime: 0, rules: { scope: 1 } },
    { name: 'unsorted', commits: 1, fileCount: 2, firstTime: 0, lastTime: 0, rules: { unsorted: 1 } },
  ],
  files: [
    { path: 'src/auth/in.ts', touches: [[0, 1]] },
    { path: 'lib/x/y.ts', touches: [[1, 1]] },
    { path: 'readme', touches: [[1, 1]] },
  ],
  unsortedCommits: [{ id: ID, time: 86_400, subject: '<b>fix</b>' }],
};

function show(settings: WorkSettings = DEFAULT_WORK_SETTINGS, summary = SUMMARY, busy = false) {
  const onChange = vi.fn<(settings: WorkSettings) => void>();
  const view = render(h(WorkRules, { summary, settings, busy, onChange }));
  return { onChange, ...view };
}

const type = (label: string, value: string): void => {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
};
/** The row of an entry is a label holding its checkbox, its name and its badge. */
const tick = (name: string): void => {
  const box = screen.getAllByRole('checkbox').find((b) => b.parentElement?.children[1]?.textContent === name);
  fireEvent.click(box as HTMLElement);
};
const press = (name: string): void => {
  fireEvent.click(screen.getByRole('button', { name }));
};
const problems = (): string[] => screen.queryAllByRole('alert').map((alert) => alert.textContent ?? '');
const selected = (): string => screen.getByRole('heading', { name: /2\. Selected/ }).textContent ?? '';

describe('rules of your own', () => {
  it('offers the unsorted items first, grouped and named, as text only', () => {
    const { container } = show();
    for (const title of ['Unsorted folders (1)', 'Unsorted files (2)', 'Unsorted changes (1)']) {
      expect(screen.getByRole('heading', { name: title })).toBeTruthy();
    }
    expect(screen.getByText(COMMIT)).toBeTruthy();
    expect(container.querySelector('b')).toBeNull();
    expect(screen.queryByText('src/auth')).toBeNull();
    press(words.allTab(4));
    expect(screen.getByText('src/auth')).toBeTruthy();
    // `src` and `src/auth` both hold only the file of that feature.
    expect(screen.getAllByText(words.currentlyIn('login'))).toHaveLength(2);
  });

  it('keeps what is selected in sight under a filter and another tab, and unselects it', () => {
    show();
    expect(screen.getByText(words.nothingSelected)).toBeTruthy();
    tick('readme');
    tick('lib/x');
    type(words.filter, 'zzz');
    expect(screen.getByText(words.noMatch('zzz'))).toBeTruthy();
    press(words.allTab(4));
    expect(selected()).toBe('2. Selected (2)');
    expect(screen.getByText('file: readme')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: words.unselect('readme') }));
    expect(selected()).toBe('2. Selected (1)');
    press(words.clearFilter);
    press(words.clearAll);
    expect(selected()).toBe('2. Selected (0)');
  });

  it('gives what is selected a feature, replacing an earlier rule, and says what it will do', () => {
    const settings: WorkSettings = {
      ...DEFAULT_WORK_SETTINGS,
      assignments: [{ kind: 'file', target: 'readme', feature: 'old' }],
    };
    const { onChange } = show(settings);
    expect(screen.getByText(words.idle)).toBeTruthy();
    press(words.save);
    expect(problems()).toEqual([words.badName]);
    type(words.featureName, 'Unsorted');
    press(words.save);
    expect(problems()).toEqual([words.badName]);
    type(words.featureName, ' docs ');
    press(words.save);
    expect(problems()).toEqual([words.noSelection]);
    tick('readme');
    tick('lib/x');
    tick(COMMIT);
    expect(screen.getByText(words.nextSave(words.willCreate('docs')))).toBeTruthy();
    press('login');
    expect(screen.getByText(words.nextSave(words.willMove('login')))).toBeTruthy();
    type(words.featureName, 'docs');
    press(words.save);
    expect(onChange).toHaveBeenCalledWith({
      ...DEFAULT_WORK_SETTINGS,
      assignments: [
        { kind: 'file', target: 'readme', feature: 'docs' },
        { kind: 'folder', target: 'lib/x', feature: 'docs' },
        { kind: 'commit', target: ID, feature: 'docs' },
      ],
    });
    expect(selected()).toBe('2. Selected (0)');
    expect(problems()).toEqual([]);
  });

  it('keeps the name, the next step and the button in one box, before and after ticking', () => {
    const { container } = show();
    const dock = container.querySelector('.work-dock') as HTMLElement;
    expect(dock.querySelector('input')).toBeTruthy();
    expect(dock.textContent).toContain(words.idle);
    expect(dock.textContent).toContain(words.save);
    tick('readme');
    expect(dock.querySelector('.work-next')?.textContent).toBe(words.nextName(1));
    press(words.clearAll);
    expect(container.querySelector('.work-dock')).toBe(dock);
    expect(dock.textContent).toContain(words.idle);
  });

  it('gives that box a fixed height outside the flow of rows, and scrolls only the body above it', () => {
    const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../src/styles.css'), 'utf8');
    const rules = (name: string): string =>
      [...css.matchAll(new RegExp(`\\.${name}(?![\\w-])[^{}]*\\{([^}]*)\\}`, 'g'))]
        .map((block) => block[1])
        .join('');
    expect(rules('work-dock')).toContain('height: 17rem');
    expect(rules('work-dock')).not.toMatch(/position:/);
    expect(rules('work-pane-body')).toContain('overflow-y: auto');
    for (const name of ['work-rules-list', 'work-pick-list', 'work-chips', 'work-modes']) {
      expect(rules(name), name).not.toMatch(/max-height|overflow(-y)?:/);
    }
  });

  it('lists the saved rules and undoes one', () => {
    const settings: WorkSettings = {
      ...DEFAULT_WORK_SETTINGS,
      assignments: [
        { kind: 'commit', target: ID, feature: 'a' },
        { kind: 'folder', target: 'src', feature: 'b' },
      ],
    };
    const { onChange } = show(settings);
    expect(screen.getByRole('heading', { name: words.saved(2) })).toBeTruthy();
    expect(screen.getByText(`single change ${ID.slice(0, 7)} → a`)).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: words.undo })[0] as HTMLElement);
    expect(onChange).toHaveBeenCalledWith({ ...settings, assignments: [settings.assignments[1]] });
  });

  it('says when nothing is unsorted and no rule was saved', () => {
    show(DEFAULT_WORK_SETTINGS, { ...SUMMARY, features: [], files: [], unsortedCommits: [] });
    press(words.unsortedTab(0));
    expect(screen.getByText(words.nothingUnsorted)).toBeTruthy();
    expect(screen.getByText(words.noRules)).toBeTruthy();
  });

  it('refuses a rule there is no room for', () => {
    const settings: WorkSettings = {
      ...DEFAULT_WORK_SETTINGS,
      assignments: Array.from({ length: WORK_ASSIGNMENT_LIMIT }, (_, n) => ({
        kind: 'file' as const,
        target: `f${n}`,
        feature: 'a',
      })),
    };
    const { onChange } = show(settings);
    type(words.featureName, 'docs');
    tick('readme');
    press(words.save);
    expect(problems()).toEqual([words.full]);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('waits while saving, and is paused for releases', () => {
    show(DEFAULT_WORK_SETTINGS, SUMMARY, true);
    expect((screen.getByRole('button', { name: words.save }) as HTMLButtonElement).disabled).toBe(true);
    cleanup();
    show({ ...DEFAULT_WORK_SETTINGS, grouping: 'releases' });
    expect(screen.getByText(words.releases)).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });
});

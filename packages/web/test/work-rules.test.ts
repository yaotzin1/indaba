// @vitest-environment happy-dom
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

// specs/work-graph-feature-rules, AC-07 and AC-10: rules of your own.

afterEach(cleanup);

const ID = 'abcdef0123'.repeat(4);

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
const tick = (label: string): void => {
  fireEvent.click(screen.getAllByLabelText(label).at(-1) as HTMLElement);
};
const press = (name: string): void => {
  fireEvent.click(screen.getByRole('button', { name }));
};
const problems = (): string[] => screen.queryAllByRole('alert').map((alert) => alert.textContent ?? '');

describe('rules of your own', () => {
  it('names a feature and gives it the folders picked, keeping a picked one in sight', () => {
    const { onChange } = show();
    press(words.addFeature);
    expect(problems()).toEqual([words.badName]);
    type(words.featureName, 'Unsorted');
    press(words.addFeature);
    expect(problems()).toEqual([words.badName]);
    type(words.featureName, ' sign in ');
    press(words.addFeature);
    expect(problems()).toEqual([words.noFolder]);
    fireEvent.click(screen.getAllByLabelText('src/auth')[0] as HTMLElement);
    type(words.findFolder, 'LIB');
    expect(screen.queryByLabelText('src')).toBeNull();
    expect(screen.getByLabelText('src/auth')).toBeTruthy();
    press(words.addFeature);
    expect(onChange).toHaveBeenCalledWith({
      ...DEFAULT_WORK_SETTINGS,
      assignments: [{ kind: 'folder', target: 'src/auth', feature: 'sign in' }],
    });
    expect(problems()).toEqual([]);
  });

  it('gives unsorted files, folders and commits a feature, replacing an earlier choice', () => {
    const settings: WorkSettings = {
      ...DEFAULT_WORK_SETTINGS,
      assignments: [{ kind: 'file', target: 'readme', feature: 'old' }],
    };
    const { onChange, container } = show(settings);
    expect(container.querySelector('b')).toBeNull();
    expect(screen.queryByLabelText('src/auth/in.ts')).toBeNull();
    type(words.target, 'docs');
    press(words.assign);
    expect(problems()).toEqual([words.noEntry]);
    tick('readme');
    tick('lib/x');
    tick(`${ID.slice(0, 7)} 1970-01-02 <b>fix</b>`);
    // Ticked twice is not picked.
    tick('lib/x/y.ts');
    tick('lib/x/y.ts');
    press(words.assign);
    expect(onChange).toHaveBeenCalledWith({
      ...DEFAULT_WORK_SETTINGS,
      assignments: [
        { kind: 'file', target: 'readme', feature: 'docs' },
        { kind: 'folder', target: 'lib/x', feature: 'docs' },
        { kind: 'commit', target: ID, feature: 'docs' },
      ],
    });
  });

  it('lists the choices and undoes one', () => {
    const settings: WorkSettings = {
      ...DEFAULT_WORK_SETTINGS,
      assignments: [
        { kind: 'commit', target: ID, feature: 'a' },
        { kind: 'folder', target: 'src', feature: 'b' },
      ],
    };
    const { onChange } = show(settings);
    expect(screen.getByText(ID.slice(0, 7))).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: words.undo })[0] as HTMLElement);
    expect(onChange).toHaveBeenCalledWith({ ...settings, assignments: [settings.assignments[1]] });
  });

  it('says when nothing is unsorted and no choice was made', () => {
    show(DEFAULT_WORK_SETTINGS, { ...SUMMARY, features: [], files: [], unsortedCommits: [] });
    expect(screen.getByText(words.nothingUnsorted)).toBeTruthy();
    expect(screen.getByText(words.noChoices)).toBeTruthy();
  });

  it('refuses a choice there is no room for', () => {
    const settings: WorkSettings = {
      ...DEFAULT_WORK_SETTINGS,
      assignments: Array.from({ length: WORK_ASSIGNMENT_LIMIT }, (_, n) => ({
        kind: 'file' as const,
        target: `f${n}`,
        feature: 'a',
      })),
    };
    const { onChange } = show(settings);
    type(words.target, 'docs');
    tick('readme');
    press(words.assign);
    expect(problems()).toEqual([words.full]);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('waits while saving, and does not apply to releases', () => {
    show(DEFAULT_WORK_SETTINGS, SUMMARY, true);
    expect((screen.getByRole('button', { name: words.addFeature }) as HTMLButtonElement).disabled).toBe(true);
    cleanup();
    show({ ...DEFAULT_WORK_SETTINGS, grouping: 'releases' });
    expect(screen.getByText(words.releases)).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });
});

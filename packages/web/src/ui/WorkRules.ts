/**
 * Rules of your own (specs/work-graph-feature-rules, AC-07, AC-10, AC-15 and AC-16): a person ticks folders, files and
 * commits, sees what is selected in one place, and gives it to a feature. It changes only the `assignments` of the
 * settings. The selection lives in this component, so closing or hiding it clears the selection.
 */

import {
  DEFAULT_WORK_SETTINGS,
  MAX_WORK_SETTINGS_BYTES,
  parseWorkSettings,
  type WorkAssignment,
  type WorkAssignmentKind,
  type WorkGraphSummary,
  type WorkSettings,
} from '@indaba/core';
import { createElement as h, type ReactElement, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { dayOf } from '../work-model.js';
import { rulesMessages } from '../work-rules-messages.js';

const UNSORTED = 'unsorted';
const KINDS = ['folder', 'file', 'commit'] as const;

export interface WorkRulesProps {
  readonly summary: WorkGraphSummary;
  readonly settings: WorkSettings;
  readonly busy: boolean;
  readonly onChange: (settings: WorkSettings) => void;
  /** The place reserved for step 3 at the bottom of the pane; without one it follows step 2. */
  readonly dock?: HTMLElement | null;
}

interface Entry {
  readonly kind: WorkAssignmentKind;
  readonly target: string;
  readonly label: string;
  /** The feature a folder is in now. */
  readonly current?: string;
}

const keyOf = (entry: { readonly kind: string; readonly target: string }): string =>
  `${entry.kind} ${entry.target}`;

/** Core's validator decides what may be saved, so the page asks it about one choice. */
const allowed = (assignment: WorkAssignment): boolean =>
  parseWorkSettings({ ...DEFAULT_WORK_SETTINGS, assignments: [assignment] }) !== undefined;
const isFeatureName = (feature: string): boolean => allowed({ kind: 'folder', target: 'a', feature });
const isTarget = (entry: Entry): boolean => allowed({ kind: entry.kind, target: entry.target, feature: 'a' });

const parentOf = (path: string): string => path.slice(0, Math.max(0, path.lastIndexOf('/')));

/** Every folder of the project, with the feature most changes of its files belong to. */
function allFolders(summary: WorkGraphSummary): readonly Entry[] {
  const folders = new Map<string, Map<number, number>>();
  for (const file of summary.files) {
    for (let folder = parentOf(file.path); folder !== ''; folder = parentOf(folder)) {
      const votes = folders.get(folder) ?? new Map<number, number>();
      for (const [feature, commits] of file.touches) {
        votes.set(feature, (votes.get(feature) ?? 0) + commits);
      }
      folders.set(folder, votes);
    }
  }
  return [...folders]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([folder, votes]): Entry => {
      const most = [...votes].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0];
      const current = most === undefined ? undefined : summary.features[most[0]]?.name;
      return {
        kind: 'folder',
        target: folder,
        label: folder,
        ...(current === undefined ? {} : { current }),
      };
    })
    .filter(isTarget);
}

/** What belongs to no feature. An entry that could not be saved, such as a cleaned path, is not offered. */
function unsortedOf(summary: WorkGraphSummary): readonly Entry[] {
  const at = summary.features.findIndex((feature) => feature.name === UNSORTED);
  const paths = summary.files
    .filter((file) => file.touches.some(([feature]) => feature === at))
    .map((file) => file.path);
  const folders = [...new Set(paths.map(parentOf))].filter((folder) => folder !== '').sort();
  return [
    ...folders.map((folder): Entry => ({ kind: 'folder', target: folder, label: folder })),
    ...paths.map((path): Entry => ({ kind: 'file', target: path, label: path })),
    ...summary.unsortedCommits.map(
      (commit): Entry => ({
        kind: 'commit',
        target: commit.id,
        label: `${dayOf(commit.time)} — ${commit.subject} (${commit.id.slice(0, 7)})`,
      }),
    ),
  ].filter(isTarget);
}

/** The settings with these choices added, or undefined when there is no room for them. */
function withChoices(
  settings: WorkSettings,
  picked: readonly Entry[],
  feature: string,
): WorkSettings | undefined {
  const added = picked.map(({ kind, target }) => ({ kind, target, feature }));
  const replaced = new Set(added.map(keyOf));
  const next = parseWorkSettings({
    ...settings,
    assignments: [...settings.assignments.filter((old) => !replaced.has(keyOf(old))), ...added],
  });
  return next === undefined || new TextEncoder().encode(JSON.stringify(next)).length > MAX_WORK_SETTINGS_BYTES
    ? undefined
    : next;
}

const button = (label: string, act: () => void, more: object = {}): ReactElement =>
  h('button', { key: label, type: 'button', onClick: act, ...more }, label);

const textInput = (
  label: string,
  value: string,
  placeholder: string,
  set: (value: string) => void,
): ReactElement =>
  h(
    'label',
    { className: 'work-rules-field' },
    label,
    h('input', {
      className: 'work-input',
      type: 'text',
      value,
      placeholder,
      onChange: (event: { readonly target: { readonly value: string } }) => set(event.target.value),
    }),
  );

function RulesForm(props: WorkRulesProps): ReactElement {
  const { summary, settings, busy, onChange } = props;
  const [picked, setPicked] = useState<ReadonlyMap<string, Entry>>(new Map());
  const [name, setName] = useState('');
  const [problem, setProblem] = useState<string | undefined>(undefined);
  const [query, setQuery] = useState('');
  const [wantedTab, setTab] = useState<'unsorted' | 'all' | undefined>(undefined);
  const unsorted = useMemo(() => unsortedOf(summary), [summary]);
  const folders = useMemo(() => allFolders(summary), [summary]);
  const tab = wantedTab ?? (unsorted.length > 0 ? 'unsorted' : 'all');
  const wanted = query.trim().toLowerCase();
  const matching = (entries: readonly Entry[]): readonly Entry[] =>
    entries.filter((item) => item.label.toLowerCase().includes(wanted));
  const features = summary.features.map((f) => f.name).filter((f) => f !== UNSORTED);
  const feature = name.trim();
  const selected = [...picked.values()];

  const toggle = (item: Entry): void => {
    const next = new Map(picked);
    if (!next.delete(keyOf(item))) {
      next.set(keyOf(item), item);
    }
    setPicked(next);
    setProblem(undefined);
  };
  const save = (): void => {
    if (!isFeatureName(feature)) {
      setProblem(rulesMessages.badName);
      return;
    }
    if (picked.size === 0) {
      setProblem(rulesMessages.noSelection);
      return;
    }
    const next = withChoices(settings, selected, feature);
    if (next === undefined) {
      setProblem(rulesMessages.full);
      return;
    }
    setProblem(undefined);
    setPicked(new Map());
    setName('');
    onChange(next);
  };

  const row = (item: Entry): ReactElement =>
    h(
      'li',
      { key: keyOf(item) },
      h(
        'label',
        { className: 'work-pick-row' },
        h('input', {
          type: 'checkbox',
          checked: picked.has(keyOf(item)),
          onChange: () => toggle(item),
        }),
        h('span', { className: 'work-pick-name' }, item.label),
        h('span', { className: 'work-badge' }, rulesMessages.kind[item.kind]),
        item.current === undefined
          ? null
          : h('span', { className: 'muted' }, rulesMessages.currentlyIn(item.current)),
      ),
    );
  const rows = (): readonly ReactElement[] => {
    const found = matching(tab === 'unsorted' ? unsorted : folders);
    if (found.length === 0) {
      const none = wanted === '' ? rulesMessages.nothingUnsorted : rulesMessages.noMatch(query.trim());
      return [h('p', { key: 'none', className: 'muted' }, none)];
    }
    if (tab === 'all') {
      return [h('ul', { key: 'all', className: 'work-rules-list' }, ...found.map(row))];
    }
    return KINDS.flatMap((kind): ReactElement[] => {
      const items = found.filter((item) => item.kind === kind);
      return items.length === 0
        ? []
        : [
            h('h5', { key: `${kind}-title` }, rulesMessages.groups[kind](items.length)),
            h('ul', { key: kind, className: 'work-rules-list' }, ...items.map(row)),
          ];
    });
  };
  const tabButton = (value: 'unsorted' | 'all', label: string): ReactElement =>
    button(label, () => setTab(value), { 'aria-pressed': tab === value });

  let preview: string = rulesMessages.idle;
  if (picked.size > 0) {
    preview = rulesMessages.nextName(picked.size);
    if (isFeatureName(feature)) {
      preview = rulesMessages.nextSave(
        features.includes(feature) ? rulesMessages.willMove(feature) : rulesMessages.willCreate(feature),
      );
    }
  }

  // The box has one size whether or not something is ticked, so no row moves or is covered when that changes.
  const step3 = h(
    'div',
    { className: 'work-dock' },
    h('h4', null, rulesMessages.step3),
    textInput(rulesMessages.featureName, name, rulesMessages.featureHint, setName),
    h('p', { className: picked.size === 0 ? 'muted' : 'work-next' }, preview),
    button(rulesMessages.save, save, { disabled: busy }),
    h('p', { role: 'alert', className: 'note', hidden: problem === undefined }, problem),
  );

  return h(
    'div',
    null,
    h('h4', null, rulesMessages.step1),
    h('p', { className: 'muted' }, rulesMessages.step1Help),
    h(
      'div',
      { className: 'work-rules-row', role: 'group', 'aria-label': rulesMessages.tabsLabel },
      tabButton('unsorted', rulesMessages.unsortedTab(unsorted.length)),
      tabButton('all', rulesMessages.allTab(folders.length)),
    ),
    h(
      'div',
      { className: 'work-rules-row' },
      textInput(rulesMessages.filter, query, rulesMessages.filterHint, setQuery),
      query === '' ? null : button(rulesMessages.clearFilter, () => setQuery('')),
    ),
    h('div', { className: 'work-pick-list' }, ...rows()),
    h(
      'div',
      { className: 'work-selected' },
      h(
        'div',
        { className: 'work-rules-row' },
        h('h4', null, rulesMessages.step2(picked.size)),
        picked.size === 0 ? null : button(rulesMessages.clearAll, () => setPicked(new Map())),
      ),
      picked.size === 0
        ? h('p', { className: 'muted' }, rulesMessages.nothingSelected)
        : h(
            'ul',
            { className: 'work-rules-list' },
            ...selected.map((item) =>
              h(
                'li',
                { key: keyOf(item), className: 'work-rules-row' },
                h('span', { className: 'work-pick-name' }, `${rulesMessages.kind[item.kind]}: ${item.label}`),
                h(
                  'button',
                  {
                    type: 'button',
                    'aria-label': rulesMessages.unselect(item.label),
                    onClick: () => toggle(item),
                  },
                  rulesMessages.remove,
                ),
              ),
            ),
          ),
    ),
    props.dock ? createPortal(step3, props.dock) : step3,
    features.length === 0
      ? null
      : h(
          'div',
          { className: 'work-rules-row work-chips' },
          h('span', { className: 'muted' }, rulesMessages.existing),
          ...features.map((existing) =>
            button(existing, () => setName(existing), { className: 'work-match' }),
          ),
        ),
  );
}

function SavedRules(props: WorkRulesProps): ReactElement {
  const { settings, busy, onChange } = props;
  const { assignments } = settings;
  return h(
    'section',
    null,
    h('h4', null, rulesMessages.saved(assignments.length)),
    h('p', { className: 'muted' }, rulesMessages.savedHelp),
    assignments.length === 0
      ? h('p', { className: 'muted' }, rulesMessages.noRules)
      : h(
          'ul',
          { className: 'work-rules-list' },
          ...assignments.map((assignment) => {
            const { kind, target, feature } = assignment;
            const shown = kind === 'commit' ? target.slice(0, 7) : target;
            return h(
              'li',
              { key: keyOf(assignment), className: 'work-rules-row' },
              h('span', { className: 'work-pick-name' }, `${rulesMessages.kind[kind]} ${shown} → ${feature}`),
              button(
                rulesMessages.undo,
                () => onChange({ ...settings, assignments: assignments.filter((a) => a !== assignment) }),
                { disabled: busy },
              ),
            );
          }),
        ),
  );
}

export function WorkRules(props: WorkRulesProps): ReactElement {
  if (props.settings.grouping === 'releases') {
    return h('div', { className: 'work-rules-panel' }, h('p', null, rulesMessages.releases));
  }
  return h(
    'div',
    { className: 'work-rules-panel' },
    h('p', { className: 'muted' }, rulesMessages.lead),
    h(RulesForm, props),
    h(SavedRules, props),
  );
}

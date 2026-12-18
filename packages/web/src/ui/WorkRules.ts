/**
 * Rules of your own (specs/work-graph-feature-rules, AC-07 and AC-10): a person gives folders, files and commits to a
 * feature and can undo each choice. It changes only the `assignments` of the settings.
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
import { dayOf } from '../work-model.js';
import { rulesMessages } from '../work-rules-messages.js';

/** The most folders offered for one search. */
const OFFERED = 100;
const UNSORTED = 'unsorted';

export interface WorkRulesProps {
  readonly summary: WorkGraphSummary;
  readonly settings: WorkSettings;
  readonly busy: boolean;
  readonly onChange: (settings: WorkSettings) => void;
}

interface Entry {
  readonly kind: WorkAssignmentKind;
  readonly target: string;
  readonly label: string;
}

const keyOf = (entry: { readonly kind: string; readonly target: string }): string =>
  `${entry.kind} ${entry.target}`;

/** Core's validator decides what may be saved, so the page asks it about one choice. */
const allowed = (assignment: WorkAssignment): boolean =>
  parseWorkSettings({ ...DEFAULT_WORK_SETTINGS, assignments: [assignment] }) !== undefined;
const isFeatureName = (feature: string): boolean => allowed({ kind: 'folder', target: 'a', feature });
const isTarget = (entry: Entry): boolean => allowed({ kind: entry.kind, target: entry.target, feature: 'a' });

const parentOf = (path: string): string => path.slice(0, Math.max(0, path.lastIndexOf('/')));

function foldersOf(paths: readonly string[]): readonly string[] {
  const folders = new Set<string>();
  for (const path of paths) {
    for (let folder = parentOf(path); folder !== ''; folder = parentOf(folder)) {
      folders.add(folder);
    }
  }
  return [...folders].sort();
}

const entry = (kind: WorkAssignmentKind, target: string, label = target): Entry => ({ kind, target, label });

/** What belongs to no feature. An entry that could not be saved, such as a cleaned path, is not offered. */
function unsortedOf(summary: WorkGraphSummary) {
  const at = summary.features.findIndex((feature) => feature.name === UNSORTED);
  const paths = summary.files
    .filter((file) => file.touches.some(([feature]) => feature === at))
    .map((file) => file.path);
  const folders = [...new Set(paths.map(parentOf))].filter((folder) => folder !== '').sort();
  return {
    files: paths.map((path) => entry('file', path)).filter(isTarget),
    folders: folders.map((folder) => entry('folder', folder)).filter(isTarget),
    commits: summary.unsortedCommits
      .map((commit) =>
        entry('commit', commit.id, `${commit.id.slice(0, 7)} ${dayOf(commit.time)} ${commit.subject}`),
      )
      .filter(isTarget),
  };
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

/** A list of checkboxes. */
function Picks(props: {
  readonly title: string;
  readonly entries: readonly Entry[];
  readonly picked: ReadonlyMap<string, Entry>;
  readonly toggle: (entry: Entry) => void;
}): ReactElement | null {
  const { title, entries, picked, toggle } = props;
  if (entries.length === 0) {
    return null;
  }
  return h(
    'fieldset',
    null,
    h('legend', null, title),
    h(
      'ul',
      { className: 'work-rules-list' },
      ...entries.map((item) =>
        h(
          'li',
          { key: keyOf(item) },
          h(
            'label',
            null,
            h('input', { type: 'checkbox', checked: picked.has(keyOf(item)), onChange: () => toggle(item) }),
            item.label,
          ),
        ),
      ),
    ),
  );
}

/** A set of picked entries, the feature they go to, and what stops them from being given to it. */
function useChoice(props: WorkRulesProps, nothingPicked: string) {
  const [picked, setPicked] = useState<ReadonlyMap<string, Entry>>(new Map());
  const [name, setName] = useState('');
  const [problem, setProblem] = useState<string | undefined>(undefined);
  const toggle = (item: Entry): void => {
    const next = new Map(picked);
    if (!next.delete(keyOf(item))) {
      next.set(keyOf(item), item);
    }
    setPicked(next);
  };
  const submit = (): void => {
    const feature = name.trim();
    if (!isFeatureName(feature)) {
      setProblem(rulesMessages.badName);
      return;
    }
    if (picked.size === 0) {
      setProblem(nothingPicked);
      return;
    }
    const next = withChoices(props.settings, [...picked.values()], feature);
    if (next === undefined) {
      setProblem(rulesMessages.full);
      return;
    }
    setProblem(undefined);
    setPicked(new Map());
    setName('');
    props.onChange(next);
  };
  return { picked, toggle, name, setName, problem, submit };
}

function textInput(label: string, value: string, set: (value: string) => void): ReactElement {
  return h(
    'label',
    null,
    label,
    h('input', {
      className: 'work-input',
      type: 'text',
      value,
      onChange: (event: { readonly target: { readonly value: string } }) => set(event.target.value),
    }),
  );
}

function submitRow(
  input: ReactElement | null,
  button: string,
  busy: boolean,
  choice: { readonly problem: string | undefined; readonly submit: () => void },
): readonly ReactElement[] {
  return [
    h(
      'div',
      { key: 'row', className: 'work-rules-row' },
      input,
      h('button', { type: 'button', disabled: busy, onClick: choice.submit }, button),
    ),
    h('p', { key: 'problem', role: 'alert', className: 'note', hidden: !choice.problem }, choice.problem),
  ];
}

function AddFeature(props: WorkRulesProps): ReactElement {
  const choice = useChoice(props, rulesMessages.noFolder);
  const [query, setQuery] = useState('');
  const { files } = props.summary;
  const folders = useMemo(() => foldersOf(files.map((file) => file.path)), [files]);
  const wanted = query.trim().toLowerCase();
  const matches = folders
    .filter((folder) => folder.toLowerCase().includes(wanted))
    .map((folder) => entry('folder', folder))
    .filter(isTarget)
    .slice(0, OFFERED);
  // A picked folder stays in sight when the search no longer finds it, so nothing hidden is given away.
  const shown = new Set(matches.map(keyOf));
  const kept = [...choice.picked.values()].filter((item) => !shown.has(keyOf(item)));
  return h(
    'section',
    null,
    h(
      'div',
      { className: 'work-rules-row' },
      textInput(rulesMessages.featureName, choice.name, choice.setName),
      textInput(rulesMessages.findFolder, query, setQuery),
    ),
    h(Picks, {
      title: rulesMessages.folders,
      entries: [...kept, ...matches],
      picked: choice.picked,
      toggle: choice.toggle,
    }),
    ...submitRow(null, rulesMessages.addFeature, props.busy, choice),
  );
}

function SortUnsorted(props: WorkRulesProps): ReactElement {
  const choice = useChoice(props, rulesMessages.noEntry);
  const { summary } = props;
  const { files, folders, commits } = useMemo(() => unsortedOf(summary), [summary]);
  const title = h('h4', null, rulesMessages.sortTitle);
  if (files.length + folders.length + commits.length === 0) {
    return h('section', null, title, h('p', { className: 'muted' }, rulesMessages.nothingUnsorted));
  }
  const list = (name: string, entries: readonly Entry[]): ReactElement =>
    h(Picks, { title: name, entries, picked: choice.picked, toggle: choice.toggle });
  return h(
    'section',
    null,
    title,
    list(rulesMessages.files, files),
    list(rulesMessages.folders, folders),
    list(rulesMessages.commits, commits),
    ...submitRow(
      textInput(rulesMessages.target, choice.name, choice.setName),
      rulesMessages.assign,
      props.busy,
      choice,
    ),
  );
}

function Choices(props: WorkRulesProps): ReactElement {
  const { settings, busy, onChange } = props;
  const { assignments } = settings;
  return h(
    'section',
    null,
    h('h4', null, rulesMessages.choices),
    assignments.length === 0
      ? h('p', { className: 'muted' }, rulesMessages.noChoices)
      : h(
          'ul',
          { className: 'work-rules-list' },
          ...assignments.map((assignment) =>
            h(
              'li',
              { key: keyOf(assignment), className: 'work-rules-row' },
              h('span', { className: 'muted' }, rulesMessages.kind[assignment.kind]),
              h(
                'span',
                null,
                assignment.kind === 'commit' ? assignment.target.slice(0, 7) : assignment.target,
              ),
              h('span', null, assignment.feature),
              h(
                'button',
                {
                  type: 'button',
                  disabled: busy,
                  onClick: () =>
                    onChange({ ...settings, assignments: assignments.filter((a) => a !== assignment) }),
                },
                rulesMessages.undo,
              ),
            ),
          ),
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
    h(AddFeature, props),
    h(SortUnsorted, props),
    h(Choices, props),
  );
}

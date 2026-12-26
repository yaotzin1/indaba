import type { RegistryEntryView } from '@indaba/engine';
import { clip, type Layout } from './layout.js';
import { lines, safe } from './run-flow-screen.js';
import { asciiScreen, focusTitle, type Row, type Screen, type Tone, tooSmallRows } from './screen.js';
import { keyBar } from './text.js';
import { filterSummary } from './workflow-filter.js';
import { entryRows } from './workflow-rows.js';
import {
  type ManageEdit,
  type ManageList,
  type ManageState,
  visibleRegistryEntries,
} from './workflows-flow.js';

export interface ManageScreenOptions {
  readonly ascii: boolean;
}

const row = (text: string, tone: Tone = 'normal', selected = false): Row => ({ text, tone, selected });

/** A word for the state, so colour is never the only sign (epic R-03). */
function stateWord(entry: RegistryEntryView): string {
  if (entry.validation.state === 'missing') {
    return 'missing';
  }
  if (entry.validation.state === 'invalid') {
    return 'invalid';
  }
  return entry.hidden ? 'hidden' : 'valid';
}

function stateTone(entry: RegistryEntryView): Tone {
  if (entry.validation.state === 'missing') {
    return 'warn';
  }
  if (entry.validation.state === 'invalid') {
    return 'bad';
  }
  return entry.hidden ? 'dim' : 'normal';
}

const KEY_HELP = [
  'Enter, n  start the workflow',
  '/  search   f  state   p  project   t  tag',
  'h  show or hide hidden entries',
  'e  edit   x  hide or show   c  copy',
  'a  add a folder   s  rescan   d  take off',
  'Space  check, then P project, T tags, X hide',
];

function listScreen(state: ManageList, layout: Layout, ascii: boolean): Screen {
  const shown = visibleRegistryEntries(state);
  const hiddenCount = state.entries.filter((e) => e.hidden).length;
  const width = layout.listWidth;
  const rows: Row[] = [];
  const filters = filterSummary(
    {
      state: state.stateFilter,
      project: state.project,
      tag: state.tag,
      search: state.filter,
      showHidden: state.showHidden,
    },
    (text) => safe(text, ascii, 30),
  );
  if (state.truncated) {
    rows.push(
      row(clip('! List may be incomplete: the scan hit its limit.', width, ascii), 'warn'),
      row(clip('  s rescans, a adds a smaller folder.', width, ascii), 'warn'),
    );
  }
  if (filters !== '') {
    rows.push(row(clip(`Showing: ${filters}`, width, ascii), 'accent'));
  }
  if (state.editing || state.filter !== '') {
    rows.push(
      row(
        clip(`filter: ${safe(state.filter, ascii, 40)}${state.editing ? '_' : ''}`, width, ascii),
        'accent',
      ),
    );
  }
  if (state.checked.length > 0) {
    rows.push(row(clip(`${state.checked.length} checked`, width, ascii), 'info'));
  }
  if (state.loading) {
    rows.push(row('looking at the workflows...', 'dim'));
  } else if (state.error !== undefined) {
    rows.push(row(clip(safe(state.error, ascii), width, ascii), 'bad'));
  }
  if (!state.loading && shown.length === 0 && state.error === undefined) {
    rows.push(
      row(
        state.entries.length === 0 ? 'no workflows in the list' : 'nothing to show (h shows hidden ones)',
        'dim',
      ),
    );
  }
  const height = Math.max(1, layout.listRows - rows.length);
  const checked = new Set(state.checked);
  rows.push(
    ...entryRows(
      shown.map((entry) => {
        const word = stateWord(entry);
        return {
          project: safe(entry.project, ascii, 30),
          name: safe(entry.name, ascii, 60),
          path: safe(entry.path, ascii, 200),
          tags: entry.tags.map((t) => safe(t, ascii, 30)),
          state: word === 'valid' ? '' : word,
          tone: stateTone(entry),
          checked: checked.has(entry.id),
        };
      }),
      state.selected,
      width,
      height,
      ascii,
    ),
  );
  const chosen = shown[state.selected];
  const detail: Row[] =
    layout.mode !== 'split' || chosen === undefined
      ? []
      : [
          ...detailRows(chosen, state, layout.detailWidth, ascii),
          row(''),
          ...KEY_HELP.map((line) => row(clip(line, layout.detailWidth, ascii), 'dim')),
        ];
  const hiddenNote = state.showHidden ? 'h hide hidden' : `h show hidden (${hiddenCount})`;
  const bulk = state.checked.length > 0 ? ['P project', 'T add tags', 'X hide'] : [];
  const footerWidth = layout.columns - 1;
  return {
    header: row(clip(`Workflows (${shown.length})`, layout.columns, ascii), 'accent'),
    list: rows.slice(0, layout.listRows),
    detail: detail.slice(0, layout.detailRows),
    dock: [],
    // a line of news takes the whole bottom line, which is wider than the list, until the next key
    footer:
      state.notice !== undefined
        ? row(clip(safe(state.notice, ascii, 200), footerWidth, ascii), 'info')
        : row(
            clip(
              state.editing
                ? 'type to filter   Enter or Esc done   Backspace delete'
                : keyBar(
                    [
                      ...bulk,
                      'j k move',
                      'Enter start',
                      hiddenNote,
                      'Space check',
                      '/ filter',
                      'f state',
                      'e edit',
                      'x hide/show',
                      'c copy',
                      'a add folder',
                      's rescan',
                      'd remove',
                      'p project',
                      't tag',
                    ],
                    'Esc back',
                    footerWidth,
                  ),
              footerWidth,
              ascii,
            ),
            'dim',
          ),
    outputLines: 0,
    ...(layout.titleRows > 0
      ? {
          titles: {
            list: focusTitle(`Workflows (${shown.length})`, true, layout.listWidth, ascii),
            detail: focusTitle('Details', false, layout.detailWidth, ascii),
            dock: row(''),
          },
        }
      : {}),
  };
}

function detailRows(entry: RegistryEntryView, state: ManageList, width: number, ascii: boolean): Row[] {
  const root = state.roots.find((r) => r.id === entry.rootId);
  const validation = entry.validation;
  return [
    row(clip(safe(entry.name, ascii, 80), width, ascii), 'accent'),
    row(clip(`project  ${safe(entry.project, ascii, 60)}`, width, ascii)),
    row(clip(`file     ${safe(entry.path, ascii, 120)}`, width, ascii)),
    ...(root === undefined ? [] : [row(clip(`folder   ${safe(root.name, ascii, 60)}`, width, ascii), 'dim')]),
    ...(entry.tags.length > 0
      ? [row(clip(`tags     ${entry.tags.map((t) => safe(t, ascii, 30)).join(', ')}`, width, ascii), 'dim')]
      : []),
    row(stateWord(entry), stateTone(entry)),
    ...(validation.state === 'invalid'
      ? [row(clip(`- ${safe(validation.message, ascii, 160)}`, width, ascii), 'bad')]
      : []),
    ...(validation.state === 'missing'
      ? [row(clip(`- ${safe(validation.reason, ascii, 160)}`, width, ascii), 'warn')]
      : []),
    ...(entry.removable ? [row('d takes it off the list', 'dim')] : []),
  ];
}

const FIELD_LABELS = ['name   ', 'project', 'tags   '] as const;

function editRows(state: ManageEdit, width: number, ascii: boolean): Row[] {
  const out: Row[] = [
    row('Empty a name or a project to use the default again. Tags are separated by commas.', 'dim'),
  ];
  state.fields.forEach((value, index) => {
    const here = index === state.focus;
    out.push(
      row(
        clip(
          `${here ? '>' : ' '} ${FIELD_LABELS[index]}  ${safe(value, ascii, 200)}${here ? '_' : ''}`,
          width,
          ascii,
        ),
        'normal',
        here,
      ),
    );
  });
  if (state.problem !== undefined) {
    out.push(row(state.problem, 'bad'));
  }
  return out;
}

export function buildManageScreen(state: ManageState, layout: Layout, options: ManageScreenOptions): Screen {
  const screen = manageScreen(state, layout, options);
  return options.ascii ? asciiScreen(screen) : screen;
}

function manageScreen(state: ManageState, layout: Layout, options: ManageScreenOptions): Screen {
  const { ascii } = options;
  if (layout.mode === 'too-small') {
    return {
      header: row('Indaba', 'accent'),
      list: [],
      detail: tooSmallRows(layout),
      dock: [],
      footer: row(''),
      outputLines: 0,
    };
  }
  const width = layout.dialogWidth;
  switch (state.kind) {
    case 'bulkEdit':
      return lines(
        state.field === 'project'
          ? `Assign a project to ${state.back.checked.length} entries`
          : `Add tags to ${state.back.checked.length} entries`,
        'info',
        [
          row(
            state.field === 'project' ? 'The project of every checked entry.' : 'Separate tags with commas.',
            'dim',
          ),
          row(clip(`${state.field}  ${safe(state.text, ascii, 200)}_`, width, ascii)),
          ...(state.problem === undefined ? [] : [row(state.problem, 'bad')]),
        ],
        'Enter save   Esc cancel',
        width,
        ascii,
      );
    case 'list':
      return listScreen(state, layout, ascii);
    case 'edit':
      return lines(
        `Edit ${safe(state.entry.name, ascii, 60)}`,
        'info',
        editRows(state, width, ascii),
        'type to change   Tab next field   Enter save   Esc cancel',
        width,
        ascii,
      );
    case 'copyTo': {
      const body: Row[] = state.naming
        ? [
            row(`into ${safe(state.roots[state.selected]?.name ?? '', ascii, 60)}`, 'dim'),
            row(`file name (empty keeps the name)  ${safe(state.name, ascii, 80)}_`),
            ...(state.problem === undefined ? [] : [row(state.problem, 'bad')]),
          ]
        : state.roots.length === 0
          ? [row('no folder to copy into', 'warn')]
          : state.roots.map((root, index) =>
              row(clip(safe(root.name, ascii, 60), width, ascii), 'normal', index === state.selected),
            );
      return lines(
        `Copy ${safe(state.entry.name, ascii, 60)} to another folder`,
        'info',
        body,
        state.naming ? 'type a name   Enter copy   Esc back' : 'j k move   Enter choose   Esc cancel',
        width,
        ascii,
      );
    }
    case 'copied':
      return lines(
        `Copied as ${state.name}`,
        'good',
        state.toReview.length === 0
          ? [row('nothing to review', 'dim')]
          : [row('Places you will usually change:', 'accent'), ...state.toReview.map((l) => row(`- ${l}`))],
        'any key to go back',
        width,
        ascii,
      );
    case 'addPath':
      return lines(
        'Add a folder',
        'info',
        [
          row('Type the folder. It is shown back to you resolved before anything is added.', 'dim'),
          row(clip(`folder  ${safe(state.path, ascii, 400)}_`, width, ascii)),
          ...(state.problem === undefined ? [] : [row(state.problem, 'bad')]),
        ],
        'Enter look at it   Esc cancel',
        width,
        ascii,
      );
    case 'addAsk': {
      const r = state.resolved;
      return lines(
        'Add this folder?',
        r.alreadyCovered ? 'warn' : 'info',
        [
          row(clip(safe(r.folder, ascii, 400), width, ascii), 'accent'),
          row(`${r.atLeast ? 'at least ' : ''}${r.found} workflow${r.found === 1 ? '' : 's'} found`),
          ...(r.alreadyCovered ? [row('already covered: nothing will change', 'warn')] : []),
        ],
        'y add   n cancel',
        width,
        ascii,
      );
    }
    case 'removeAsk':
      return lines(
        `Take ${safe(state.entry.name, ascii, 60)} off the list?`,
        'warn',
        [row('The file is never deleted.', 'dim')],
        'y take it off   n cancel',
        width,
        ascii,
      );
    case 'busy':
      return lines(
        'Workflows',
        'info',
        [row(state.words, 'dim')],
        'please wait: Ctrl+C waits for this change',
        width,
        ascii,
      );
  }
}

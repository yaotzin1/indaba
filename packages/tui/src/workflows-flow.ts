import type {
  RegistryAddRootRequest,
  RegistryAddRootResponse,
  RegistryAnnotateRequest,
  RegistryCopyRequest,
  RegistryCopyResponse,
  RegistryEntryView,
  RegistryListResponse,
  RegistryResolveRootRequest,
  RegistryResolveRootResponse,
  RegistryRootView,
  RegistryScanResponse,
} from '@indaba/engine';
import { plain } from './run-flow.js';
import { cycle } from './text.js';
import type { KeyName } from './ui-state.js';
import { passes, valuesOf, WORKFLOW_STATES, type WorkflowStateFilter } from './workflow-filter.js';

/**
 * What the terminal application needs of the registry's control (specs/tui-workflows). Declared here, from wire types the
 * engine re-exports, because `@indaba/tui` imports no CLI module; the command line satisfies it with the control `indaba ui`
 * uses, so both views make the same calls and get the same refusals.
 */
export interface RegistryControlPort {
  list(): Promise<RegistryListResponse>;
  scan(): Promise<RegistryScanResponse>;
  annotate(id: string, request: RegistryAnnotateRequest): Promise<RegistryEntryView>;
  copy(id: string, request: RegistryCopyRequest): Promise<RegistryCopyResponse>;
  remove(id: string): Promise<void>;
  resolveRoot(request: RegistryResolveRootRequest): Promise<RegistryResolveRootResponse>;
  addRoot(request: RegistryAddRootRequest): Promise<RegistryAddRootResponse>;
}

export interface RegistryControlRefusal extends Error {
  readonly code: string;
}

/** A refusal is an `Error` named `RegistryControlError` with a string `code`, recognised by name and shape (as the run control's). */
export function isRegistryControlError(error: unknown): error is RegistryControlRefusal {
  return (
    error instanceof Error &&
    error.name === 'RegistryControlError' &&
    typeof (error as { code?: unknown }).code === 'string'
  );
}

/** The longest name or project. The web view's starting value; the control stays the authority. */
export const MAX_ENTRY_TEXT = 120;
/** The most tags an entry may carry. */
export const MAX_TAGS = 20;
/** The longest tag. */
export const MAX_TAG_LENGTH = 40;
/** The longest typed folder path. */
export const MAX_FOLDER_LENGTH = 1024;
/** The longest filter. */
export const MAX_MANAGE_FILTER = 40;
/** The name of a copied file: no folders, no extension. */
export const COPY_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/;

/** The most entries one bulk edit changes. */
export const MAX_BULK = 50;

export interface BulkItem {
  readonly id: string;
  readonly request: RegistryAnnotateRequest;
}

/** How a bulk edit went: what was saved, what was not, and the first reason. */
export interface BulkResult {
  readonly done: number;
  readonly failed: number;
  readonly why?: string | undefined;
}

/** What the component must do once for a state: the state is pure, the doing is not. */
export type ManageEffect =
  | { readonly type: 'list' }
  | { readonly type: 'scan' }
  | { readonly type: 'annotate'; readonly id: string; readonly request: RegistryAnnotateRequest }
  | { readonly type: 'bulk'; readonly items: readonly BulkItem[] }
  | { readonly type: 'copy'; readonly id: string; readonly request: RegistryCopyRequest }
  | { readonly type: 'remove'; readonly id: string }
  | { readonly type: 'resolveRoot'; readonly request: RegistryResolveRootRequest }
  | { readonly type: 'addRoot'; readonly request: RegistryAddRootRequest };

interface Base {
  /** Rises each time a new effect is asked for, so the component runs each exactly once. */
  readonly seq: number;
  readonly effect: ManageEffect | undefined;
}

export interface ManageList extends Base {
  readonly kind: 'list';
  readonly loading: boolean;
  readonly entries: readonly RegistryEntryView[];
  readonly roots: readonly RegistryRootView[];
  readonly truncated: boolean;
  readonly error: string | undefined;
  /** One line of news (a scan's result, a refusal); it goes with the next key. */
  readonly notice: string | undefined;
  readonly filter: string;
  /** Keys are typed into the filter. */
  readonly editing: boolean;
  readonly showHidden: boolean;
  readonly selected: number;
  readonly stateFilter: WorkflowStateFilter;
  readonly project: string | undefined;
  readonly tag: string | undefined;
  /** Ids chosen for a bulk edit: visible entries only, at most {@link MAX_BULK}. */
  readonly checked: readonly string[];
}
/** The project to assign, or the tags to add, being typed for the checked entries. */
export interface ManageBulkEdit extends Base {
  readonly kind: 'bulkEdit';
  readonly field: 'project' | 'tags';
  readonly text: string;
  readonly problem: string | undefined;
  readonly back: ManageList;
}
export interface ManageEdit extends Base {
  readonly kind: 'edit';
  readonly entry: RegistryEntryView;
  /** Name, project, tags (comma separated), as typed. */
  readonly fields: readonly [string, string, string];
  readonly focus: 0 | 1 | 2;
  readonly problem: string | undefined;
  readonly back: ManageList;
}
export interface ManageCopyTo extends Base {
  readonly kind: 'copyTo';
  readonly entry: RegistryEntryView;
  readonly roots: readonly RegistryRootView[];
  readonly selected: number;
  /** The folder is chosen and the optional file name is being typed. */
  readonly naming: boolean;
  readonly name: string;
  readonly problem: string | undefined;
  readonly back: ManageList;
}
export interface ManageCopied extends Base {
  readonly kind: 'copied';
  readonly name: string;
  readonly toReview: readonly string[];
  readonly back: ManageList;
}
export interface ManageAddPath extends Base {
  readonly kind: 'addPath';
  readonly path: string;
  readonly problem: string | undefined;
  readonly back: ManageList;
}
export interface ManageAddAsk extends Base {
  readonly kind: 'addAsk';
  readonly resolved: RegistryResolveRootResponse;
  readonly back: ManageList;
}
export interface ManageRemoveAsk extends Base {
  readonly kind: 'removeAsk';
  readonly entry: RegistryEntryView;
  readonly back: ManageList;
}
/** A call is in flight; the screen waits for its answer and the keys do nothing. */
export interface ManageBusy extends Base {
  readonly kind: 'busy';
  readonly action: 'annotate' | 'bulk' | 'copy' | 'remove' | 'resolveRoot' | 'addRoot' | 'scan';
  readonly words: string;
  readonly back: ManageList;
}

export type ManageState =
  | ManageList
  | ManageEdit
  | ManageBulkEdit
  | ManageCopyTo
  | ManageCopied
  | ManageAddPath
  | ManageAddAsk
  | ManageRemoveAsk
  | ManageBusy;

export type ManageEvent =
  | { readonly press: KeyName }
  | { readonly listed: RegistryListResponse }
  | { readonly scanned: RegistryScanResponse }
  | { readonly annotated: RegistryEntryView }
  | { readonly bulked: BulkResult }
  | { readonly copied: RegistryCopyResponse }
  | { readonly removed: true }
  | { readonly resolved: RegistryResolveRootResponse }
  | { readonly rootAdded: RegistryAddRootResponse }
  | { readonly refused: RegistryControlRefusal }
  | { readonly threw: string };

export interface ManageStep {
  /** The next state; undefined closes the screen and gives Home back. */
  readonly state: ManageState | undefined;
  /** A valid workflow the person asked to start. */
  readonly start?: { readonly id: string; readonly name: string };
}

export function openManage(): ManageList {
  return {
    kind: 'list',
    loading: true,
    entries: [],
    roots: [],
    truncated: false,
    error: undefined,
    notice: undefined,
    filter: '',
    editing: false,
    showHidden: false,
    selected: 0,
    stateFilter: 'all',
    project: undefined,
    tag: undefined,
    checked: [],
    seq: 1,
    effect: { type: 'list' },
  };
}

/** A call is in flight: leaving Home now would not wait for it. */
export function isManageBusy(state: ManageState | undefined): boolean {
  return state?.kind === 'busy';
}

/** The entries the list shows: hidden ones only when asked, and those that pass every filter and the search. */
export function visibleRegistryEntries(state: ManageList): readonly RegistryEntryView[] {
  return state.entries.filter((entry) =>
    passes(
      {
        name: entry.name,
        project: entry.project,
        path: entry.path,
        tags: entry.tags,
        hidden: entry.hidden,
        broken: entry.validation.state !== 'valid',
      },
      {
        state: state.stateFilter,
        project: state.project,
        tag: state.tag,
        search: state.filter,
        showHidden: state.showHidden,
      },
    ),
  );
}

/** A change of filter keeps the checked rows that are still visible and drops the others. */
function refiltered(state: ManageList): ManageList {
  const visible = new Set(visibleRegistryEntries(state).map((entry) => entry.id));
  return { ...state, selected: 0, checked: state.checked.filter((id) => visible.has(id)) };
}

const clampIndex = (value: number, count: number): number =>
  Math.min(Math.max(value, 0), Math.max(0, count - 1));

const printable = (text: string): boolean =>
  text.length > 0 && Array.from(text).every((c) => (c.codePointAt(0) ?? 0) >= 0x20 && c !== '\u007f');

/** The text after a key: typed characters are added up to `limit`, Backspace removes one, other keys change nothing. */
function typed(text: string, press: KeyName, limit: number): string {
  if (press === 'backspace') {
    return Array.from(text).slice(0, -1).join('');
  }
  if (typeof press === 'object' && printable(press.char) && Array.from(text).length < limit) {
    return text + press.char;
  }
  return text;
}

const REFUSALS: Readonly<Record<string, string>> = {
  not_found: 'That workflow is no longer in the list',
  outside_roots: 'That folder is not one the list covers',
  exists: 'A file with that name is already there; choose another name',
  would_return: 'A scan would list it again, so it cannot be taken off',
  not_a_workflow: 'That file is not a workflow',
  store_failed: 'The change could not be saved; nothing was changed',
  not_a_folder: 'That is not a folder',
};

function refusalText(refusal: RegistryControlRefusal): string {
  return REFUSALS[refusal.code] ?? `The change was refused: ${plain(refusal.message, 120)}`;
}

/** Resting: a state with no effect to run. */
const resting = <T extends ManageState>(previous: ManageState, next: Omit<T, 'seq' | 'effect'>): T =>
  ({ ...next, seq: previous.seq, effect: undefined }) as T;

/** A state with an effect to run. */
const doing = <T extends ManageState>(
  previous: ManageState,
  next: Omit<T, 'seq' | 'effect'>,
  effect: ManageEffect,
): T => ({ ...next, seq: previous.seq + 1, effect }) as T;

/** The list again, with `notice`, read afresh. */
function reload(from: ManageState, back: ManageList, notice: string | undefined): ManageList {
  return doing<ManageList>(
    from,
    { ...back, loading: true, error: undefined, notice, editing: false },
    { type: 'list' },
  );
}

/** The list as it was, with one line of news, nothing to run. */
const returning = (from: ManageState, back: ManageList, notice: string | undefined): ManageList =>
  resting<ManageList>(from, { ...back, notice, error: undefined, editing: false });

function busy(
  from: ManageState,
  back: ManageList,
  action: ManageBusy['action'],
  words: string,
  effect: ManageEffect,
): ManageBusy {
  return doing<ManageBusy>(from, { kind: 'busy', action, words, back }, effect);
}

const MISSING = 'A missing entry can only be taken off the list';

function pressInList(state: ManageList, press: KeyName): ManageStep {
  const char = typeof press === 'object' ? press.char : undefined;
  if (state.editing) {
    if (press === 'enter' || press === 'escape') {
      return { state: { ...state, editing: false } };
    }
    const filter = typed(state.filter, press, MAX_MANAGE_FILTER);
    return { state: filter === state.filter ? state : refiltered({ ...state, filter }) };
  }
  const shown = visibleRegistryEntries(state);
  const chosen = shown[clampIndex(state.selected, shown.length)];
  const move = (to: number): ManageStep => ({ state: { ...state, selected: clampIndex(to, shown.length) } });
  const quiet = state.notice === undefined ? state : { ...state, notice: undefined };
  if (press === 'escape') {
    return { state: undefined };
  }
  if (press === 'up' || char === 'k') {
    return move(state.selected - 1);
  }
  if (press === 'down' || char === 'j') {
    return move(state.selected + 1);
  }
  if (press === 'home' || char === 'g') {
    return move(0);
  }
  if (press === 'end' || char === 'G') {
    return move(shown.length - 1);
  }
  if (char === '/') {
    return { state: { ...quiet, editing: true } };
  }
  if (char === 'h') {
    return { state: refiltered({ ...quiet, showHidden: !state.showHidden }) };
  }
  if (char === 'f') {
    return { state: refiltered({ ...quiet, stateFilter: cycle(WORKFLOW_STATES, state.stateFilter) }) };
  }
  if (char === 'p') {
    const projects = [undefined, ...valuesOf(state.entries.map((e) => e.project))];
    return { state: refiltered({ ...quiet, project: cycle(projects, state.project) }) };
  }
  if (char === 't') {
    const tags = [undefined, ...valuesOf(state.entries.flatMap((e) => e.tags))];
    return { state: refiltered({ ...quiet, tag: cycle(tags, state.tag) }) };
  }
  if (state.loading) {
    return { state: quiet };
  }
  if (char === 'r') {
    return { state: reload(state, quiet, undefined) };
  }
  if (char === 's') {
    return { state: busy(state, quiet, 'scan', 'looking at every folder again...', { type: 'scan' }) };
  }
  if (char === 'a') {
    return {
      state: resting<ManageAddPath>(state, { kind: 'addPath', path: '', problem: undefined, back: quiet }),
    };
  }
  if (state.checked.length > 0 && (char === 'P' || char === 'T')) {
    return {
      state: resting<ManageBulkEdit>(state, {
        kind: 'bulkEdit',
        field: char === 'P' ? 'project' : 'tags',
        text: '',
        problem: undefined,
        back: quiet,
      }),
    };
  }
  if (state.checked.length > 0 && char === 'X') {
    const items = state.checked.map((id) => ({ id, request: { hidden: true } }));
    return { state: busy(state, quiet, 'bulk', 'hiding them...', { type: 'bulk', items }) };
  }
  if (chosen === undefined) {
    return { state: quiet };
  }
  if (char === ' ') {
    return { state: toggled(quiet, chosen) };
  }
  if (press === 'enter' || char === 'n') {
    if (chosen.validation.state !== 'valid' || chosen.hidden) {
      return { state: { ...quiet, notice: 'Only a valid workflow that is not hidden can be started' } };
    }
    return { state: quiet, start: { id: chosen.id, name: chosen.name } };
  }
  const missing = chosen.validation.state === 'missing';
  if (char === 'd') {
    return {
      state: chosen.removable
        ? resting<ManageRemoveAsk>(state, { kind: 'removeAsk', entry: chosen, back: quiet })
        : { ...quiet, notice: 'Only a missing entry, or one added by path, can be taken off the list' },
    };
  }
  if (char === 'x' || char === 'e' || char === 'c') {
    if (missing) {
      return { state: { ...quiet, notice: MISSING } };
    }
    if (char === 'x') {
      return {
        state: busy(state, quiet, 'annotate', chosen.hidden ? 'showing it again...' : 'hiding it...', {
          type: 'annotate',
          id: chosen.id,
          request: { hidden: !chosen.hidden },
        }),
      };
    }
    if (char === 'e') {
      return {
        state: resting<ManageEdit>(state, {
          kind: 'edit',
          entry: chosen,
          fields: [chosen.name, chosen.project, chosen.tags.join(', ')],
          focus: 0,
          problem: undefined,
          back: quiet,
        }),
      };
    }
    return {
      state: resting<ManageCopyTo>(state, {
        kind: 'copyTo',
        entry: chosen,
        roots: state.roots.filter((root) => root.readable),
        selected: 0,
        naming: false,
        name: '',
        problem: undefined,
        back: quiet,
      }),
    };
  }
  return { state: quiet };
}

function toggled(state: ManageList, entry: RegistryEntryView): ManageList {
  if (state.checked.includes(entry.id)) {
    return { ...state, checked: state.checked.filter((id) => id !== entry.id) };
  }
  if (entry.validation.state === 'missing') {
    return { ...state, notice: MISSING };
  }
  return state.checked.length >= MAX_BULK
    ? { ...state, notice: `At most ${MAX_BULK} entries can be changed at once` }
    : { ...state, checked: [...state.checked, entry.id] };
}

function saveBulk(state: ManageBulkEdit): ManageStep {
  const problem = (message: string): ManageStep => ({ state: { ...state, problem: message } });
  const { checked, entries } = state.back;
  let items: BulkItem[];
  if (state.field === 'project') {
    const project = state.text.trim();
    if (project === '') {
      return problem('Type the project first.');
    }
    if (Array.from(project).length > MAX_ENTRY_TEXT) {
      return problem(`The project is longer than ${MAX_ENTRY_TEXT} characters.`);
    }
    items = checked.map((id) => ({ id, request: { project } }));
  } else {
    const tags = tagsOf(state.text);
    if (!tags.ok) {
      return problem(tags.message);
    }
    if (tags.value.length === 0) {
      return problem('Type at least one tag.');
    }
    items = checked.map((id) => {
      const before = entries.find((entry) => entry.id === id)?.tags ?? [];
      return { id, request: { tags: [...new Set([...before, ...tags.value])] } };
    });
  }
  return { state: busy(state, state.back, 'bulk', 'saving...', { type: 'bulk', items }) };
}

function pressInBulkEdit(state: ManageBulkEdit, press: KeyName): ManageStep {
  if (press === 'escape') {
    return { state: state.back };
  }
  if (press === 'enter') {
    return saveBulk(state);
  }
  const text = typed(state.text, press, state.field === 'tags' ? MAX_TAGS * (MAX_TAG_LENGTH + 2) : 140);
  return { state: text === state.text ? state : { ...state, text, problem: undefined } };
}

type Parsed<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly message: string };

/** A name or a project: what changed, `null` when it was emptied (the default shows again), nothing when it is as it was. */
function textChange(label: string, typedText: string, before: string): Parsed<string | null | undefined> {
  const text = typedText.trim();
  if (text === before) {
    return { ok: true, value: undefined };
  }
  if (text === '') {
    return { ok: true, value: null };
  }
  if (Array.from(text).length > MAX_ENTRY_TEXT) {
    return { ok: false, message: `The ${label} is longer than ${MAX_ENTRY_TEXT} characters.` };
  }
  return { ok: true, value: text };
}

function tagsOf(text: string): Parsed<readonly string[]> {
  const tags: string[] = [];
  for (const raw of text.split(',')) {
    const tag = raw.trim();
    if (tag === '') {
      continue;
    }
    if (Array.from(tag).length > MAX_TAG_LENGTH) {
      return { ok: false, message: `A tag is longer than ${MAX_TAG_LENGTH} characters.` };
    }
    if (!tags.includes(tag)) {
      tags.push(tag);
    }
  }
  return tags.length > MAX_TAGS
    ? { ok: false, message: `At most ${MAX_TAGS} tags.` }
    : { ok: true, value: tags };
}

function saveEdit(state: ManageEdit): ManageStep {
  const [nameText, projectText, tagsText] = state.fields;
  const name = textChange('name', nameText, state.entry.name);
  const project = textChange('project', projectText, state.entry.project);
  const tags = tagsOf(tagsText);
  for (const parsed of [name, project, tags]) {
    if (!parsed.ok) {
      return { state: { ...state, problem: parsed.message } };
    }
  }
  if (!(name.ok && project.ok && tags.ok)) {
    return { state };
  }
  const tagsChanged = tags.value.join('\n') !== state.entry.tags.join('\n');
  const request: RegistryAnnotateRequest = {
    ...(name.value === undefined ? {} : { name: name.value }),
    ...(project.value === undefined ? {} : { project: project.value }),
    ...(tagsChanged ? { tags: tags.value } : {}),
  };
  if (Object.keys(request).length === 0) {
    return { state: returning(state, state.back, 'Nothing was changed') };
  }
  return {
    state: busy(state, state.back, 'annotate', 'saving...', {
      type: 'annotate',
      id: state.entry.id,
      request,
    }),
  };
}

function pressInEdit(state: ManageEdit, press: KeyName): ManageStep {
  if (press === 'escape') {
    return { state: state.back };
  }
  if (press === 'enter') {
    return saveEdit(state);
  }
  if (press === 'tab' || press === 'down') {
    return { state: { ...state, focus: Math.min(2, state.focus + 1) as 0 | 1 | 2 } };
  }
  if (press === 'shift-tab' || press === 'up') {
    return { state: { ...state, focus: Math.max(0, state.focus - 1) as 0 | 1 | 2 } };
  }
  const limit = state.focus === 2 ? MAX_TAGS * (MAX_TAG_LENGTH + 2) : MAX_ENTRY_TEXT + 20;
  const current = state.fields[state.focus];
  const next = typed(current, press, limit);
  if (next === current) {
    return { state };
  }
  const fields: [string, string, string] = [state.fields[0], state.fields[1], state.fields[2]];
  fields[state.focus] = next;
  return { state: { ...state, fields, problem: undefined } };
}

function pressInCopyTo(state: ManageCopyTo, press: KeyName): ManageStep {
  const char = typeof press === 'object' ? press.char : undefined;
  if (press === 'escape') {
    return { state: state.naming ? { ...state, naming: false, problem: undefined } : state.back };
  }
  if (!state.naming) {
    if (press === 'up' || char === 'k') {
      return { state: { ...state, selected: clampIndex(state.selected - 1, state.roots.length) } };
    }
    if (press === 'down' || char === 'j') {
      return { state: { ...state, selected: clampIndex(state.selected + 1, state.roots.length) } };
    }
    if (press === 'enter' && state.roots[state.selected] !== undefined) {
      return { state: { ...state, naming: true } };
    }
    return { state };
  }
  if (press === 'enter') {
    const root = state.roots[state.selected];
    if (root === undefined) {
      return { state };
    }
    const name = state.name.trim();
    if (name !== '' && !COPY_NAME.test(name)) {
      return {
        state: {
          ...state,
          problem:
            'A file name uses letters, digits, dots, dashes and underscores, and starts with a letter or digit.',
        },
      };
    }
    return {
      state: busy(state, state.back, 'copy', 'copying...', {
        type: 'copy',
        id: state.entry.id,
        request: { rootId: root.id, ...(name === '' ? {} : { name }) },
      }),
    };
  }
  const name = typed(state.name, press, 80);
  return { state: name === state.name ? state : { ...state, name, problem: undefined } };
}

function pressInAddPath(state: ManageAddPath, press: KeyName): ManageStep {
  if (press === 'escape') {
    return { state: state.back };
  }
  if (press === 'enter') {
    const path = state.path.trim();
    if (path === '') {
      return { state: { ...state, problem: 'Type the folder first.' } };
    }
    return {
      state: busy(state, state.back, 'resolveRoot', 'looking at that folder...', {
        type: 'resolveRoot',
        request: { path },
      }),
    };
  }
  const path = typed(state.path, press, MAX_FOLDER_LENGTH);
  return { state: path === state.path ? state : { ...state, path, problem: undefined } };
}

function yesNo(press: KeyName): 'yes' | 'no' | undefined {
  const char = typeof press === 'object' ? press.char : undefined;
  if (char === 'y') {
    return 'yes';
  }
  return char === 'n' || press === 'escape' ? 'no' : undefined;
}

/** What a finished call does to the list: the news, and a fresh read. */
function after(state: ManageBusy, notice: string): ManageStep {
  return { state: reload(state, state.back, notice) };
}

function answered(state: ManageBusy, event: ManageEvent): ManageStep {
  if ('refused' in event) {
    const text = refusalText(event.refused);
    return {
      state:
        event.refused.code === 'not_found'
          ? reload(state, state.back, text)
          : returning(state, state.back, text),
    };
  }
  if ('threw' in event) {
    return { state: returning(state, state.back, `The change failed: ${plain(event.threw, 120)}`) };
  }
  switch (state.action) {
    case 'annotate':
      if (!('annotated' in event)) {
        return { state };
      }
      // the saved entry is shown at once, so a row that was just hidden is not left on screen while the list reloads
      return {
        state: reload(
          state,
          {
            ...state.back,
            entries: state.back.entries.map((e) => (e.id === event.annotated.id ? event.annotated : e)),
          },
          `Saved ${plain(event.annotated.name, 60)}`,
        ),
      };
    case 'bulk': {
      if (!('bulked' in event)) {
        return { state };
      }
      const { done, failed, why } = event.bulked;
      const notice =
        failed === 0
          ? `Changed ${done}`
          : `Changed ${done}, ${failed} failed${why === undefined ? '' : `: ${plain(why, 100)}`}`;
      return { state: reload(state, { ...state.back, checked: [] }, notice) };
    }
    case 'remove':
      return 'removed' in event ? after(state, 'Taken off the list; the file is untouched') : { state };
    case 'scan':
      return 'scanned' in event ? after(state, scanNotice(event.scanned)) : { state };
    case 'copy':
      return 'copied' in event
        ? {
            state: resting<ManageCopied>(state, {
              kind: 'copied',
              name: plain(event.copied.entry.name, 80),
              toReview: event.copied.toReview.map((line) => plain(line, 160)),
              back: reload(state, state.back, undefined),
            }),
          }
        : { state };
    case 'resolveRoot':
      return 'resolved' in event
        ? {
            state: resting<ManageAddAsk>(state, {
              kind: 'addAsk',
              resolved: event.resolved,
              back: state.back,
            }),
          }
        : { state };
    case 'addRoot': {
      if (!('rootAdded' in event)) {
        return { state };
      }
      const { root, alreadyCovered, report } = event.rootAdded;
      return after(
        state,
        alreadyCovered
          ? `${plain(root.name, 60)} was already covered`
          : `Added ${plain(root.name, 60)}: ${report.found} found, ${report.added} new`,
      );
    }
  }
}

/** One line for a scan: what the folders held and what changed. */
function scanNotice(response: RegistryScanResponse): string {
  const sum = (pick: (r: RegistryScanResponse['reports'][number]) => number): number =>
    response.reports.reduce((total, report) => total + pick(report), 0);
  const parts = [
    `${sum((r) => r.found)} found`,
    `${sum((r) => r.added)} new`,
    `${sum((r) => r.changed)} changed`,
    `${sum((r) => r.moved)} moved`,
    `${sum((r) => r.missing)} missing`,
    `${sum((r) => r.invalid)} invalid`,
  ];
  const cut = response.reports.some((r) => r.truncated)
    ? '; a limit stopped a folder, so the list may be incomplete'
    : '';
  return `Looked at ${response.reports.length} folder${response.reports.length === 1 ? '' : 's'}: ${parts.join(', ')}${cut}`;
}

/** One step of the screen: the next state, or undefined to close it. Pure. */
export function reduceManage(state: ManageState, event: ManageEvent): ManageStep {
  switch (state.kind) {
    case 'list': {
      if ('listed' in event) {
        const next = { ...state, entries: event.listed.entries };
        const shown = visibleRegistryEntries(next);
        const visible = new Set(shown.map((entry) => entry.id));
        return {
          state: {
            ...state,
            loading: false,
            entries: event.listed.entries,
            roots: event.listed.roots,
            truncated: event.listed.truncated,
            error: undefined,
            selected: clampIndex(state.selected, shown.length),
            checked: state.checked.filter((id) => visible.has(id)),
            effect: undefined,
          },
        };
      }
      if ('refused' in event || 'threw' in event) {
        const text = 'refused' in event ? refusalText(event.refused) : plain(event.threw, 160);
        return { state: { ...state, loading: false, error: text, effect: undefined } };
      }
      return 'press' in event ? pressInList(state, event.press) : { state };
    }
    case 'edit':
      return 'press' in event ? pressInEdit(state, event.press) : { state };
    case 'bulkEdit':
      return 'press' in event ? pressInBulkEdit(state, event.press) : { state };
    case 'copyTo':
      return 'press' in event ? pressInCopyTo(state, event.press) : { state };
    case 'copied':
      return 'press' in event ? { state: state.back } : { state };
    case 'addPath':
      return 'press' in event ? pressInAddPath(state, event.press) : { state };
    case 'addAsk': {
      if (!('press' in event)) {
        return { state };
      }
      const answer = yesNo(event.press);
      if (answer === 'no') {
        return { state: state.back };
      }
      return answer === 'yes'
        ? {
            state: busy(state, state.back, 'addRoot', 'adding the folder...', {
              type: 'addRoot',
              request: { folder: state.resolved.folder },
            }),
          }
        : { state };
    }
    case 'removeAsk': {
      if (!('press' in event)) {
        return { state };
      }
      const answer = yesNo(event.press);
      if (answer === 'no') {
        return { state: state.back };
      }
      return answer === 'yes'
        ? {
            state: busy(state, state.back, 'remove', 'taking it off the list...', {
              type: 'remove',
              id: state.entry.id,
            }),
          }
        : { state };
    }
    case 'busy':
      return 'press' in event ? { state } : answered(state, event);
  }
}

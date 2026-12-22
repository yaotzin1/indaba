import type {
  RegistryAnnotateRequest,
  RegistryEntryView,
  RegistryListResponse,
  WorkflowSummary,
} from '@indaba/core';
import { coreAddons, Gridwright, type GridwrightColumn, responsive } from 'apsw-gridwright/react';
import {
  createContext,
  createElement as h,
  type MouseEvent,
  type ReactElement,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import { ApiFailure, type Client, type Failure, type RegistryAnswer } from '../client.js';
import { costTip } from '../cost.js';
import { type Clock, formatRunCost, formatWhen } from '../format.js';
import { messages } from '../messages.js';
import {
  bulkPlan,
  bulkSentence,
  filterRows,
  keepVisible,
  MAX_BULK,
  projectsOf,
  refusalWords,
  rowsOf,
  type StateFilter,
  scanSentence,
  tagsOf,
  type WorkflowRow,
  withAddedTags,
} from '../registry-model.js';
import { StateChip } from './parts.js';
import { RowMenu } from './RowMenu.js';
import { RunPanel } from './RunPanel.js';
import { hrefOf, isPlainClick, type Navigate } from './router.js';
import { BulkDialog, CopyDialog, EditDialog, ImportDialog, RemoveDialog } from './WorkflowDialogs.js';

export interface WorkflowsScreenProps {
  readonly client: Client;
  readonly clock: Clock;
  readonly navigate: Navigate;
  readonly onFatal: (failure: Failure) => void;
  /** Show hidden, from the address (parent C-05). */
  readonly showHidden: boolean;
  /** Whether this server opens workflow files, so a name can lead to the source view. */
  readonly canOpen: boolean;
  /** Starts a new workflow; absent where the server writes no workflow. */
  readonly onNew?: () => void;
  /** Whether this server starts runs; without it every Run says why it is off. */
  readonly canRun?: boolean;
  /** Whether the person was already told, this session, that closing indaba ui stops the runs. */
  readonly noticeSeen?: boolean;
  readonly onNoticeSeen?: () => void;
  readonly pollMs?: number;
}

type Dialog = 'edit' | 'copy' | 'remove' | 'import' | 'bulk-project' | 'bulk-tags';

/** What the cells of a row need from the screen; a context, so a change reaches cells the grid does not redraw. */
interface RowTools {
  readonly checked: ReadonlySet<string>;
  readonly toggle: (id: string) => void;
  readonly canRun: boolean;
  readonly canOpen: boolean;
  readonly run: (row: WorkflowRow) => void;
  readonly open: (row: WorkflowRow, view: 'graph' | 'source') => void;
  readonly edit: (row: WorkflowRow) => void;
  readonly copy: (row: WorkflowRow) => void;
  readonly hide: (row: WorkflowRow) => void;
  readonly remove: (row: WorkflowRow) => void;
}

const Tools = createContext<RowTools | undefined>(undefined);

const noop = (): void => undefined;
const MAX_TAG_PILLS = 3;

/** Why Run is off for this row, or undefined when it can start (spec AC-08). */
function whyNotRun(row: WorkflowRow, canRun: boolean): string | undefined {
  const why = messages.registry.rowActions.cannotRun;
  if (!canRun) {
    return why.server;
  }
  if (row.entry.hidden) {
    return why.hidden;
  }
  switch (row.entry.validation.state) {
    case 'missing':
      return why.missing;
    case 'invalid':
      return why.invalid;
    case 'valid':
      return undefined;
  }
}

function CheckCell(props: { readonly row: WorkflowRow }): ReactElement | null {
  const tools = useContext(Tools);
  if (tools === undefined) {
    return null;
  }
  return h('input', {
    type: 'checkbox',
    checked: tools.checked.has(props.row.id),
    'aria-label': messages.registry.rowActions.check(props.row.name),
    onChange: () => tools.toggle(props.row.id),
  });
}

function ActionsCell(props: { readonly row: WorkflowRow }): ReactElement | null {
  const tools = useContext(Tools);
  const reasonId = useId();
  if (tools === undefined) {
    return null;
  }
  const { row } = props;
  const a = messages.registry.rowActions;
  const noRun = whyNotRun(row, tools.canRun);
  const missing = row.entry.validation.state === 'missing';
  const noEdit = !tools.canOpen ? a.cannotEdit.server : missing ? a.cannotEdit.missing : undefined;
  const hidden = row.entry.hidden;
  return h(
    'span',
    { className: 'row-actions' },
    h(
      'button',
      {
        type: 'button',
        className: 'primary',
        disabled: noRun !== undefined,
        title: noRun,
        'aria-label': a.runLabel(row.name),
        'aria-describedby': noRun === undefined ? undefined : reasonId,
        onClick: () => tools.run(row),
      },
      a.run,
    ),
    noRun === undefined ? null : h('span', { id: reasonId, className: 'visually-hidden' }, noRun),
    h(
      'button',
      {
        type: 'button',
        disabled: noEdit !== undefined,
        title: noEdit,
        'aria-label': a.editLabel(row.name),
        onClick: () => tools.open(row, 'graph'),
      },
      a.edit,
    ),
    h(RowMenu, {
      label: a.moreLabel(row.name),
      text: a.more,
      items: [
        {
          id: 'source',
          label: a.viewSource,
          disabled: !tools.canOpen || missing,
          onSelect: () => tools.open(row, 'source'),
        },
        { id: 'duplicate', label: a.duplicate, onSelect: () => tools.copy(row) },
        { id: 'metadata', label: a.editMetadata, onSelect: () => tools.edit(row) },
        { id: 'hide', label: hidden ? a.show : a.hide, onSelect: () => tools.hide(row) },
        { id: 'remove', label: a.remove, onSelect: () => tools.remove(row) },
      ],
    }),
  );
}

function columns(clock: Clock, navigate: Navigate, canOpen: boolean): GridwrightColumn<WorkflowRow>[] {
  const open = (id: string) => (event: MouseEvent<HTMLAnchorElement>) => {
    if (isPlainClick(event)) {
      event.preventDefault();
      navigate({ name: 'workflow', workflowId: id });
    }
  };
  const c = messages.registry.columns;
  return [
    {
      id: 'check',
      header: c.check,
      sortable: false,
      searchable: false,
      exportable: false,
      width: 44,
      accessor: () => '',
      cell: ({ row }) => h(CheckCell, { row }),
    },
    {
      id: 'name',
      header: c.name,
      accessor: (row) => row.name,
      cell: ({ row }) =>
        h(
          'span',
          { className: 'name-cell' },
          h(
            'span',
            null,
            row.opens && canOpen
              ? h(
                  'a',
                  {
                    className: 'row-link',
                    href: hrefOf({ name: 'workflow', workflowId: row.id }),
                    onClick: open(row.id),
                  },
                  row.name,
                )
              : row.name,
            row.entry.hidden ? h('span', { className: 'muted' }, ` (${messages.registry.hiddenTag})`) : null,
          ),
          h('span', { className: 'row-path', title: row.path }, row.path),
        ),
    },
    {
      id: 'project',
      header: c.project,
      accessor: (row) => row.project,
      width: 110,
      responsive: { hideBelow: 480 },
    },
    {
      id: 'tags',
      header: c.tags,
      width: 150,
      accessor: (row) => row.tags,
      responsive: { hideBelow: 640 },
      cell: ({ row }) => {
        const tags = row.entry.tags;
        const rest = tags.slice(MAX_TAG_PILLS);
        return h(
          'span',
          { className: 'pills' },
          ...tags.slice(0, MAX_TAG_PILLS).map((tag) => h('span', { key: tag, className: 'pill' }, tag)),
          rest.length === 0
            ? null
            : h(
                'span',
                { className: 'pill more', title: rest.join(', ') },
                messages.registry.rowActions.extraTags(rest.length),
              ),
        );
      },
    },
    {
      id: 'lastResult',
      header: c.lastResult,
      width: 110,
      accessor: (row) => row.lastStatus ?? '',
      cell: ({ row }) =>
        row.lastLook === undefined
          ? h('span', { className: 'muted' }, messages.registry.neverRun)
          : h(StateChip, { look: row.lastLook }),
    },
    {
      id: 'lastCost',
      header: c.lastCost,
      width: 90,
      align: 'end',
      accessor: (row) => row.lastCost?.usd ?? -1,
      responsive: { hideBelow: 560 },
      cell: ({ row }) =>
        row.lastCost === undefined
          ? h('span', { className: 'muted' }, '–')
          : h('span', { title: costTip(row.lastCost) }, formatRunCost(row.lastCost)),
    },
    {
      id: 'lastRun',
      header: c.lastRun,
      width: 100,
      accessor: (row) => row.lastStartedAt ?? '',
      responsive: { hideBelow: 560 },
      cell: ({ row }) =>
        row.lastStartedAt === undefined
          ? h('span', { className: 'muted' }, '–')
          : formatWhen(row.lastStartedAt, clock),
    },
    {
      id: 'state',
      header: c.state,
      width: 100,
      accessor: (row) => row.state.word,
      cell: ({ row }) =>
        h(
          'span',
          { title: row.stateWhy === '' ? undefined : row.stateWhy },
          h(StateChip, { look: row.state }),
        ),
    },
    {
      id: 'actions',
      header: c.actions,
      width: 210,
      sortable: false,
      searchable: false,
      exportable: false,
      accessor: () => '',
      cell: ({ row }) => h(ActionsCell, { row }),
    },
  ];
}

const GRID_ADDONS = [responsive<WorkflowRow>({ stackBelow: 560 })];
// The checkboxes are the screen's own column (the bulk bar needs several checked rows and a say in what a filter keeps),
// so the grid keeps no selection and its search box is replaced by the filter bar.
const GRID_CORE = coreAddons<WorkflowRow>({ selection: { checkboxes: false } });
const GRID_QUERY = { sort: [{ columnId: 'name', direction: 'asc' as const }] };

const NO_TAGS: readonly string[] = [];
const EMPTY: ReadonlySet<string> = new Set();

/**
 * The Workflows screen (specs/web-app-registry, specs/workflows-screen-redesign): the registry's list in a grid with
 * filters, the actions of each row, and edits of several rows at once. The server decides everything; this draws what it
 * sent and sends what the person chose.
 */
export function WorkflowsScreen(props: WorkflowsScreenProps): ReactElement {
  const { client, clock, navigate, onFatal, showHidden } = props;
  const canRun = props.canRun === true;
  const [list, setList] = useState<RegistryListResponse | undefined | 'unavailable'>(undefined);
  const [targetId, setTargetId] = useState<string | undefined>(undefined);
  const [dialog, setDialog] = useState<Dialog | undefined>(undefined);
  const [notice, setNotice] = useState('');
  const [problem, setProblem] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [running, setRunning] = useState<WorkflowSummary | undefined>(undefined);
  const [state, setState] = useState<StateFilter>(showHidden ? 'hidden' : 'all');
  const [project, setProject] = useState<string | undefined>(undefined);
  const [tags, setTags] = useState<readonly string[]>(NO_TAGS);
  const [text, setText] = useState('');
  const [checked, setChecked] = useState<ReadonlySet<string>>(EMPTY);
  const mounted = useRef(true);
  const working = useRef(false);
  const onNoticeSeen = props.onNoticeSeen ?? noop;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const fail = useCallback(
    (error: unknown) => {
      if (mounted.current && error instanceof ApiFailure) {
        onFatal(error.failure);
      }
    },
    [onFatal],
  );

  const load = useCallback(
    (announce?: string) => {
      client.registry().then((answer) => {
        if (!mounted.current) {
          return;
        }
        setList(answer ?? 'unavailable');
        if (announce !== undefined) {
          setNotice(announce);
        }
      }, fail);
    },
    [client, fail],
  );

  useEffect(() => load(), [load]);

  // Asked for again when the window gains focus, so a file written meanwhile shows; the server scans at most every 30
  // seconds (specs/workflow-registry, AC-14). The old list stays until the new one arrives.
  useEffect(() => {
    const refresh = (): void => load();
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, [load]);

  // Every row, hidden ones too: the state pills decide what is shown.
  const allRows = useMemo(() => (typeof list === 'object' ? rowsOf(list, true) : []), [list]);
  const projects = useMemo(() => projectsOf(allRows), [allRows]);
  const allTags = useMemo(() => tagsOf(allRows), [allRows]);
  const rows = useMemo(
    () => filterRows(allRows, { state, tags, text, ...(project === undefined ? {} : { project }) }),
    [allRows, state, project, tags, text],
  );
  const filtered = state !== 'all' || project !== undefined || tags.length > 0 || text.trim() !== '';
  const gridColumns = useMemo(
    () => columns(clock, navigate, props.canOpen),
    [clock, navigate, props.canOpen],
  );
  const target = typeof list === 'object' ? list.entries.find((entry) => entry.id === targetId) : undefined;

  // A filter change keeps the checked rows that are still visible and drops the rest (AC-14); so does a reload.
  useEffect(() => {
    setChecked((previous) => {
      const kept = keepVisible(previous, rows);
      return kept.size === previous.size ? previous : kept;
    });
  }, [rows]);

  const plan = useMemo(() => bulkPlan(rows, checked), [rows, checked]);

  const closeDialog = useCallback(() => setDialog(undefined), []);
  const closeRun = useCallback(() => setRunning(undefined), []);
  const openRun = useCallback(
    (runId: string) => navigate({ name: 'run', runId, step: undefined }),
    [navigate],
  );

  /** An action that is not a dialog: one at a time, its answer announced, its refusal shown. */
  const act = <T>(
    call: () => Promise<RegistryAnswer<T>>,
    done: (value: T) => string,
    reload = true,
  ): void => {
    if (working.current) {
      return;
    }
    working.current = true;
    setBusy(true);
    setProblem(undefined);
    call().then(
      (answer) => {
        working.current = false;
        if (!mounted.current) {
          return;
        }
        setBusy(false);
        if (answer.kind === 'ok') {
          const sentence = done(answer.value);
          if (reload) {
            load(sentence);
          } else {
            setNotice(sentence);
          }
          return;
        }
        setProblem(answer.kind === 'refused' ? answer.code : 'other');
        if (answer.kind === 'refused' && answer.code === 'not_found') {
          load();
        }
      },
      (error: unknown) => {
        working.current = false;
        if (mounted.current) {
          setBusy(false);
        }
        fail(error);
      },
    );
  };

  const toggleHidden = (entry: RegistryEntryView): void =>
    act(
      () => client.annotateEntry(entry.id, { hidden: !entry.hidden }),
      () =>
        entry.hidden
          ? messages.registry.announce.shown(entry.name)
          : messages.registry.announce.hidden(entry.name),
    );

  /**
   * One annotation per checked row, one after another, so a failure is told per row and the registry's own queue writes
   * its file as it always did (AC-13). A failed row stays checked; the others are unchecked.
   */
  const bulk = (request: (entry: RegistryEntryView) => RegistryAnnotateRequest | undefined): void => {
    if (working.current || typeof list !== 'object') {
      return;
    }
    const entries = plan.ids
      .map((id) => list.entries.find((entry) => entry.id === id))
      .filter((entry): entry is RegistryEntryView => entry !== undefined);
    working.current = true;
    setBusy(true);
    setProblem(undefined);
    setDialog(undefined);
    const run = async (): Promise<void> => {
      const failed = new Map<string, string>();
      let changed = 0;
      for (const entry of entries) {
        const asked = request(entry);
        if (asked === undefined) {
          changed += 1;
          continue;
        }
        const answer = await client.annotateEntry(entry.id, asked);
        if (answer.kind === 'ok') {
          changed += 1;
        } else {
          failed.set(entry.id, answer.kind === 'refused' ? answer.code : 'other');
        }
      }
      if (mounted.current) {
        setChecked(new Set(failed.keys()));
        load(bulkSentence(changed, [...failed.values()]));
      }
    };
    run().then(
      () => {
        working.current = false;
        if (mounted.current) {
          setBusy(false);
        }
      },
      (error: unknown) => {
        working.current = false;
        if (mounted.current) {
          setBusy(false);
        }
        fail(error);
        if (mounted.current) {
          load();
        }
      },
    );
  };

  const doScan = (): void =>
    act(
      () => client.scanRegistry(),
      (scanned) => scanSentence(scanned.reports),
    );

  const choose = (next: StateFilter): void => {
    setState(next);
    if ((next === 'hidden') !== showHidden) {
      navigate({ name: 'workflows', showHidden: next === 'hidden' }, { replace: true });
    }
  };
  const clearFilters = (): void => {
    choose('all');
    setProject(undefined);
    setTags(NO_TAGS);
    setText('');
  };

  const tools: RowTools = {
    checked,
    toggle: (id) =>
      setChecked((previous) => {
        const next = new Set(previous);
        if (!next.delete(id)) {
          next.add(id);
        }
        return next;
      }),
    canRun,
    canOpen: props.canOpen,
    run: (row) =>
      setRunning({
        id: row.id,
        name: row.name,
        path: row.path,
        project: row.project,
        valid: true,
        problems: [],
      }),
    open: (row, view) => navigate({ name: 'workflow', workflowId: row.id, view }),
    edit: (row) => {
      setTargetId(row.id);
      setDialog('edit');
    },
    copy: (row) => {
      setTargetId(row.id);
      setDialog('copy');
    },
    hide: (row) => toggleHidden(row.entry),
    remove: (row) => {
      setTargetId(row.id);
      setDialog('remove');
    },
  };

  let body: ReactElement;
  if (list === undefined) {
    body = h('p', { role: 'status' }, messages.registry.loading);
  } else if (list === 'unavailable') {
    body = h(
      'section',
      { className: 'panel empty', role: 'alert' },
      h('h3', null, messages.registry.unavailable),
      h('p', null, messages.registry.unavailableNext),
    );
  } else {
    const f = messages.registry.filters;
    const b = messages.registry.bulk;
    const pills: readonly (readonly [StateFilter, string])[] = [
      ['all', f.all],
      ['valid', f.valid],
      ['errors', f.errors],
      ['hidden', f.hidden],
    ];
    const scanButton = h(
      'button',
      { key: 'scan', type: 'button', disabled: busy, onClick: doScan },
      busy ? messages.registry.scanning : messages.registry.scanAgain,
    );
    const importButton = h(
      'button',
      { key: 'import', type: 'button', 'aria-haspopup': 'dialog', onClick: () => setDialog('import') },
      messages.registry.import,
    );
    body = h(
      'div',
      null,
      h('p', { className: 'muted' }, messages.registry.folders(list.roots.map((root) => root.name))),
      list.truncated
        ? h(
            'div',
            { className: 'callout warn', role: 'status' },
            h('span', { className: 'callout-icon', 'aria-hidden': true }, '⚠'),
            h(
              'div',
              null,
              h('p', null, h('b', null, messages.registry.scanLimit.title)),
              h(
                'p',
                null,
                messages.registry.scanLimit.found(list.entries.length),
                ' ',
                messages.registry.scanLimit.next,
              ),
              h('div', { className: 'toolbar' }, scanButton, importButton),
            ),
          )
        : h(
            'div',
            { className: 'toolbar', role: 'toolbar', 'aria-label': messages.registry.toolbar },
            scanButton,
            importButton,
          ),
      h(
        'div',
        { className: 'filters', role: 'group', 'aria-label': f.label },
        h('input', {
          type: 'search',
          className: 'filter-search',
          'aria-label': f.search,
          placeholder: f.search,
          value: text,
          onChange: (event: { target: { value: string } }) => setText(event.target.value),
        }),
        h(
          'span',
          { className: 'pill-group', role: 'group', 'aria-label': f.state },
          ...pills.map(([value, label]) =>
            h(
              'button',
              {
                key: value,
                type: 'button',
                className: 'quiet',
                'aria-pressed': state === value,
                onClick: () => choose(value),
              },
              label,
            ),
          ),
        ),
        h(
          'label',
          { className: 'filter-select' },
          f.project,
          h(
            'select',
            {
              value: project ?? '',
              onChange: (event: { target: { value: string } }) =>
                setProject(event.target.value === '' ? undefined : event.target.value),
            },
            h('option', { value: '' }, f.allProjects),
            ...projects.map((name) => h('option', { key: name, value: name }, name)),
          ),
        ),
        h(
          'details',
          { className: 'filter-tags' },
          h('summary', null, tags.length === 0 ? f.tags : f.tagsChosen(tags.length)),
          allTags.length === 0
            ? h('p', { className: 'muted' }, f.noTags)
            : h(
                'fieldset',
                null,
                h('legend', { className: 'visually-hidden' }, f.tags),
                ...allTags.map((tag) =>
                  h(
                    'label',
                    { key: tag, className: 'filter-tag' },
                    h('input', {
                      type: 'checkbox',
                      checked: tags.includes(tag),
                      onChange: () =>
                        setTags((previous) =>
                          previous.includes(tag) ? previous.filter((t) => t !== tag) : [...previous, tag],
                        ),
                    }),
                    tag,
                  ),
                ),
              ),
        ),
        filtered ? h('button', { type: 'button', className: 'quiet', onClick: clearFilters }, f.clear) : null,
      ),
      plan.ids.length === 0
        ? null
        : h(
            'div',
            { className: 'toolbar bulk-bar', role: 'toolbar', 'aria-label': b.label },
            h('span', null, b.checked(plan.ids.length)),
            plan.tooMany
              ? h('span', { role: 'status', className: 'field-problem' }, b.tooMany(MAX_BULK))
              : [
                  h(
                    'button',
                    {
                      key: 'project',
                      type: 'button',
                      disabled: busy,
                      'aria-haspopup': 'dialog',
                      onClick: () => setDialog('bulk-project'),
                    },
                    b.assignProject,
                  ),
                  h(
                    'button',
                    {
                      key: 'tags',
                      type: 'button',
                      disabled: busy,
                      'aria-haspopup': 'dialog',
                      onClick: () => setDialog('bulk-tags'),
                    },
                    b.addTags,
                  ),
                  h(
                    'button',
                    {
                      key: 'hide',
                      type: 'button',
                      disabled: busy,
                      onClick: () => bulk((entry) => (entry.hidden ? undefined : { hidden: true })),
                    },
                    b.hideSelected,
                  ),
                ],
            h('button', { type: 'button', className: 'quiet', onClick: () => setChecked(EMPTY) }, b.clear),
          ),
      h('p', { role: 'status', className: 'muted' }, notice),
      problem === undefined
        ? null
        : h(
            'div',
            { role: 'alert', className: 'field-problem' },
            h('p', null, refusalWords(problem).message),
            h('p', null, h('b', null, refusalWords(problem).next)),
          ),
      allRows.length === 0
        ? h(
            'section',
            { className: 'panel empty' },
            h('h3', null, messages.registry.empty),
            h('p', null, messages.registry.emptyBody),
          )
        : rows.length === 0
          ? h(
              'section',
              { className: 'panel empty' },
              h('h3', null, f.noMatch),
              h('p', null, f.noMatchBody(allRows.length)),
              h('button', { type: 'button', onClick: clearFilters }, f.clear),
            )
          : h(
              'section',
              { className: 'panel' },
              h(
                Tools.Provider,
                { value: tools },
                h(Gridwright<WorkflowRow>, {
                  className: 'ix-grid workflows-grid',
                  'aria-label': messages.registry.gridLabel,
                  columns: gridColumns,
                  data: rows,
                  getRowId: (row: WorkflowRow) => row.id,
                  initialQuery: GRID_QUERY,
                  coreAddons: GRID_CORE,
                  addons: GRID_ADDONS,
                }),
              ),
            ),
    );
  }

  const common = { client, onClose: closeDialog, onFatal, onGone: () => load() };
  const applyTags = (typed: string): void =>
    bulk((entry) => {
      const next = withAddedTags(entry, typed);
      return next === undefined ? undefined : { tags: next };
    });
  const applyProject = (typed: string): void => {
    const name = typed.trim();
    bulk((entry) => (entry.project === name ? undefined : { project: name === '' ? null : name }));
  };
  return h(
    'div',
    null,
    h(
      'div',
      { className: 'title-row' },
      h('h2', { id: 'page-title' }, messages.registry.title),
      props.onNew === undefined
        ? null
        : h(
            'button',
            { type: 'button', className: 'primary', onClick: props.onNew },
            messages.runs.newWorkflow,
          ),
    ),
    h('p', { className: 'muted' }, messages.registry.lead),
    body,
    running === undefined
      ? null
      : h(RunPanel, {
          client,
          onClose: closeRun,
          onOpenRun: openRun,
          onFatal,
          noticeSeen: props.noticeSeen === true,
          onNoticeSeen,
          clock,
          startWith: running,
          ...(props.pollMs === undefined ? {} : { pollMs: props.pollMs }),
        }),
    typeof list === 'object' && dialog === 'edit' && target !== undefined
      ? h(EditDialog, {
          ...common,
          entry: target,
          onSaved: (entry) => {
            setDialog(undefined);
            load(messages.registry.announce.saved(entry.name));
          },
        })
      : null,
    typeof list === 'object' && dialog === 'copy' && target !== undefined
      ? h(CopyDialog, {
          ...common,
          entry: target,
          list,
          onCopied: (copy) => {
            setTargetId(copy.entry.id);
            load(messages.registry.announce.copied(copy.entry.path));
          },
          ...(props.canOpen
            ? {
                onOpen: (entry: RegistryEntryView) => {
                  setDialog(undefined);
                  navigate({ name: 'workflow', workflowId: entry.id });
                },
              }
            : {}),
        })
      : null,
    typeof list === 'object' && dialog === 'remove' && target !== undefined
      ? h(RemoveDialog, {
          ...common,
          entry: target,
          onRemoved: () => {
            setDialog(undefined);
            setTargetId(undefined);
            load(messages.registry.announce.removed(target.name));
          },
          onHidden: (entry) => {
            setDialog(undefined);
            load(messages.registry.announce.hidden(entry.name));
          },
        })
      : null,
    dialog === 'bulk-project' || dialog === 'bulk-tags'
      ? h(BulkDialog, {
          kind: dialog === 'bulk-project' ? 'project' : 'tags',
          count: plan.ids.length,
          onApply: dialog === 'bulk-project' ? applyProject : applyTags,
          onClose: closeDialog,
        })
      : null,
    dialog === 'import'
      ? h(ImportDialog, {
          ...common,
          onAdded: (added) => {
            setDialog(undefined);
            load(
              added.alreadyCovered
                ? messages.registry.announce.alreadyCovered(added.root.folder)
                : messages.registry.announce.added(added.root.folder, added.report.found),
            );
          },
        })
      : null,
  );
}

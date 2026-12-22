import type { RunSummary, WorkflowSummary } from '@indaba/core';
import { Gridwright, type GridwrightColumn, responsive } from 'apsw-gridwright/react';
import {
  type ChangeEvent,
  createContext,
  createElement as h,
  type MouseEvent,
  type ReactElement,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { ApiFailure, type Client, type Failure, type StreamState } from '../client.js';
import { costTip } from '../cost.js';
import { type Clock, formatDuration, formatMoney, formatRunCost, formatWhen, shortId } from '../format.js';
import { messages } from '../messages.js';
import {
  capWindow,
  durationMs,
  filterRuns,
  ofWorkflow,
  type RunFilter,
  type StateFilter,
  summaryOf,
  workflowNames,
} from '../runs-model.js';
import { runLook } from '../status.js';
import { Modal } from './Modal.js';
import { StateChip } from './parts.js';
import { RunPanel } from './RunPanel.js';
import { hrefOf, isPlainClick, type Navigate } from './router.js';

export interface RunsScreenProps {
  readonly client: Client;
  readonly clock: Clock;
  readonly navigate: Navigate;
  readonly onFatal: (failure: Failure) => void;
  readonly onLive: (state: StreamState) => void;
  /** Whether this server starts runs; without it there is no Run button (specs/web-app-actions). */
  readonly canRun?: boolean;
  /** Whether the person was told this session that closing indaba ui stops its runs. */
  readonly noticeSeen?: boolean;
  readonly onNoticeSeen?: () => void;
  /** How often a start is asked about; tests make it short. */
  readonly pollMs?: number;
  /** Opens a workflow's source view; without it the panel offers no Edit. */
  readonly onEdit?: (workflowId: string) => void;
  /** Starts a new workflow; absent where the server writes no workflow. */
  readonly onNew?: () => void;
}

/** The time the running rows count from: the screen's one clock, so no row owns a timer (plan.md, seams). */
const NowContext = createContext<number>(0);

/** How a row's Run again stands: a workflow to start, or the reason it cannot be started from here. */
type RerunChoice = { readonly workflow: WorkflowSummary } | { readonly reason: string };

interface RowActions {
  /** Whether a running run can be stopped here: unknown until the server has been asked. */
  readonly stoppable: ReadonlyMap<string, boolean>;
  readonly rerunOf: (run: RunSummary) => RerunChoice | undefined;
  readonly onStop: (run: RunSummary) => void;
  readonly onRerun: (workflow: WorkflowSummary) => void;
}

const FINISHED = new Set<string>(['completed', 'failed', 'escalated', 'cancelled']);
const nameOf = (run: RunSummary): string => run.workflow ?? messages.runs.unnamed;

function Elapsed(props: { readonly run: RunSummary }): ReactElement {
  const now = useContext(NowContext);
  const ms = durationMs(props.run, new Date(now));
  return h('span', null, ms === undefined ? messages.runs.noDuration : formatDuration(ms));
}

/** The whole run id on a button: copied with the browser's clipboard call, and told so (AC-09). */
function CopyId(props: { readonly runId: string }): ReactElement {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  useEffect(() => {
    if (state === 'idle') {
      return undefined;
    }
    const timer = setTimeout(() => setState('idle'), 1500);
    return () => clearTimeout(timer);
  }, [state]);
  const copy = (event: MouseEvent<HTMLButtonElement>): void => {
    event.stopPropagation();
    const clipboard = typeof navigator === 'undefined' ? undefined : navigator.clipboard;
    if (clipboard === undefined) {
      setState('failed');
      return;
    }
    clipboard.writeText(props.runId).then(
      () => setState('copied'),
      () => setState('failed'),
    );
  };
  return h(
    'button',
    {
      type: 'button',
      className: 'row-action copy-id',
      'aria-label': messages.runs.copyLabel(props.runId),
      onClick: copy,
    },
    state === 'copied'
      ? messages.runs.copied
      : state === 'failed'
        ? messages.runs.copyFailed
        : messages.runs.copy,
  );
}

function RowButtons(props: { readonly run: RunSummary; readonly actions: RowActions }): ReactElement | null {
  const { run, actions } = props;
  const name = nameOf(run);
  const stopped = (event: MouseEvent<HTMLElement>): void => event.stopPropagation();
  if (run.status === 'running') {
    const can = actions.stoppable.get(run.runId);
    if (can === undefined) {
      return null;
    }
    return h(
      'span',
      { className: 'row-actions', onClick: stopped },
      h(
        'button',
        {
          type: 'button',
          className: 'row-action danger',
          'aria-label': messages.actions.stopLabel(name),
          disabled: !can,
          title: can ? undefined : messages.runs.stopNotHere,
          onClick: (event: MouseEvent<HTMLButtonElement>) => {
            event.stopPropagation();
            actions.onStop(run);
          },
        },
        messages.actions.stop,
      ),
    );
  }
  if (!FINISHED.has(run.status)) {
    return null;
  }
  const choice = actions.rerunOf(run);
  if (choice === undefined) {
    return null;
  }
  const workflow = 'workflow' in choice ? choice.workflow : undefined;
  return h(
    'span',
    { className: 'row-actions', onClick: stopped },
    h(
      'button',
      {
        type: 'button',
        className: 'row-action',
        'aria-label': messages.runs.rerunLabel(name),
        disabled: workflow === undefined,
        title: workflow === undefined && 'reason' in choice ? choice.reason : messages.runs.rerunNote,
        onClick: (event: MouseEvent<HTMLButtonElement>) => {
          event.stopPropagation();
          if (workflow !== undefined) {
            actions.onRerun(workflow);
          }
        },
      },
      messages.runs.rerun,
    ),
  );
}

function runColumns(clock: Clock, navigate: Navigate, actions: RowActions): GridwrightColumn<RunSummary>[] {
  const open = (runId: string) => (event: MouseEvent<HTMLAnchorElement>) => {
    if (isPlainClick(event)) {
      event.preventDefault();
      navigate({ name: 'run', runId, step: undefined });
    }
  };
  return [
    {
      id: 'workflow',
      header: messages.runs.workflow,
      accessor: (run) => run.workflow ?? messages.runs.unnamed,
      cell: ({ row }) =>
        h(
          'span',
          { className: 'run-name' },
          h(
            'a',
            {
              className: 'row-link',
              href: hrefOf({ name: 'run', runId: row.runId, step: undefined }),
              onClick: open(row.runId),
            },
            nameOf(row),
          ),
          row.goal === undefined
            ? null
            : h('span', { className: 'run-goal muted small', title: row.goal }, row.goal),
        ),
    },
    {
      id: 'status',
      header: messages.runs.state,
      cell: ({ row }) =>
        h(
          'span',
          { className: 'run-state' },
          h(StateChip, { look: runLook(row.status) }),
          row.stoppedAt === undefined ||
            !(row.status === 'running' || row.status === 'failed' || row.status === 'escalated')
            ? null
            : h(
                'code',
                { className: 'run-step', title: messages.runs.atStep(row.stoppedAt) },
                `@ ${row.stoppedAt}`,
              ),
        ),
    },
    {
      id: 'startedAt',
      header: messages.runs.started,
      formatValue: (value) => formatWhen(typeof value === 'string' ? value : undefined, clock),
    },
    {
      id: 'duration',
      header: messages.runs.duration,
      align: 'end',
      accessor: (run) => durationMs(run, new Date(clock.now())),
      cell: ({ row }) => h(Elapsed, { run: row }),
    },
    {
      id: 'cost',
      header: messages.runs.cost,
      align: 'end',
      // Sorted by what is known to have been spent; the cell says when that is partial or unknown.
      accessor: (run) => run.cost.usd,
      cell: ({ row }) => h('span', { className: 'mono', title: costTip(row.cost) }, formatRunCost(row.cost)),
    },
    {
      id: 'runId',
      header: messages.runs.run,
      sortable: false,
      responsive: { hideBelow: 640 },
      cell: ({ row }) =>
        h(
          'span',
          { className: 'run-id' },
          h('code', { title: row.runId }, shortId(row.runId)),
          h(CopyId, { runId: row.runId }),
        ),
    },
    {
      id: 'actions',
      header: messages.runs.actions,
      sortable: false,
      exportable: false,
      cell: ({ row }) => h(RowButtons, { run: row, actions }),
    },
  ];
}

const RUNS_ADDONS = [responsive<RunSummary>({ stackBelow: 560 })];
const RUNS_QUERY = { sort: [{ columnId: 'startedAt', direction: 'desc' as const }] };

const PILLS: readonly { readonly state: StateFilter; readonly label: string }[] = [
  { state: 'all', label: messages.runs.pillAll },
  { state: 'running', label: messages.runs.pillRunning },
  { state: 'escalated', label: messages.runs.pillEscalated },
  { state: 'failed', label: messages.runs.pillFailed },
  { state: 'completed', label: messages.runs.pillCompleted },
];
const NO_FILTER: RunFilter = { state: 'all', workflow: undefined, search: '' };

function Figure(props: {
  readonly label: string;
  readonly value: string;
  readonly title?: string;
  readonly tone?: string;
}): ReactElement {
  return h(
    'div',
    {
      className: `figure${props.tone === undefined ? '' : ` ${props.tone}`}`,
      role: 'group',
      'aria-label': props.label,
    },
    h('span', { className: 'figure-label' }, props.label),
    h('strong', { className: 'figure-value', title: props.title }, props.value),
  );
}

/** The four figures above the table (AC-01 to AC-03); they are `summaryOf` and nothing the page makes up. */
function Strip(props: { readonly runs: readonly RunSummary[]; readonly now: number }): ReactElement {
  const now = new Date(props.now);
  const { runs, cut } = capWindow(props.runs, now);
  const summary = summaryOf(runs, now);
  const lowerBound = summary.costIsLowerBound || cut;
  const money = summary.costUsd === undefined ? undefined : formatMoney(summary.costUsd);
  const cost =
    money === undefined ? messages.cost.unknown : lowerBound ? messages.runs.costAtLeast(money) : money;
  return h(
    'section',
    { className: 'strip', 'aria-label': messages.runs.stripLabel },
    h(Figure, { label: messages.runs.active, value: String(summary.active) }),
    h(Figure, {
      label: messages.runs.needsAttention,
      value: String(summary.needsAttention),
      ...(summary.needsAttention > 0 ? { tone: 'attention' } : {}),
    }),
    h(Figure, {
      label: messages.runs.successRate,
      value:
        summary.successRate === undefined
          ? messages.runs.noFinished
          : messages.runs.successRateValue(summary.successRate),
    }),
    h(Figure, {
      label: messages.runs.totalCost,
      value: cost,
      ...(cut ? { title: messages.runs.costCutTitle } : {}),
    }),
  );
}

/** The runs on this machine, newest first, live: the server-wide stream says when one starts or ends. */
export function RunsScreen(props: RunsScreenProps): ReactElement {
  const { client, clock, navigate, onFatal, onLive } = props;
  const [runs, setRuns] = useState<readonly RunSummary[] | undefined>(undefined);
  const [panelOpen, setPanelOpen] = useState(false);
  const [rerun, setRerun] = useState<WorkflowSummary | undefined>(undefined);
  const [stopAsk, setStopAsk] = useState<RunSummary | undefined>(undefined);
  const [stopNote, setStopNote] = useState<
    { readonly text: string; readonly fail: boolean; readonly runId: string } | undefined
  >(undefined);
  const [workflows, setWorkflows] = useState<readonly WorkflowSummary[] | undefined>(undefined);
  const [stoppable, setStoppable] = useState<ReadonlyMap<string, boolean>>(new Map());
  const [filter, setFilter] = useState<RunFilter>(NO_FILTER);
  const [now, setNow] = useState(() => clock.now());
  const opener = useRef<HTMLButtonElement | null>(null);
  const closePanel = useCallback(() => {
    setPanelOpen(false);
    setRerun(undefined);
    // Focus goes back where it was before the dialog opened.
    opener.current?.focus();
  }, []);
  const openRun = useCallback(
    (runId: string) => {
      setPanelOpen(false);
      setRerun(undefined);
      navigate({ name: 'run', runId, step: undefined });
    },
    [navigate],
  );
  const onNoticeSeen = props.onNoticeSeen ?? (() => undefined);
  const canRun = props.canRun === true;
  useEffect(() => {
    let current = true;
    const load = (): void => {
      client.runs().then(
        (list) => {
          if (current) {
            setRuns(list);
          }
        },
        (error: unknown) => {
          if (current && error instanceof ApiFailure) {
            onFatal(error.failure);
          }
        },
      );
    };
    load();
    // A run that starts or ends anywhere reads the list again; a second open page learns of it the same way (AC-05).
    const controller = new AbortController();
    void client.followServer({ onEvent: load, onState: onLive, onFailure: onFatal }, controller.signal);
    return () => {
      current = false;
      controller.abort();
    };
  }, [client, onFatal, onLive]);

  // The workflows a finished run can be started again from, read once where the server starts runs (AC-11).
  useEffect(() => {
    if (!canRun) {
      return undefined;
    }
    let current = true;
    client.workflows().then(
      (list) => {
        if (current) {
          setWorkflows(list?.workflows);
        }
      },
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [client, canRun]);

  // Whether each running run is one this server started, asked once per run that is running (AC-11).
  const running = useMemo(
    () => (runs ?? []).filter((run) => run.status === 'running').map((run) => run.runId),
    [runs],
  );
  const runningKey = running.join(',');
  useEffect(() => {
    if (!canRun) {
      return undefined;
    }
    let current = true;
    for (const runId of runningKey === '' ? [] : runningKey.split(',')) {
      client.run(runId).then(
        (view) => {
          if (current) {
            setStoppable((before) => new Map(before).set(runId, view.canStop));
          }
        },
        () => undefined,
      );
    }
    return () => {
      current = false;
    };
  }, [client, canRun, runningKey]);

  // One clock for every running row, stopped while the tab is hidden (AC-07).
  const anyRunning = running.length > 0;
  useEffect(() => {
    if (!anyRunning || typeof document === 'undefined') {
      return undefined;
    }
    let timer: ReturnType<typeof setInterval> | undefined;
    const stop = (): void => {
      if (timer !== undefined) {
        clearInterval(timer);
        timer = undefined;
      }
    };
    const start = (): void => {
      stop();
      setNow(clock.now());
      timer = setInterval(() => setNow(clock.now()), 1000);
    };
    const onVisibility = (): void => {
      if (document.visibilityState === 'hidden') {
        stop();
      } else {
        start();
      }
    };
    if (document.visibilityState !== 'hidden') {
      start();
    }
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      stop();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [anyRunning, clock]);

  const rerunOf = useCallback(
    (run: RunSummary): RerunChoice | undefined => {
      if (!canRun || workflows === undefined || run.workflow === undefined) {
        return undefined;
      }
      const same = workflows.filter((workflow) => workflow.name === run.workflow);
      const only = same[0];
      if (same.length === 0) {
        return { reason: messages.runs.rerunNoWorkflow };
      }
      if (same.length > 1 || only === undefined) {
        return { reason: messages.runs.rerunAmbiguous };
      }
      return only.valid ? { workflow: only } : { reason: messages.runs.rerunInvalid };
    },
    [canRun, workflows],
  );

  const confirmStop = (): void => {
    const run = stopAsk;
    setStopAsk(undefined);
    if (run === undefined) {
      return;
    }
    setStopNote({ text: messages.actions.stopping, fail: false, runId: run.runId });
    client.stopRun(run.runId).then(
      (answer) => {
        setStopNote(
          answer.kind === 'refused'
            ? {
                text:
                  answer.code === 'not_started_here'
                    ? messages.actions.notStartedHere
                    : messages.actions.stopFailed,
                fail: true,
                runId: run.runId,
              }
            : { text: messages.actions.stopping, fail: false, runId: run.runId },
        );
      },
      (error: unknown) => {
        setStopNote(undefined);
        if (error instanceof ApiFailure) {
          onFatal(error.failure);
        }
      },
    );
  };

  // "Stopping..." goes when the run is no longer running, as the run's own screen does.
  useEffect(() => {
    if (stopNote !== undefined && !stopNote.fail && !running.includes(stopNote.runId)) {
      setStopNote(undefined);
    }
  }, [stopNote, running]);

  const actions = useMemo<RowActions>(
    () => ({
      stoppable,
      rerunOf,
      onStop: (run) => {
        setStopNote(undefined);
        setStopAsk(run);
      },
      onRerun: (workflow) => setRerun(workflow),
    }),
    [stoppable, rerunOf],
  );
  const columns = useMemo(() => runColumns(clock, navigate, actions), [clock, navigate, actions]);

  const all = runs ?? [];
  const names = useMemo(() => workflowNames(all), [all]);
  const visible = useMemo(() => filterRuns(all, filter), [all, filter]);
  const filtered = filter.state !== 'all' || filter.workflow !== undefined || filter.search.trim() !== '';
  // The strip follows the workflow, never the state pills, so it does not empty itself (AC-02).
  const stripRuns = useMemo(() => ofWorkflow(all, filter.workflow), [all, filter.workflow]);

  return h(
    NowContext.Provider,
    { value: now },
    h(
      'div',
      null,
      h(
        'div',
        { className: 'title-row' },
        h('h2', { id: 'page-title' }, messages.runs.title),
        props.onNew === undefined
          ? null
          : h('button', { type: 'button', onClick: props.onNew }, messages.runs.newWorkflow),
        canRun
          ? h(
              'button',
              {
                ref: opener,
                type: 'button',
                className: 'primary',
                'aria-haspopup': 'dialog',
                onClick: () => setPanelOpen(true),
              },
              messages.runs.runWorkflow,
            )
          : null,
      ),
      h('p', { className: 'muted' }, messages.runs.lead),
      stopNote === undefined
        ? null
        : h(
            'p',
            {
              className: stopNote.fail ? 'stop-state fail' : 'stop-state',
              role: stopNote.fail ? 'alert' : 'status',
            },
            stopNote.text,
          ),
      panelOpen || rerun !== undefined
        ? h(RunPanel, {
            client,
            onClose: closePanel,
            onOpenRun: openRun,
            onFatal,
            noticeSeen: props.noticeSeen === true,
            onNoticeSeen,
            clock,
            ...(rerun === undefined ? {} : { startWith: rerun }),
            ...(props.onEdit === undefined ? {} : { onEdit: props.onEdit }),
            ...(props.pollMs === undefined ? {} : { pollMs: props.pollMs }),
          })
        : null,
      stopAsk === undefined
        ? null
        : h(
            Modal,
            { title: messages.actions.stopTitle(nameOf(stopAsk)), onClose: () => setStopAsk(undefined) },
            h('p', null, messages.actions.stopBody),
            h(
              'div',
              { className: 'dialog-actions' },
              h(
                'button',
                { type: 'button', className: 'danger', onClick: confirmStop },
                messages.actions.stopConfirm,
              ),
              h(
                'button',
                { type: 'button', onClick: () => setStopAsk(undefined) },
                messages.actions.keepRunning,
              ),
            ),
          ),
      runs === undefined
        ? null
        : runs.length === 0
          ? h(
              'section',
              { className: 'panel empty' },
              h('h3', null, messages.runs.emptyTitle),
              h('p', null, canRun ? messages.runs.emptyBodyCanRun : messages.runs.emptyBody),
              h('pre', null, h('code', null, messages.runs.emptyCommand)),
            )
          : h(
              'div',
              null,
              h(Strip, { runs: stripRuns, now }),
              h(
                'div',
                { className: 'filter-bar', role: 'group', 'aria-label': messages.runs.filterLabel },
                h(
                  'div',
                  { className: 'pills', role: 'group', 'aria-label': messages.runs.statePills },
                  ...PILLS.map((pill) =>
                    h(
                      'button',
                      {
                        key: pill.state,
                        type: 'button',
                        className: 'pill',
                        'aria-pressed': filter.state === pill.state,
                        onClick: () => setFilter({ ...filter, state: pill.state }),
                      },
                      pill.label,
                    ),
                  ),
                ),
                h(
                  'label',
                  { className: 'filter-field' },
                  h('span', { className: 'visually-hidden' }, messages.runs.workflowFilter),
                  h(
                    'select',
                    {
                      value: filter.workflow ?? '',
                      onChange: (event: ChangeEvent<HTMLSelectElement>) =>
                        setFilter({
                          ...filter,
                          workflow: event.target.value === '' ? undefined : event.target.value,
                        }),
                    },
                    h('option', { value: '' }, messages.runs.allWorkflows),
                    ...names.map((name) => h('option', { key: name, value: name }, name)),
                  ),
                ),
                h('input', {
                  type: 'search',
                  className: 'filter-search',
                  'aria-label': messages.runs.search,
                  placeholder: messages.runs.searchPlaceholder,
                  value: filter.search,
                  onChange: (event: ChangeEvent<HTMLInputElement>) =>
                    setFilter({ ...filter, search: event.target.value }),
                }),
              ),
              visible.length === 0
                ? h(
                    'section',
                    { className: 'panel empty' },
                    h('p', null, messages.runs.noMatch),
                    h(
                      'button',
                      { type: 'button', onClick: () => setFilter(NO_FILTER) },
                      messages.runs.clearFilters,
                    ),
                  )
                : h(
                    'section',
                    { className: 'panel' },
                    h(Gridwright<RunSummary>, {
                      className: 'ix-grid',
                      'aria-label': messages.runs.gridLabel,
                      columns,
                      data: visible,
                      getRowId: (run: RunSummary) => run.runId,
                      initialQuery: RUNS_QUERY,
                      onRowClick: (row) => navigate({ name: 'run', runId: row.data.runId, step: undefined }),
                      addons: RUNS_ADDONS,
                    }),
                  ),
              h(
                'p',
                { className: 'muted small', 'aria-live': 'polite' },
                messages.runs.count(visible.length, filtered ? all.length : visible.length),
              ),
            ),
    ),
  );
}

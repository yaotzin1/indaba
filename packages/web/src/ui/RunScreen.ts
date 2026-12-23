import type { RunSnapshot, WorkflowSummary } from '@indaba/core';
import {
  createElement as h,
  type KeyboardEvent,
  type MouseEvent,
  type ReactElement,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { ApiFailure, type Client, type Failure, type StreamState } from '../client.js';
import { costTip } from '../cost.js';
import { between, type Clock, formatDuration, formatRunCost, formatWhen, shortId } from '../format.js';
import { buildGraph, type GraphNode, retriedBy } from '../graph-model.js';
import { messages } from '../messages.js';
import { isActive, runLook } from '../status.js';
import { CostTable } from './CostTable.js';
import { NARROW, useMediaQuery } from './media.js';
import { COPY_NOTICE_MS } from './OutputViewer.js';
import { StateChip } from './parts.js';
import { RunGraph } from './RunGraph.js';
import { RunPanel } from './RunPanel.js';
import { hrefOf, isPlainClick, type Navigate } from './router.js';
import { StepPanel } from './StepPanel.js';
import { StepsGrid } from './StepsGrid.js';
import { readGraphCollapsed, type Store, saveGraphCollapsed } from './theme.js';

export interface RunScreenProps {
  readonly client: Client;
  readonly clock: Clock;
  /** The time used for running durations, ticking while a run is live. */
  readonly now: number;
  readonly runId: string;
  readonly step: string | undefined;
  readonly navigate: Navigate;
  readonly onFatal: (failure: Failure) => void;
  readonly onLive: (state: StreamState) => void;
  /** Where the choice to collapse the graph is kept, in this browser only. */
  readonly store?: Store | undefined;
  /** Whether this server starts runs and opens workflow files: without them Run again and Edit are disabled with the reason. */
  readonly canRun?: boolean;
  readonly canEdit?: boolean;
  readonly noticeSeen?: boolean;
  readonly onNoticeSeen?: () => void;
}

/** The step to open when none is named: the one running, else the last that failed or escalated, else the first. */
export function defaultStep(nodes: readonly GraphNode[]): string | undefined {
  const active = nodes.find((node) => node.step !== undefined && isActive(node.step.status));
  if (active !== undefined) {
    return active.id;
  }
  const troubled = [...nodes]
    .reverse()
    .find((n) => n.step?.status === 'FAILED' || n.step?.status === 'ESCALATED');
  return troubled?.id ?? nodes[0]?.id;
}

/** The card of the cost (AC-17): the total in the page's own words, why it is partial or unknown, and the steps' shares. */
function CostPanel(props: { readonly run: RunSnapshot; readonly nodes: readonly GraphNode[] }): ReactElement {
  const { run, nodes } = props;
  const { cost } = run;
  const [why, setWhy] = useState(false);
  const uncertain = cost.calls > 0 && cost.unknown > 0;
  return h(
    'section',
    { className: 'panel cost-card', 'aria-labelledby': 'cost-title' },
    h('h3', { id: 'cost-title' }, messages.run.costTitle),
    h(
      'dl',
      { className: 'facts' },
      h('dt', null, run.status === 'running' ? messages.run.costSoFar : messages.run.costTotal),
      h(
        'dd',
        null,
        h('b', { title: costTip(cost) }, formatRunCost(cost)),
        uncertain
          ? h(
              'button',
              {
                type: 'button',
                className: 'info',
                'aria-label': messages.run.costWhy,
                'aria-expanded': why,
                'aria-controls': 'cost-why',
                onClick: () => setWhy((now) => !now),
              },
              h('span', { 'aria-hidden': true }, 'i'),
            )
          : null,
      ),
      h('dt', null, messages.run.modelCalls),
      h(
        'dd',
        null,
        String(cost.calls),
        cost.unknown > 0
          ? h('span', { className: 'muted' }, ` (${messages.run.callsWithNoPrice(cost.unknown)})`)
          : null,
      ),
    ),
    uncertain && why
      ? h(
          'p',
          { id: 'cost-why', className: 'note', role: 'note' },
          cost.unknown >= cost.calls
            ? messages.run.costWhyUnknown(cost.calls)
            : messages.run.costWhyPartial(cost.calls, cost.unknown),
        )
      : null,
    h(CostTable, { nodes }),
    h('p', { className: 'muted' }, messages.run.costShareNote),
  );
}

/** The run id, cut to eight characters, with a button that copies the whole id (AC-01). */
function CopyId(props: { readonly runId: string }): ReactElement {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const done = (next: 'copied' | 'failed'): void => {
    clearTimeout(timer.current);
    setState(next);
    timer.current = setTimeout(() => setState('idle'), COPY_NOTICE_MS);
  };
  const copy = (): void => {
    const clipboard = typeof navigator === 'undefined' ? undefined : navigator.clipboard;
    if (clipboard === undefined) {
      done('failed');
      return;
    }
    clipboard.writeText(props.runId).then(
      () => done('copied'),
      () => done('failed'),
    );
  };
  return h(
    'button',
    { type: 'button', className: 'quiet copy-id', 'aria-label': messages.run.copyIdLabel, onClick: copy },
    state === 'copied'
      ? messages.run.copied
      : state === 'failed'
        ? messages.run.copyFailed
        : messages.run.copyId,
  );
}

/** The workflow a run came from, found in the registry of this server by its name; the run's own entry wins a tie. */
export function workflowOf(
  list: readonly WorkflowSummary[] | undefined,
  name: string | undefined,
  runId: string,
): WorkflowSummary | undefined {
  if (list === undefined || name === undefined) {
    return undefined;
  }
  const same = list.filter((workflow) => workflow.name === name);
  return same.find((workflow) => workflow.lastRun?.runId === runId) ?? same[0];
}

type StopState =
  | { readonly name: 'idle' }
  | { readonly name: 'asking' }
  | { readonly name: 'sending' }
  | { readonly name: 'stopping' }
  | { readonly name: 'refused'; readonly code: string };

/**
 * Stop, for a run this server started and that is alive (AC-09, AC-13): it names the run and asks before it acts, then
 * says it is stopping until the run's own state moves on.
 */
function StopControl(props: {
  readonly client: Client;
  readonly runId: string;
  readonly name: string;
  readonly onFatal: (failure: Failure) => void;
  readonly state: StopState;
  readonly setState: (state: StopState) => void;
}): ReactElement | null {
  const { client, runId, name, onFatal, state, setState } = props;
  const askHeading = useRef<HTMLHeadingElement | null>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
  // Set when the question closes without stopping: the Stop button is back only after the next render.
  const returnFocus = useRef(false);

  useEffect(() => {
    if (state.name === 'asking') {
      askHeading.current?.focus();
    } else if (state.name === 'idle' && returnFocus.current) {
      returnFocus.current = false;
      opener.current?.focus();
    }
  }, [state.name]);

  const keep = (): void => {
    returnFocus.current = true;
    setState({ name: 'idle' });
  };
  const confirm = (): void => {
    setState({ name: 'sending' });
    client.stopRun(runId).then(
      (answer) => {
        setState(answer.kind === 'refused' ? { name: 'refused', code: answer.code } : { name: 'stopping' });
      },
      (error: unknown) => {
        setState({ name: 'idle' });
        if (error instanceof ApiFailure) {
          onFatal(error.failure);
        }
      },
    );
  };
  const onKeyDown = (event: KeyboardEvent<HTMLElement>): void => {
    if (event.key === 'Escape') {
      event.preventDefault();
      keep();
    }
  };

  if (state.name === 'stopping' || state.name === 'sending') {
    return h('p', { className: 'stop-state', role: 'status' }, messages.actions.stopping);
  }
  if (state.name === 'refused') {
    return h(
      'p',
      { className: 'stop-state fail', role: 'alert' },
      state.code === 'not_started_here' ? messages.actions.notStartedHere : messages.actions.stopFailed,
    );
  }
  if (state.name === 'asking') {
    return h(
      'section',
      {
        className: 'panel stop-ask',
        role: 'alertdialog',
        'aria-labelledby': 'stop-title',
        'aria-describedby': 'stop-body',
        onKeyDown,
      },
      h('h3', { id: 'stop-title', ref: askHeading, tabIndex: -1 }, messages.actions.stopTitle(name)),
      h('p', { id: 'stop-body' }, messages.actions.stopBody),
      h(
        'div',
        { className: 'dialog-actions' },
        h('button', { type: 'button', className: 'danger', onClick: confirm }, messages.actions.stopConfirm),
        h('button', { type: 'button', onClick: keep }, messages.actions.keepRunning),
      ),
    );
  }
  return h(
    'button',
    {
      ref: opener,
      type: 'button',
      className: 'danger',
      'aria-label': messages.actions.stopLabel(name),
      onClick: () => setState({ name: 'asking' }),
    },
    messages.actions.stop,
  );
}

/** One run, live: its graph, the selected step, the step list and the cost, and Stop for a run this server started. */
export function RunScreen(props: RunScreenProps): ReactElement {
  const { client, clock, now, runId, step, navigate, onFatal, onLive, store } = props;
  const [run, setRun] = useState<RunSnapshot | undefined>(undefined);
  const [canStop, setCanStop] = useState(false);
  const [stop, setStop] = useState<StopState>({ name: 'idle' });
  const [missing, setMissing] = useState(false);
  const [stream, setStream] = useState<StreamState>('connecting');
  // The registry's entries, to find the workflow of this run for Edit and Run again; undefined until asked or when unavailable.
  const [workflows, setWorkflows] = useState<readonly WorkflowSummary[] | undefined>(undefined);
  const [collapsed, setCollapsed] = useState(() => readGraphCollapsed(store));
  const [again, setAgain] = useState(false);

  useEffect(() => {
    let current = true;
    setRun(undefined);
    setCanStop(false);
    setStop({ name: 'idle' });
    setMissing(false);
    client.run(runId).then(
      (view) => {
        if (current) {
          setRun(view.run);
          setCanStop(view.canStop);
        }
      },
      (error: unknown) => {
        if (!current || !(error instanceof ApiFailure)) {
          return;
        }
        if (error.failure.kind === 'not_found') {
          setMissing(true);
        } else {
          onFatal(error.failure);
        }
      },
    );
    return () => {
      current = false;
    };
  }, [client, runId, onFatal]);

  useEffect(() => {
    const controller = new AbortController();
    void client.followRun(
      runId,
      {
        onEvent: setRun,
        onState: (state) => {
          setStream(state);
          onLive(state);
        },
        onFailure: (failure) => {
          if (failure.kind === 'not_found') {
            setMissing(true);
          } else {
            onFatal(failure);
          }
        },
      },
      controller.signal,
    );
    return () => controller.abort();
  }, [client, runId, onFatal, onLive]);

  useEffect(() => {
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
  }, [client]);

  const toggleGraph = useCallback(() => {
    setCollapsed((was) => {
      saveGraphCollapsed(store, !was);
      return !was;
    });
  }, [store]);
  const closeAgain = useCallback(() => setAgain(false), []);
  const openRun = useCallback(
    (id: string) => navigate({ name: 'run', runId: id, step: undefined }),
    [navigate],
  );

  // On a phone the steps run top to bottom, so a long workflow scrolls with the page instead of sideways.
  const direction = useMediaQuery(NARROW) ? 'TB' : 'LR';
  const graph = useMemo(() => (run === undefined ? undefined : buildGraph(run, direction)), [run, direction]);
  const selected = step ?? (graph === undefined ? undefined : defaultStep(graph.nodes));
  const select = useCallback(
    (stepId: string) => navigate({ name: 'run', runId, step: stepId }, { replace: true }),
    [navigate, runId],
  );
  const back = (event: MouseEvent<HTMLAnchorElement>): void => {
    if (isPlainClick(event)) {
      event.preventDefault();
      navigate({ name: 'runs' });
    }
  };
  const backLink = h(
    'p',
    { className: 'back' },
    h('a', { href: hrefOf({ name: 'runs' }), onClick: back }, `← ${messages.run.back}`),
  );

  if (missing) {
    return h(
      'div',
      null,
      backLink,
      h(
        'section',
        { className: 'panel', role: 'alert' },
        h('h2', null, messages.run.notFoundTitle),
        h('p', null, messages.run.notFoundBody),
      ),
    );
  }
  if (run === undefined || graph === undefined) {
    return h('div', null, backLink);
  }

  const look = runLook(run.status);
  const ms = between(run.startedAt, run.endedAt ?? new Date(now).toISOString());
  const elapsed =
    ms === undefined
      ? ''
      : run.endedAt === undefined
        ? messages.run.runningFor(formatDuration(ms))
        : messages.run.tookTotal(formatDuration(ms));
  const node = graph.nodes.find((n) => n.id === selected);
  // Every step under way, in the run's order (AC-30): with the limit above 1 there can be several.
  const activeNames = graph.nodes
    .filter((n) => n.step !== undefined && isActive(n.step.status))
    .map((n) => n.id);
  const waitingPairs = graph.nodes.flatMap((n) =>
    n.step?.waitingFor === undefined ? [] : [`${n.id} (${n.step.waitingFor})`],
  );
  const stale = stream === 'reconnecting' || stream === 'unavailable';
  // A run that has ended cannot be stopped, whatever was known when the screen opened.
  const stoppable = canStop && run.status === 'running';
  const name = run.workflow ?? messages.runs.unnamed;

  const workflow = workflowOf(workflows, run.workflow, runId);
  const running = run.status === 'running';
  const editReason =
    props.canEdit !== true || workflow === undefined ? messages.run.editNotInRegistry : undefined;
  const runAgainReason = running
    ? messages.run.runAgainWhileRunning
    : props.canRun !== true || workflow === undefined
      ? messages.run.runAgainNotInRegistry
      : workflow.valid
        ? undefined
        : messages.run.runAgainInvalid;
  const edit = h(
    'button',
    {
      type: 'button',
      disabled: editReason !== undefined,
      title: editReason,
      onClick: () => {
        if (workflow !== undefined) {
          navigate({ name: 'workflow', workflowId: workflow.id, view: 'graph' });
        }
      },
    },
    messages.run.editWorkflow,
  );
  const runAgain = h(
    'button',
    {
      type: 'button',
      className: running ? undefined : 'primary',
      disabled: runAgainReason !== undefined,
      title: runAgainReason ?? messages.run.runAgainNoInputs,
      'aria-haspopup': 'dialog',
      onClick: () => setAgain(true),
    },
    messages.run.runAgain,
  );

  return h(
    'div',
    { className: stale ? 'stale' : undefined },
    backLink,
    h(
      'div',
      { className: 'title-row' },
      h('h2', { id: 'page-title' }, name, h(StateChip, { look })),
      h(
        'div',
        { className: 'run-actions' },
        edit,
        runAgain,
        stoppable || stop.name === 'refused'
          ? h(StopControl, { client, runId, name, onFatal, state: stop, setState: setStop })
          : null,
      ),
    ),
    h(
      'p',
      { className: 'muted run-meta' },
      messages.run.meta(formatWhen(run.startedAt, clock), elapsed, shortId(runId)),
      ' ',
      h(CopyId, { runId }),
    ),
    activeNames.length > 1
      ? h(
          'p',
          { className: 'muted', id: 'running-together' },
          messages.run.runningTogether(activeNames.join(', ')),
        )
      : null,
    waitingPairs.length > 0
      ? h(
          'p',
          { className: 'muted', id: 'waiting-together' },
          messages.run.waitingTogether(waitingPairs.join(', ')),
        )
      : null,
    stream === 'reconnecting' ? h('p', { className: 'banner', role: 'status' }, messages.reconnecting) : null,
    again && workflow !== undefined
      ? h(RunPanel, {
          client,
          onClose: closeAgain,
          onOpenRun: openRun,
          onFatal,
          noticeSeen: props.noticeSeen === true,
          onNoticeSeen: props.onNoticeSeen ?? (() => undefined),
          startWith: { ...workflow, valid: true, problems: [] },
          clock,
        })
      : null,
    h(
      'section',
      { className: 'panel graph', 'aria-labelledby': 'graph-title' },
      h(
        'div',
        { className: 'graph-head' },
        h(
          'h3',
          { id: 'graph-title' },
          messages.run.graphTitle,
          collapsed ? null : h('span', { className: 'muted' }, `(${messages.run.graphHint})`),
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'quiet',
            'aria-expanded': !collapsed,
            'aria-controls': 'graph-body',
            onClick: toggleGraph,
          },
          collapsed ? messages.run.expandGraph : messages.run.collapseGraph,
        ),
      ),
      collapsed
        ? null
        : h(
            'div',
            { id: 'graph-body' },
            graph.structureKnown ? null : h('p', { className: 'note' }, messages.run.structureUnknown),
            h(RunGraph, { graph, selected, now, onSelect: select }),
            h(
              'p',
              { className: 'legend' },
              h(
                'span',
                null,
                h('span', { className: 'swatch', 'aria-hidden': true }),
                messages.run.legendWaits,
                ' (',
                h('code', null, 'depends_on'),
                ')',
              ),
              h(
                'span',
                null,
                h('span', { className: 'swatch failure', 'aria-hidden': true }),
                messages.run.legendFailure,
                ' (',
                h('code', null, 'on_failure'),
                ')',
              ),
              h('span', null, messages.run.legendKeys),
            ),
          ),
    ),
    h(
      'div',
      { className: 'run-layout' },
      h(
        'aside',
        { className: 'run-side', 'aria-label': messages.run.stepsTitle },
        h(
          'section',
          { className: 'panel', 'aria-labelledby': 'steps-title' },
          h('h3', { id: 'steps-title' }, messages.run.stepsTitle),
          h(StepsGrid, { nodes: graph.nodes, selected, now, onSelect: select }),
        ),
        h(CostPanel, { run, nodes: graph.nodes }),
      ),
      h(
        'div',
        { className: 'run-main' },
        node === undefined
          ? null
          : h(StepPanel, {
              key: node.id,
              node,
              structureKnown: graph.structureKnown,
              retriedBy: retriedBy(graph, node.id),
              now,
              ownershipRequests: (run.ownershipRequests ?? []).filter((req) => req.stepId === node.id),
              loadDiscussion: () => client.discussion(runId, node.id),
            }),
        (run.ownershipRequests ?? []).length === 0
          ? null
          : h(
              'section',
              { className: 'panel' },
              h('h3', null, messages.run.ownershipTitle),
              h(
                'ul',
                null,
                ...[
                  ...new Map<string, string[]>(
                    (run.ownershipRequests ?? []).map((req) => [req.owner, []]),
                  ).keys(),
                ].map((owner) => {
                  const summary = (run.ownershipRequests ?? [])
                    .filter((req) => req.owner === owner)
                    .map((req) => `${req.id} (${req.stepId}: ${req.status})`)
                    .join(', ');
                  return h('li', { key: owner }, messages.run.ownershipOwnerLine(owner, summary));
                }),
              ),
            ),
        run.notes.length === 0
          ? null
          : h(
              'section',
              { className: 'panel' },
              h('h3', null, messages.run.notes),
              h('ul', null, ...run.notes.map((note, i) => h('li', { key: i }, note))),
            ),
      ),
    ),
  );
}

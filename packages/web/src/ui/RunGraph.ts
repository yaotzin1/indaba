import {
  BaseEdge,
  type BuiltInEdge,
  type Edge,
  type EdgeProps,
  Handle,
  MarkerType,
  type Node,
  type NodeChange,
  type NodeProps,
  Position,
  ReactFlow,
  type ReactFlowInstance,
  type ReactFlowProps,
} from '@xyflow/react';
import {
  type DragEvent,
  createElement as h,
  type KeyboardEvent,
  type ReactElement,
  useMemo,
  useRef,
  useState,
} from 'react';
import { between, formatDuration } from '../format.js';
import {
  type BrickKind,
  type Direction,
  type RunGraph as Graph,
  type GraphNode,
  isBrickKind,
  isValidGraphConnection,
  NODE_HEIGHT,
  NODE_WIDTH,
  type StepKind,
} from '../graph-model.js';
import { messages } from '../messages.js';
import { isActive, stepLook } from '../status.js';
import { useStale } from './stale.js';

export interface RunGraphEditProps {
  /** Called when the person connects two handles on the canvas. */
  readonly onConnect: (
    source: string,
    target: string,
    sourceHandle: string | null | undefined,
    targetHandle: string | null | undefined,
  ) => void;
  /** Called when a brick is dropped onto the canvas (`targetStepId` is undefined) or onto an addressable step card. */
  readonly onDropBrick: (kind: BrickKind, targetStepId: string | undefined) => void;
  /** Called when the person presses Delete or Backspace on a focused addressable step node. */
  readonly onDeleteStep: (stepId: string) => void;
}

export interface StepCardData extends Record<string, unknown> {
  readonly node: GraphNode;
  readonly selected: boolean;
  readonly now: number;
  /** The steps that send the run back here when they fail. */
  readonly retriedBy: readonly string[];
  /** Which way the graph runs: where a card's edges meet it. */
  readonly direction?: Direction;
  readonly edit?: RunGraphEditProps;
}

/** What a step's card says under its state: the runner, the try, or that it will run again. */
export function cardLines(data: StepCardData): {
  readonly runner: string;
  readonly note: string | undefined;
} {
  const { draft, step } = data.node;
  if (draft !== undefined) {
    const parts: string[] = [];
    if (draft.missingDependsOn.length > 0) {
      parts.push(messages.graph.card.missingDep(draft.missingDependsOn));
    }
    if (draft.missingFailureTarget !== undefined) {
      parts.push(messages.graph.card.missingRetry(draft.missingFailureTarget));
    }
    if (data.retriedBy.length > 0) {
      parts.push(messages.graph.card.retriedBy(data.retriedBy));
    }
    return {
      runner: draft.runnerLabel,
      note: parts.length === 0 ? undefined : parts.join(' · '),
    };
  }
  const runner = step?.runners.at(-1)?.name ?? '';
  const failedTries = step?.history.filter((attempt) => attempt.outcome === 'FAILED').length ?? 0;
  if (step !== undefined && step.attempts > 1) {
    // The number of tries is in the state line; the note says how many of them failed.
    return { runner, note: failedTries > 0 ? messages.run.triesFailed(failedTries) : undefined };
  }
  if (data.retriedBy.length > 0) {
    return { runner, note: `runs again if ${data.retriedBy.join(', ')} fails` };
  }
  return { runner, note: undefined };
}

function elapsed(data: StepCardData): string | undefined {
  const step = data.node.step;
  if (step?.startedAt === undefined) {
    return undefined;
  }
  return stepTime(step, data.now);
}

/**
 * How long the step's latest try took, or has been running: the earlier tries are in its history, and a time that
 * spanned them all would read as one slow try. Undefined for a step that is waiting, including one reset to run again.
 */
export function stepTime(
  step: {
    readonly startedAt: string | undefined;
    readonly endedAt: string | undefined;
    readonly status: string;
    readonly history?: readonly { readonly startedAt: string; readonly endedAt: string | undefined }[];
  },
  now: number,
): string | undefined {
  if (step.status === 'PENDING') {
    return undefined;
  }
  const latest = step.history?.at(-1);
  const start = latest?.startedAt ?? step.startedAt;
  const end =
    (latest === undefined ? step.endedAt : latest.endedAt) ??
    (isActive(step.status) ? new Date(now).toISOString() : undefined);
  const ms = between(start, end);
  return ms === undefined ? undefined : formatDuration(ms);
}

const KIND_ICON: Readonly<Record<StepKind, string>> = {
  agent: '✦',
  shell: '❯',
  api: '☁',
  control: '⚑',
  debate: '⇄',
};

/** One step on the canvas: its name, its runner, its state as a symbol and a word (or its rule in edit mode), and its time or note. */
export function StepCard(props: { readonly data: StepCardData }): ReactElement {
  const { data } = props;
  const { draft } = data.node;
  const { runner, note } = cardLines(data);
  const stale = useStale();
  if (draft !== undefined) {
    const words = messages.graph.card;
    const tone = draft.hasProblems ? 'fail has-problem' : 'muted';
    const ruleText = draft.hasProblems
      ? draft.ruleLabel === ''
        ? words.hasProblems
        : `${draft.ruleLabel} · ${words.hasProblems}`
      : draft.ruleLabel;
    const hasMissing = draft.missingDependsOn.length > 0 || draft.missingFailureTarget !== undefined;
    const classes = ['step-card', tone, `kind-${draft.kind}`];
    if (data.selected) classes.push('selected');
    if (draft.isNew === true) classes.push('new');
    const detail = [
      runner === '' ? undefined : runner,
      draft.commandCount === undefined ? ruleText : undefined,
    ]
      .filter((part): part is string => part !== undefined && part !== '')
      .join(' · ');
    return h(
      'div',
      { className: classes.join(' ') },
      h(
        'span',
        { className: 'card-head' },
        h('span', { className: 'card-icon', 'aria-hidden': true }, KIND_ICON[draft.kind]),
        h('span', { className: 'name', title: draft.label }, draft.label),
        h('span', { className: `badge kind ${draft.kind}` }, words.kinds[draft.kind]),
        draft.isNew === true ? h('span', { className: 'badge new-mark' }, words.newBadge) : null,
      ),
      h('span', { className: 'sub', title: draft.subtitle }, draft.subtitle === '' ? ' ' : draft.subtitle),
      h(
        'span',
        { className: 'line', title: ruleText },
        draft.hasProblems ? h('span', { className: 'fail', 'aria-hidden': true }, '✕ ') : null,
        detail === '' && draft.commandCount === undefined ? ' ' : detail,
        draft.commandCount === undefined
          ? null
          : h('span', { className: 'pill' }, `${detail === '' ? '' : ' '}${ruleText}`.trimStart()),
      ),
      h('span', { className: hasMissing ? 'sub fail' : 'sub', title: note }, note ?? ' '),
    );
  }
  const look = stepLook(data.node.step?.status ?? 'PENDING');
  const time = elapsed(data);
  const tries = data.node.step?.attempts ?? 0;
  const word = tries > 1 ? messages.run.stateTries(look.word, tries) : look.word;
  const state = `${word}${time === undefined ? '' : `, ${time}`}`;
  // While the stream is down the card says so on its last line, which has room on a phone where the state line has not.
  const last = stale
    ? note === undefined
      ? messages.state.lastKnown
      : `${messages.state.lastKnown} · ${note}`
    : note;
  return h(
    'div',
    { className: `step-card ${look.tone}${data.selected ? ' selected' : ''}` },
    h('span', { className: 'name', title: data.node.id }, data.node.id),
    h('span', { className: 'sub' }, runner === '' ? ' ' : runner),
    h(
      'span',
      { className: 'line', title: state },
      h('span', { className: look.tone, 'aria-hidden': true }, look.symbol),
      ` ${state}`,
    ),
    h('span', { className: stale ? 'sub last-known' : 'sub', title: last }, last ?? ' '),
  );
}

type StepNode = Node<StepCardData, 'step'>;

interface Point {
  readonly x: number;
  readonly y: number;
}

/** A route between two rows of a wrapped graph: the points it turns at are in the data (AC-07). */
type WrapEdge = Edge<{ readonly bends: readonly Point[] }, 'wrap'>;
type FlowEdge = BuiltInEdge | WrapEdge;

/** The path through the given points, straight between them. Pure, so the route is tested without a canvas. */
export function routePath(points: readonly Point[]): string {
  return points.map((point, i) => `${i === 0 ? 'M' : 'L'} ${point.x} ${point.y}`).join(' ');
}

/** The middle of the longest horizontal run of a route: where its label sits. */
export function routeLabelAt(points: readonly Point[]): Point {
  let best: Point = points[0] ?? { x: 0, y: 0 };
  let length = -1;
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1];
    const b = points[i];
    if (a !== undefined && b !== undefined && a.y === b.y && Math.abs(b.x - a.x) > length) {
      length = Math.abs(b.x - a.x);
      best = { x: (a.x + b.x) / 2, y: a.y };
    }
  }
  return best;
}

function WrapEdgeView(props: EdgeProps<WrapEdge>): ReactElement {
  const bends = props.data?.bends ?? [];
  const points: Point[] = [
    { x: props.sourceX, y: props.sourceY },
    ...bends,
    { x: props.targetX, y: props.targetY },
  ];
  const at = routeLabelAt(points);
  return h(BaseEdge, {
    id: props.id,
    path: routePath(points),
    labelX: at.x,
    labelY: at.y,
    ...(props.label === undefined ? {} : { label: props.label }),
    ...(props.markerEnd === undefined ? {} : { markerEnd: props.markerEnd }),
  });
}

const edgeTypes = { wrap: WrapEdgeView };

/**
 * Where a card's edges meet it. Left to right, "waits for" enters on the left and leaves on the right, and the failure
 * route runs under the cards; top to bottom, it enters at the top and leaves at the bottom, and the failure route runs
 * beside them.
 */
export function handlesOf(direction: Direction): {
  readonly in: Position;
  readonly out: Position;
  readonly failure: Position;
} {
  return direction === 'LR'
    ? { in: Position.Left, out: Position.Right, failure: Position.Bottom }
    : { in: Position.Top, out: Position.Bottom, failure: Position.Right };
}

function StepNodeView(props: NodeProps<StepNode>): ReactElement {
  const at = handlesOf(props.data.direction ?? 'LR');
  const edit = props.data.edit;
  const connectable =
    edit !== undefined && props.data.node.draft?.addressable === true && props.data.node.draft.isNew !== true;
  return h(
    'div',
    connectable
      ? {
          onDragOver: (event: DragEvent<HTMLDivElement>) => {
            event.preventDefault();
            event.stopPropagation();
          },
          onDrop: (event: DragEvent<HTMLDivElement>) => {
            event.preventDefault();
            event.stopPropagation();
            const raw = event.dataTransfer.getData('text/plain');
            if (isBrickKind(raw)) {
              edit.onDropBrick(raw, props.data.node.id);
            }
          },
          onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => {
            if (event.key === 'Delete' || event.key === 'Backspace') {
              event.preventDefault();
              event.stopPropagation();
              edit.onDeleteStep(props.data.node.id);
            }
          },
        }
      : null,
    h(Handle, { type: 'target', position: at.in, id: 'in', isConnectable: connectable }),
    h(StepCard, { data: props.data }),
    h(Handle, { type: 'source', position: at.out, id: 'out', isConnectable: connectable }),
    h(Handle, { type: 'source', position: at.failure, id: 'fail-out', isConnectable: connectable }),
    h(Handle, { type: 'target', position: at.failure, id: 'fail-in', isConnectable: connectable }),
  );
}

const nodeTypes = { step: StepNodeView };

/** The nodes and edges React Flow draws for a laid-out run or workflow draft. Pure, so the picture is tested without a canvas. */
export function flowOf(
  graph: Graph,
  selected: string | undefined,
  now: number,
  edit?: RunGraphEditProps,
): { readonly nodes: StepNode[]; readonly edges: FlowEdge[] } {
  const isDraft = graph.nodes.some((n) => n.draft !== undefined);
  const nodes = graph.nodes.map((node): StepNode => {
    const look = stepLook(node.step?.status ?? 'PENDING');
    const retriedBy = graph.edges
      .filter((edge) => edge.kind === 'failure' && edge.target === node.id)
      .map((edge) => edge.source);
    const draft = node.draft;
    const connectable = edit !== undefined && draft?.addressable === true && draft.isNew !== true;
    return {
      id: node.id,
      type: 'step',
      position: { x: node.x, y: node.y },
      width: NODE_WIDTH,
      height: NODE_HEIGHT,
      data: {
        node,
        selected: node.id === selected,
        now,
        retriedBy,
        direction: graph.direction,
        ...(edit === undefined ? {} : { edit }),
      },
      selected: node.id === selected,
      draggable: false,
      connectable,
      ariaLabel:
        draft !== undefined
          ? draft.isNew === true
            ? messages.graph.card.newAria(draft.label)
            : messages.graph.card.ariaStep(draft.label, draft.runnerLabel, draft.ruleLabel, draft.hasProblems)
          : `${node.id}, ${look.word}. Show details.`,
    };
  });
  const edges = graph.edges.map((edge): FlowEdge => {
    if (edge.kind === 'failure') {
      const max = edge.retries?.max ?? 0;
      const label = isDraft
        ? messages.graph.card.edgeRetry(edge.source, edge.target, max)
        : messages.run.retryEdge(max);
      const common = {
        id: edge.id,
        source: edge.source,
        target: edge.target,
        sourceHandle: 'fail-out',
        targetHandle: 'fail-in',
        className: 'failure',
        label,
        markerEnd: { type: MarkerType.ArrowClosed, color: 'var(--fail)' },
        focusable: false,
        selectable: false,
      } as const;
      return edge.bends === undefined
        ? { ...common, type: 'smoothstep', pathOptions: { offset: 34, borderRadius: 10 } }
        : { ...common, type: 'wrap', data: { bends: edge.bends } };
    }
    if (edge.bends !== undefined) {
      return {
        id: edge.id,
        type: 'wrap',
        source: edge.source,
        target: edge.target,
        sourceHandle: 'out',
        targetHandle: 'in',
        className: edge.done ? 'waits done' : 'waits',
        markerEnd: { type: MarkerType.ArrowClosed, color: edge.done ? 'var(--ok)' : 'var(--line-strong)' },
        data: { bends: edge.bends },
        focusable: false,
        selectable: false,
      };
    }
    return {
      id: edge.id,
      type: 'default',
      source: edge.source,
      target: edge.target,
      sourceHandle: 'out',
      targetHandle: 'in',
      className: edge.done ? 'waits done' : 'waits',
      markerEnd: { type: MarkerType.ArrowClosed, color: edge.done ? 'var(--ok)' : 'var(--line-strong)' },
      focusable: false,
      selectable: false,
    };
  });
  return { nodes, edges };
}

/**
 * The height of the canvas of a run (AC-06): the rows of nodes it has and the room the labels of a retry route need under
 * them, so a workflow of one row is as tall as one row and does not reserve the height of a big graph.
 */
export function runGraphHeight(graph: Graph): number {
  const route = graph.edges.some((edge) => edge.kind === 'failure');
  return Math.ceil(graph.height + (route ? RETRY_ROOM : GRAPH_PADDING));
}

/** The room above and below a graph with no retry route, in pixels. */
export const GRAPH_PADDING = 40;
/** The room a retry route and its label need beside the nodes, in pixels. */
export const RETRY_ROOM = 104;

/** The smallest zoom at which a card is still read without effort. */
export const READABLE_ZOOM = 0.8;

/**
 * The zoom to open a graph at: undefined when it fits its box at a readable zoom (then it is fitted), otherwise the
 * readable zoom, from the left edge, and the reader pans to the rest. A phone gets steps it can read, not a picture of
 * all of them it cannot.
 */
export function initialZoom(graphWidth: number, boxWidth: number): number | undefined {
  if (boxWidth <= 0 || graphWidth <= 0) {
    return undefined;
  }
  return (boxWidth - 32) / graphWidth >= READABLE_ZOOM ? undefined : READABLE_ZOOM;
}

/**
 * The horizontal offset a graph opens at when it does not fit its box: its left edge, unless the selected card would be
 * cut off there, in which case that card is in the middle (specs/graph-view-controls, AC-04).
 */
export function openingX(selectedX: number | undefined, zoom: number, boxWidth: number): number {
  if (selectedX === undefined || 16 + (selectedX + NODE_WIDTH) * zoom <= boxWidth) {
    return 16;
  }
  return boxWidth / 2 - (selectedX + NODE_WIDTH / 2) * zoom;
}

/** The step a person chose in these canvas changes, if they chose one. */
export function selectionOf(changes: readonly NodeChange<StepNode>[]): string | undefined {
  for (const change of changes) {
    if (change.type === 'select' && change.selected) {
      return change.id;
    }
  }
  return undefined;
}

/** The zoom of the editor's canvas runs from 25% to 200% in steps of 25% (specs/graph-view-controls, AC-09). */
export const ZOOM_MIN = 0.25;
export const ZOOM_MAX = 2;
const ZOOM_BY = 0.25;

/** The next zoom a step up (`1`) or down (`-1`) from `current`, on the 25% grid and inside the limits. */
export function stepZoom(current: number, by: 1 | -1): number {
  const steps = current / ZOOM_BY;
  const next = by === 1 ? Math.floor(steps + 1e-6) + 1 : Math.ceil(steps - 1e-6) - 1;
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, next * ZOOM_BY));
}

/** What the canvas toolbar changes besides the zoom: the dot grid, which the page keeps for this browser. */
export interface RunGraphView {
  readonly grid: boolean;
  readonly onGrid: () => void;
}

export interface RunGraphProps {
  readonly graph: Graph;
  readonly selected: string | undefined;
  readonly now: number;
  readonly onSelect: (stepId: string) => void;
  readonly edit?: RunGraphEditProps;
  /** The least height of the canvas, in pixels: an expanded canvas asks for the window's. */
  readonly minHeight?: number;
  /** Given in the editor: the canvas then has a toolbar of its own (zoom, fit, grid, auto-layout). */
  readonly view?: RunGraphView;
}

/**
 * The run or workflow draft as a graph, left to right (top to bottom on a narrow screen). Pan and zoom by dragging and with the controls of the canvas, never by the page's
 * own scroll. Every step can be reached with Tab and opened with Enter; the step list beside it does the same.
 */
export function RunGraph(props: RunGraphProps): ReactElement {
  const { graph, selected, now, onSelect, edit } = props;
  const { nodes, edges } = useMemo(() => flowOf(graph, selected, now, edit), [graph, selected, now, edit]);
  const height =
    edit === undefined ? runGraphHeight(graph) : Math.max(200, graph.height + 120, props.minHeight ?? 0);
  const box = useRef<HTMLDivElement>(null);
  const instance = useRef<ReactFlowInstance<StepNode, FlowEdge> | undefined>(undefined);
  const [zoom, setZoom] = useState(1);
  const { view } = props;
  const fit = (): Promise<boolean> | undefined =>
    instance.current?.fitView({ padding: 0.08, minZoom: ZOOM_MIN, maxZoom: 1 });
  const zoomTo = (next: number): void => {
    void instance.current?.zoomTo(next);
    setZoom(next);
  };
  const autoLayout = (): void => {
    void fit()?.then(() => {
      const now = instance.current?.getViewport();
      if (now !== undefined) {
        void instance.current?.setViewport({ ...now, x: 16 });
      }
    });
  };
  const flow: ReactFlowProps<StepNode, FlowEdge> = {
    nodes,
    edges,
    nodeTypes,
    edgeTypes,
    onInit: (opened) => {
      instance.current = opened;
      const width = box.current?.clientWidth ?? 0;
      const first = initialZoom(graph.width, width);
      if (first === undefined) {
        void opened.fitView({ padding: 0.08, maxZoom: 1 });
      } else {
        // Only the editor's canvas is laid out anew around a selection; a run opens at its start.
        const kept = view === undefined ? undefined : graph.nodes.find((n) => n.id === selected);
        const x = openingX(kept?.x, first, width);
        void opened.setViewport({ x, y: (height - graph.height * first) / 2 - 10, zoom: first });
        setZoom(first);
      }
    },
    onMoveEnd: (_event, viewport) => setZoom(viewport.zoom),
    minZoom: view === undefined ? 0.4 : ZOOM_MIN,
    maxZoom: view === undefined ? 1.5 : ZOOM_MAX,
    deleteKeyCode: null,
    nodesDraggable: false,
    nodesConnectable: edit !== undefined,
    nodesFocusable: true,
    edgesFocusable: false,
    elementsSelectable: true,
    zoomOnScroll: false,
    preventScrolling: false,
    ...(edit === undefined
      ? {}
      : {
          isValidConnection: (connection) =>
            isValidGraphConnection(
              connection.source,
              connection.target,
              connection.sourceHandle,
              connection.targetHandle,
            ),
          onConnect: (connection) =>
            edit.onConnect(
              connection.source,
              connection.target,
              connection.sourceHandle,
              connection.targetHandle,
            ),
        }),
    // The graph is controlled: the address holds the selection. React Flow reports what the person did (a click, or Enter
    // on a focused step) as a change, and the selection comes back through `selected`; it is never read back from the
    // canvas, so the two cannot chase each other.
    onNodesChange: (changes) => {
      const chosen = selectionOf(changes);
      if (chosen !== undefined && chosen !== selected) {
        onSelect(chosen);
      }
    },
    ariaLabelConfig: { 'node.a11yDescription.default': messages.run.legendKeys },
  };
  const canvas = h(
    'div',
    {
      ref: box,
      className: view?.grid === true ? 'graph-canvas grid' : 'graph-canvas',
      style: { height },
      role: 'group',
      'aria-label': edit === undefined ? messages.run.graphLabel : messages.graph.canvasLabel,
      ...(edit === undefined
        ? {}
        : {
            onDragOver: (event: DragEvent<HTMLDivElement>) => {
              event.preventDefault();
            },
            onDrop: (event: DragEvent<HTMLDivElement>) => {
              event.preventDefault();
              const raw = event.dataTransfer.getData('text/plain');
              if (isBrickKind(raw)) {
                edit.onDropBrick(raw, undefined);
              }
            },
            onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => {
              if (event.key !== 'Delete' && event.key !== 'Backspace') {
                return;
              }
              const target = event.target instanceof Element ? event.target.closest('[data-id]') : null;
              const id = target?.getAttribute('data-id') ?? undefined;
              const node = id === undefined ? undefined : graph.nodes.find((n) => n.id === id);
              if (node?.draft?.addressable) {
                event.preventDefault();
                edit.onDeleteStep(node.id);
              }
            },
          }),
    },
    h(ReactFlow<StepNode, FlowEdge>, flow),
  );

  if (view === undefined) {
    return canvas;
  }
  const words = messages.graph.toolbar;
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.ctrlKey || event.metaKey || event.altKey) {
      return;
    }
    if (event.key === '+' || event.key === '=') {
      zoomTo(stepZoom(zoom, 1));
    } else if (event.key === '-') {
      zoomTo(stepZoom(zoom, -1));
    } else if (event.key === '0') {
      void fit();
    } else {
      return;
    }
    event.preventDefault();
  };
  return h(
    'div',
    { className: 'graph-frame', onKeyDown },
    h(
      'div',
      { className: 'graph-toolbar', role: 'toolbar', 'aria-label': words.label },
      h(
        'span',
        { className: 'toolbar-group', role: 'group', 'aria-label': words.zoom },
        h('span', { className: 'toolbar-label' }, words.zoom),
        h(
          'button',
          { type: 'button', disabled: zoom <= ZOOM_MIN, onClick: () => zoomTo(stepZoom(zoom, -1)) },
          words.zoomOut,
        ),
        h(
          'output',
          { className: 'zoom-value', 'aria-live': 'polite' },
          words.zoomValue(Math.round(zoom * 100)),
        ),
        h(
          'button',
          { type: 'button', disabled: zoom >= ZOOM_MAX, onClick: () => zoomTo(stepZoom(zoom, 1)) },
          words.zoomIn,
        ),
      ),
      h('button', { type: 'button', onClick: () => void fit() }, words.fit),
      h('button', { type: 'button', 'aria-pressed': view.grid, onClick: view.onGrid }, words.grid),
      h('button', { type: 'button', onClick: autoLayout }, words.autoLayout),
    ),
    canvas,
  );
}

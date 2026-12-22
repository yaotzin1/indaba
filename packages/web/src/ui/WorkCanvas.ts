import type { WorkLayout, WorkLayoutNode } from '@indaba/core';
import { fileArcs } from '@indaba/core';
import {
  createElement as h,
  type KeyboardEvent,
  type PointerEvent,
  type ReactElement,
  useEffect,
  useRef,
  useState,
} from 'react';
import { messages } from '../messages.js';
import {
  arcPath,
  baseName,
  FILE_ZOOM,
  HALF,
  HOME,
  labelPlace,
  neighbourhood,
  PAN_STEP,
  panBy,
  shorten,
  TURN_STEP,
  turnLayout,
  turnTowards,
  type View,
  wedgePath,
  ZOOM_STEP,
  zoomAt,
} from '../work-model.js';
import type { ColourMode } from '../work-view-settings.js';
import { WorkLegend } from './WorkLegend.js';

export interface WorkCanvasProps {
  /** The focused node, if any: a change of it puts the view back. */
  readonly focus?: string | undefined;
  readonly layout: WorkLayout;
  readonly project: string;
  readonly selected: string | undefined;
  /** The ids a search found; the rest of the picture steps back while there are any. */
  readonly found: ReadonlySet<string>;
  readonly onSelect: (id: string | undefined) => void;
  /** What the person chose to colour by, and the style class each feature takes in that mode. */
  readonly colour: ColourMode;
  readonly paint: ReadonlyMap<string, string>;
  /** How many files each feature has, by its id, for the arcs of the outer ring. */
  readonly files: ReadonlyMap<string, number>;
  /** The features each feature is changed together with, by id. */
  readonly coupled: ReadonlyMap<string, readonly (readonly [string, number])[]>;
  /** Whether every dashed line is drawn, and not only those of the node pointed at. */
  readonly allLines: boolean;
  /** The id of the node that is opened, if any: its files are drawn. */
  readonly open?: string | undefined;
  /** The node the last rule changed: it is ringed and badged, and the view is put back so that it can be seen. */
  readonly updated?: string | undefined;
}

/** What a node is called on screen: repository names as they are, the folded groups in the page's own words. */
export function nodeName(node: WorkLayoutNode, project: string): string {
  if (node.kind === 'project') {
    return project;
  }
  if (node.kind === 'group') {
    return messages.work.group(node.id, node.count);
  }
  return node.kind === 'more' ? messages.work.more(node.count, node.unit) : node.label;
}

/** A file is labelled without its folders; its full path is in the node's title. */
const shortName = (node: WorkLayoutNode, project: string): string =>
  node.kind === 'file' ? shorten(baseName(node.label), 18) : shorten(nodeName(node, project), 24);

/** A link is a line of length one, moved, turned and stretched into place, so that a change of view can animate. */
function linkTransform(from: WorkLayoutNode, to: WorkLayoutNode): string {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const angle = (Math.atan2(dy, dx) * 180) / Math.PI;
  return `translate(${from.x}px, ${from.y}px) rotate(${angle.toFixed(2)}deg) scale(${Math.hypot(dx, dy).toFixed(2)}, 1)`;
}

/** The node the arrow keys go to next: nodes are taken in the order the layout gives them. */
function step(nodes: readonly WorkLayoutNode[], id: string, by: number): string | undefined {
  const at = nodes.findIndex((node) => node.id === id);
  return nodes[(at + by + nodes.length) % nodes.length]?.id;
}

/** The ring the arcs of the files are drawn on, outside every node. */
const ARC_RADIUS = 488;
/** A design value (C-04): the gap and the least length of an arc, in radians. */
const ARC_GAP = 0.03;
const ARC_MIN = 0.06;
/** How far towards the centre a curved line of features changed together bends. */
const BEND = 0.35;

const angleOf = (node: { readonly x: number; readonly y: number }): number => Math.atan2(node.y, node.x);

/** The curve of a pair of features changed together, bent towards the middle of the picture. */
function curve(from: WorkLayoutNode, to: WorkLayoutNode): string {
  const cx = ((from.x + to.x) / 2) * BEND;
  const cy = ((from.y + to.y) / 2) * BEND;
  return `M ${from.x} ${from.y} Q ${cx} ${cy} ${to.x} ${to.y}`;
}

const isFileNode = (node: WorkLayoutNode): boolean =>
  node.kind === 'file' || (node.kind === 'more' && node.unit === 'files');

const ARROWS: Readonly<Record<string, readonly [number, number]>> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

/** How many file nodes can all carry their names before the names run into each other. */
const LABELLED_FILES = 40;
/** From this many inner nodes on, their names run outwards along their angle. */
const RADIAL_FROM = 10;

export function WorkCanvas(props: WorkCanvasProps): ReactElement {
  const {
    layout: drawn,
    project,
    selected,
    found,
    onSelect,
    updated,
    colour,
    paint,
    allLines,
    coupled,
  } = props;
  const [view, setView] = useState<View>(HOME);
  const [turn, setTurn] = useState(0);
  const layout = turnLayout(drawn, turn);
  const home = (): void => {
    setView(HOME);
    setTurn(0);
  };
  const turnBy = (steps: number): void => setTurn((now) => now + steps * TURN_STEP);
  const [hovered, setHovered] = useState<string | undefined>(undefined);
  const [focused, setFocused] = useState<string | undefined>(undefined);
  const svg = useRef<SVGSVGElement | null>(null);
  const drag = useRef<{ x: number; y: number; moved: boolean } | undefined>(undefined);
  const dragged = useRef(false);
  const { focus } = props;
  // Focusing draws a new picture around the centre, so an old zoom or pan could leave it out of sight.
  const [viewed, setViewed] = useState(focus);
  if (viewed !== focus) {
    setViewed(focus);
    home();
  }
  const [marked, setMarked] = useState<string | undefined>(undefined);
  if (marked !== updated) {
    setMarked(updated);
    if (updated !== undefined) {
      home();
    }
  }
  // A search turns the wheel so that what it found, a feature before a file, is where the person is looking.
  const [sought, setSought] = useState(found);
  if (sought !== found) {
    setSought(found);
    const hit =
      drawn.nodes.find((node) => found.has(node.id) && node.kind !== 'file') ??
      drawn.nodes.find((node) => found.has(node.id));
    if (hit !== undefined && (hit.x !== 0 || hit.y !== 0)) {
      setTurn(turnTowards(view, hit));
    }
  }

  const byId = new Map(layout.nodes.map((node) => [node.id, node]));
  const active = [hovered, focused, selected].find((id) => id !== undefined && byId.has(id));
  const chosen = selected !== undefined && byId.has(selected) ? selected : undefined;
  // A selection steps the rest of the picture back; merely pointing at a node does not.
  const near = chosen === undefined ? undefined : neighbourhood(layout, chosen);
  // Dashed lines are drawn for these nodes only, unless all are asked for.
  const pointed = new Set([hovered, focused, selected, props.focus]);
  const selectedNode = chosen === undefined ? undefined : byId.get(chosen);
  // Files are drawn one by one when zoomed in, when the picture is opened or centred on something, or for what is chosen.
  const everyFile = view.k >= FILE_ZOOM || props.focus !== undefined || props.open !== undefined;
  const fileShown = (node: WorkLayoutNode): boolean =>
    everyFile ||
    found.has(node.id) ||
    node.id === selected ||
    (node.parent !== undefined && node.parent === selected);
  const shown = layout.nodes.filter((node) => !isFileNode(node) || fileShown(node));
  const shownIds = new Set(shown.map((node) => node.id));
  // One tab stop; the arrows move between the others.
  const tabStop = [focused, selected].find((id) => id !== undefined && shownIds.has(id)) ?? shown[0]?.id;
  const files = shown.filter((node) => node.kind === 'file').length;
  const inner = layout.nodes.filter((node) => node.kind === 'feature' || node.kind === 'group').length;
  // The outer ring: one arc for each feature, as long as the number of its files, in the order of the circle.
  const arcs = everyFile
    ? []
    : (() => {
        const features = layout.nodes
          .filter((node) => node.kind === 'feature')
          .sort((a, b) => angleOf(a) - angleOf(b) || (a.id < b.id ? -1 : 1));
        const first = features[0];
        if (first === undefined) {
          return [];
        }
        const ring = fileArcs(
          features.map((node) => ({ id: node.id, files: props.files.get(node.id) ?? 0 })),
          ARC_GAP,
          ARC_MIN,
        );
        const turnedBy = angleOf(first) - ((ring[0]?.start ?? 0) + (ring[0]?.end ?? 0)) / 2;
        return ring.map((arc) => ({ ...arc, start: arc.start + turnedBy, end: arc.end + turnedBy }));
      })();
  const wedge =
    selectedNode === undefined || selectedNode.kind !== 'feature'
      ? undefined
      : (() => {
          const arc = arcs.find((item) => item.id === selectedNode.id);
          const mid = angleOf(selectedNode);
          return wedgePath(ARC_RADIUS, arc?.start ?? mid - 0.12, arc?.end ?? mid + 0.12);
        })();

  /** How many units of the drawing one pixel of the screen is, and the pointer's place in those units. */
  const measure = (clientX: number, clientY: number) => {
    const box = svg.current?.getBoundingClientRect();
    const side = box === undefined ? 0 : Math.min(box.width, box.height);
    if (box === undefined || side === 0) {
      return { unit: 1, x: 0, y: 0 };
    }
    const unit = (HALF * 2) / side;
    return {
      unit,
      x: (clientX - box.left - box.width / 2) * unit,
      y: (clientY - box.top - box.height / 2) * unit,
    };
  };

  // React's wheel listener is passive, and zooming must keep the page from scrolling.
  useEffect(() => {
    const element = svg.current;
    if (element === null) {
      return;
    }
    const onWheel = (event: WheelEvent): void => {
      event.preventDefault();
      // Some browsers report a wheel turned with Shift as sideways movement.
      if (event.shiftKey) {
        const delta = event.deltaY || event.deltaX;
        if (delta !== 0) {
          turnBy(delta < 0 ? -1 : 1);
        }
        return;
      }
      const at = measure(event.clientX, event.clientY);
      setView((now) => zoomAt(now, event.deltaY < 0 ? ZOOM_STEP : 1 / ZOOM_STEP, at.x, at.y));
    };
    element.addEventListener('wheel', onWheel, { passive: false });
    return () => element.removeEventListener('wheel', onWheel);
  });

  const onPointerDown = (event: PointerEvent<SVGSVGElement>): void => {
    if (event.button !== 0) {
      return;
    }
    drag.current = { x: event.clientX, y: event.clientY, moved: false };
    dragged.current = false;
    // A click on the background takes the keyboard, so that the keys work without first choosing a node.
    if (!(event.target as Element).closest('[data-node]')) {
      event.currentTarget.focus({ preventScroll: true });
    }
  };
  const onPointerMove = (event: PointerEvent<SVGSVGElement>): void => {
    const from = drag.current;
    if (from === undefined) {
      return;
    }
    // The button was released where the picture could not hear it.
    if (event.buttons === 0) {
      drag.current = undefined;
      return;
    }
    const dx = event.clientX - from.x;
    const dy = event.clientY - from.y;
    if (!from.moved && Math.hypot(dx, dy) < 4) {
      return;
    }
    if (!from.moved) {
      // Captured only once it is a drag, so that a plain click still reaches the node under it.
      event.currentTarget.setPointerCapture?.(event.pointerId);
    }
    const { unit } = measure(event.clientX, event.clientY);
    drag.current = { x: event.clientX, y: event.clientY, moved: true };
    dragged.current = true;
    setView((now) => panBy(now, dx * unit, dy * unit));
  };
  const onPointerUp = (): void => {
    drag.current = undefined;
  };

  const moveFocus = (id: string | undefined): void => {
    const elements = svg.current?.querySelectorAll<SVGGElement>('[data-node]') ?? [];
    for (const element of elements) {
      if (element.getAttribute('data-node') === id) {
        element.focus();
        setFocused(id);
      }
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.ctrlKey || event.metaKey || event.altKey || !svg.current?.contains(event.target as Node)) {
      return;
    }
    const arrow = ARROWS[event.key];
    const node = (event.target as Element).getAttribute('data-node') ?? undefined;
    if (arrow !== undefined && node !== undefined && !event.shiftKey) {
      moveFocus(step(shown, node, arrow[0] + arrow[1]));
    } else if (arrow !== undefined) {
      setView((now) => panBy(now, -arrow[0] * PAN_STEP, -arrow[1] * PAN_STEP));
    } else if (event.key === '+' || event.key === '=') {
      setView((now) => zoomAt(now, ZOOM_STEP));
    } else if (event.key === '-') {
      setView((now) => zoomAt(now, 1 / ZOOM_STEP));
    } else if (event.key === '[') {
      turnBy(-1);
    } else if (event.key === ']') {
      turnBy(1);
    } else if (event.key === '0') {
      home();
    } else if (event.key === 'Escape') {
      onSelect(undefined);
    } else if ((event.key === 'Enter' || event.key === ' ') && node !== undefined) {
      onSelect(node);
    } else {
      return;
    }
    event.preventDefault();
  };

  const line = (item: { from: string; to: string; kind: string }): ReactElement | null => {
    const from = byId.get(item.from);
    const to = byId.get(item.to);
    if (from === undefined || to === undefined || !shownIds.has(item.from) || !shownIds.has(item.to)) {
      return null;
    }
    const dashed = item.kind !== 'primary';
    if (dashed && !allLines && !pointed.has(item.from) && !pointed.has(item.to)) {
      return null;
    }
    const lit = active !== undefined && (item.from === active || item.to === active);
    const state = lit ? ' lit' : active === undefined ? '' : ' dim';
    const changed = item.kind === 'primary' && (item.from === updated || item.to === updated);
    const className = `work-link ${item.kind}${state}${changed ? ' updated' : ''}`;
    const key = `${item.from}>${item.to}>${item.kind}`;
    if (item.kind === 'cochange') {
      return h('path', { key, className, d: curve(from, to), fill: 'none' });
    }
    return h('line', {
      key,
      className,
      x1: 0,
      y1: 0,
      x2: 1,
      y2: 0,
      style: { transform: linkTransform(from, to) },
    });
  };
  // Features changed together are joined by the same curved dashed line as the links of the layout.
  const together = new Map<string, { from: string; to: string; kind: string }>();
  for (const [id, partners] of coupled) {
    for (const [partner] of partners) {
      const [from, to] = id < partner ? [id, partner] : [partner, id];
      together.set(`${from}>${to}`, { from, to, kind: 'cochange' });
    }
  }
  const links = [...layout.links, ...together.values()];

  const draw = (node: WorkLayoutNode): ReactElement => {
    const name = nodeName(node, project);
    const out = near !== undefined ? !near.has(node.id) : found.size > 0 && !found.has(node.id);
    const fileLabelled = files <= LABELLED_FILES || view.k >= 2 || near?.has(node.id) === true;
    const labelled = node.kind === 'file' ? fileLabelled || found.has(node.id) : node.kind !== 'more';
    const place = labelPlace(node, node.kind !== 'project' && (node.kind === 'file' || inner >= RADIAL_FROM));
    const classes = [
      'work-node',
      node.kind,
      node.guessed ? 'guessed' : '',
      node.kind === 'feature' ? (paint.get(node.id) ?? '') : '',
      out ? 'dim' : '',
      selected === node.id ? 'selected' : '',
      found.has(node.id) ? 'found' : '',
      updated === node.id ? 'updated' : '',
    ];
    return h(
      'g',
      {
        key: node.id,
        className: classes.filter((c) => c !== '').join(' '),
        style: { transform: `translate(${node.x}px, ${node.y}px)` },
        role: 'button',
        tabIndex: node.id === tabStop ? 0 : -1,
        'data-node': node.id,
        'aria-label': messages.work.nodeLabel(node.kind, name, node.count, node.unit, node.guessed),
        'aria-pressed': selected === node.id,
        onClick: () => {
          if (!dragged.current) {
            onSelect(node.id);
          }
        },
        onPointerEnter: () => setHovered(node.id),
        onPointerLeave: () => setHovered(undefined),
        onFocus: () => setFocused(node.id),
        onBlur: () => setFocused(undefined),
      },
      h('title', null, node.kind === 'file' ? node.label : name),
      h('circle', { className: 'hit', r: Math.max(node.r + 4, 10) }),
      selected === node.id || found.has(node.id) ? h('circle', { className: 'halo', r: node.r + 6 }) : null,
      h('circle', { className: 'dot', r: node.r }),
      updated === node.id ? h('circle', { className: 'ring', r: node.r + 6 }) : null,
      updated === node.id
        ? h('text', { className: 'work-text badge', y: -(node.r + 12) }, messages.work.updated)
        : null,
      node.guessed
        ? h(
            'text',
            { className: 'work-text mark', 'aria-hidden': true, dy: '0.36em', fontSize: node.r * 1.5 },
            '?',
          )
        : null,
      node.kind === 'more'
        ? h('text', { className: 'work-text count', 'aria-hidden': true, y: node.r + 12 }, `+${node.count}`)
        : null,
      labelled
        ? h(
            'text',
            {
              className: 'work-text label',
              'aria-hidden': true,
              x: place.x,
              y: place.y,
              dy: place.y === 0 ? '0.34em' : undefined,
              textAnchor: place.anchor,
              transform: place.rotate === 0 ? undefined : `rotate(${place.rotate})`,
            },
            shortName(node, project),
          )
        : null,
    );
  };

  const button = (label: string, sign: string, act: () => void): ReactElement =>
    h(
      'button',
      { type: 'button', className: 'work-zoom-button', 'aria-label': label, title: label, onClick: act },
      sign,
    );

  const arcOut = (id: string): boolean =>
    near !== undefined ? !near.has(id) : found.size > 0 && !found.has(id);
  const arcNodes = arcs.map((arc) => {
    const node = byId.get(arc.id);
    const name = node === undefined ? arc.id : nodeName(node, project);
    return h(
      'path',
      {
        key: `arc:${arc.id}`,
        className: [
          'work-arc',
          paint.get(arc.id) ?? '',
          node?.guessed === true ? 'guessed' : '',
          arcOut(arc.id) ? 'dim' : '',
          selected === arc.id ? 'selected' : '',
        ]
          .filter((c) => c !== '')
          .join(' '),
        d: arcPath(ARC_RADIUS, arc.start, arc.end),
        fill: 'none',
        'data-arc': arc.id,
        onClick: () => {
          if (!dragged.current) {
            onSelect(arc.id);
          }
        },
        onPointerEnter: () => setHovered(arc.id),
        onPointerLeave: () => setHovered(undefined),
      },
      h('title', null, messages.work.arcTitle(name, props.files.get(arc.id) ?? 0)),
    );
  });

  return h(
    'div',
    { className: 'work-canvas', onKeyDown },
    h(
      'svg',
      {
        ref: svg,
        viewBox: `${-HALF} ${-HALF} ${HALF * 2} ${HALF * 2}`,
        role: 'group',
        'aria-label': messages.work.canvasLabel(project),
        tabIndex: -1,
        onPointerDown,
        onPointerMove,
        onPointerUp,
        onPointerCancel: onPointerUp,
      },
      h(
        'g',
        { className: 'work-world', transform: `translate(${view.x} ${view.y}) scale(${view.k})` },
        wedge === undefined ? null : h('path', { className: 'work-wedge', d: wedge, 'aria-hidden': true }),
        h('g', { 'aria-hidden': true }, ...arcNodes),
        h('g', { 'aria-hidden': true }, ...links.map(line)),
        ...shown.map(draw),
      ),
    ),
    h(WorkLegend, { colour }),
    h(
      'div',
      { className: 'work-zoom', role: 'group', 'aria-label': messages.work.zoomBar },
      h(
        'span',
        { className: 'work-zoom-value', 'aria-label': messages.work.zoomLabel },
        messages.work.zoomValue(Math.round(view.k * 100)),
      ),
      button(messages.work.zoomIn, '+', () => setView((now) => zoomAt(now, ZOOM_STEP))),
      button(messages.work.zoomOut, '−', () => setView((now) => zoomAt(now, 1 / ZOOM_STEP))),
      button(messages.work.turnLeft, '↺', () => turnBy(-1)),
      button(messages.work.turnRight, '↻', () => turnBy(1)),
      button(messages.work.zoomReset, '⤢', home),
    ),
  );
}

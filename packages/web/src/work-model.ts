/**
 * The pure part of the Graph screen (specs/work-graph-web): what is next to what, what a search finds, and where the
 * picture is zoomed to. The layout itself is `layoutWorkGraph` of @indaba/core.
 */
import type { WorkGraphSummary, WorkLayout, WorkLayoutNode, WorkRuleName } from '@indaba/core';

/** Half the side of the square the picture is drawn in; the layout stays within 500 and the rest is for names. */
export const HALF = 570;

export const MIN_SCALE = 0.5;
export const MAX_SCALE = 8;
export const ZOOM_STEP = 1.3;
export const PAN_STEP = 60;

/** Where the picture is: a scale, and the shift of its centre in the units of the drawing. */
export interface View {
  readonly k: number;
  readonly x: number;
  readonly y: number;
}

export const HOME: View = { k: 1, x: 0, y: 0 };

/** Zooms by a factor keeping the point (px, py) of the drawing where it is; the centre when none is given. */
export function zoomAt(view: View, factor: number, px = 0, py = 0): View {
  const k = Math.min(MAX_SCALE, Math.max(MIN_SCALE, view.k * factor));
  const ratio = k / view.k;
  return { k, x: px - (px - view.x) * ratio, y: py - (py - view.y) * ratio };
}

export function panBy(view: View, dx: number, dy: number): View {
  return { k: view.k, x: view.x + dx, y: view.y + dy };
}

/** The ids of a node and of every node a link joins it to. */
export function neighbourhood(layout: WorkLayout, id: string): ReadonlySet<string> {
  const near = new Set([id]);
  for (const link of layout.links) {
    if (link.from === id) {
      near.add(link.to);
    }
    if (link.to === id) {
      near.add(link.from);
    }
  }
  return near;
}

/** The layout draws the commits no rule assigned as a group of their own, not as a feature. */
export const featureId = (name: string): string =>
  name === 'unsorted' ? 'group:unsorted' : `feature:${name}`;
export const fileId = (path: string): string => `file:${path}`;

export interface Match {
  readonly id: string;
  readonly label: string;
}

/** The features and files whose name holds the text, features first, whether or not they are drawn. */
export function search(summary: WorkGraphSummary, text: string): readonly Match[] {
  const wanted = text.trim().toLowerCase();
  if (wanted === '') {
    return [];
  }
  const holds = (name: string): boolean => name.toLowerCase().includes(wanted);
  return [
    ...summary.features.filter((f) => holds(f.name)).map((f) => ({ id: featureId(f.name), label: f.name })),
    ...summary.files.filter((f) => holds(f.path)).map((f) => ({ id: fileId(f.path), label: f.path })),
  ];
}

/** A trailer, a choice and a release tag record a membership; other rules guess, and `unsorted` is no rule at all. */
export function ruleKind(rule: WorkRuleName): 'recorded' | 'guessed' | 'none' {
  if (rule === 'trailer' || rule === 'chosen' || rule === 'release') {
    return 'recorded';
  }
  return rule === 'unsorted' ? 'none' : 'guessed';
}

/** Cuts the middle of a long name: its two ends are what tell names apart. */
export function shorten(text: string, max: number): string {
  if (text.length <= max) {
    return text;
  }
  const head = Math.ceil((max - 1) / 2);
  return `${text.slice(0, head)}…${text.slice(text.length - (max - 1 - head))}`;
}

export const baseName = (path: string): string => path.slice(path.lastIndexOf('/') + 1);

export interface LabelPlace {
  readonly x: number;
  readonly y: number;
  readonly anchor: 'start' | 'middle' | 'end';
  readonly rotate: number;
}

/** Where a node's name goes: under it, or along the line from the centre outwards when the ring is crowded. */
export function labelPlace(node: WorkLayoutNode, radial: boolean): LabelPlace {
  if (!radial || (node.x === 0 && node.y === 0)) {
    return { x: 0, y: node.r + 16, anchor: 'middle', rotate: 0 };
  }
  const angle = (Math.atan2(node.y, node.x) * 180) / Math.PI;
  const left = Math.abs(angle) > 90;
  return {
    x: left ? -(node.r + 9) : node.r + 9,
    y: 0,
    anchor: left ? 'end' : 'start',
    rotate: Math.round((left ? angle + 180 : angle) * 100) / 100,
  };
}

/** A day as the list and the details show it, from seconds since the epoch. */
export function dayOf(seconds: number): string {
  const date = new Date(seconds * 1000);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString().slice(0, 10);
}

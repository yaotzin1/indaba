/**
 * The pure part of the Graph screen (specs/work-graph-web): what is next to what, what a search finds, and where the
 * picture is zoomed to. The layout itself is `layoutWorkGraph` of @indaba/core.
 */
import {
  labelPlacement,
  type WorkGraphSummary,
  type WorkLayout,
  type WorkLayoutNode,
  type WorkRuleName,
  type WorkSettings,
} from '@indaba/core';

/** The periods a person can choose (specs/work-graph-feature-rules, AC-18), in the order they are offered. */
export const PERIODS = ['all', '7', '30', '90', 'year', 'custom'] as const;
export type PeriodChoice = (typeof PERIODS)[number];

export interface Period {
  readonly choice: PeriodChoice;
  /** The two days of `custom`, as a date input holds them. */
  readonly from: string;
  readonly to: string;
}

export const ALL_TIME: Period = { choice: 'all', from: '', to: '' };

export interface Span {
  readonly since: string;
  readonly until: string;
}

const DAY_MS = 86_400_000;
const DAYS: Readonly<Record<'7' | '30' | '90' | 'year', number>> = { '7': 7, '30': 30, '90': 90, year: 365 };

/** The day `back` days before `now`, in UTC as git times are read. */
const dayBefore = (now: number, back: number): string =>
  new Date(now - back * DAY_MS).toISOString().slice(0, 10);

/** The period as the person chose it, with the last 30 days filled in when they first ask for two dates. */
export function choosePeriod(period: Period, choice: PeriodChoice, now: number): Period {
  if (choice !== 'custom' || period.from !== '' || period.to !== '') {
    return { ...period, choice };
  }
  return { choice, from: dayBefore(now, 29), to: dayBefore(now, 0) };
}

/**
 * The days to ask for, both included: `all` for the whole history, and `invalid` when two dates are incomplete or in
 * the wrong order.
 */
export function spanOf(period: Period, now: number): Span | 'all' | 'invalid' {
  const { choice, from, to } = period;
  if (choice === 'all') {
    return 'all';
  }
  if (choice === 'custom') {
    return from === '' || to === '' || from > to ? 'invalid' : { since: from, until: to };
  }
  return { since: dayBefore(now, DAYS[choice] - 1), until: dayBefore(now, 0) };
}

/**
 * The summary with a feature for every name a person gave that holds no commit here, so that a feature made by hand is
 * always drawn (AC-17). They go last, so the indices of `touches` stay.
 */
export function withHandMade(summary: WorkGraphSummary, settings: WorkSettings): WorkGraphSummary {
  if (summary.grouping.mode === 'releases') {
    return summary;
  }
  const known = new Set(summary.features.map((feature) => feature.name));
  const missing = [...new Set(settings.assignments.map((a) => a.feature))].filter((name) => !known.has(name));
  if (missing.length === 0) {
    return summary;
  }
  const empty = { commits: 0, fileCount: 0, firstTime: 0, lastTime: 0, rules: {} };
  return { ...summary, features: [...summary.features, ...missing.map((name) => ({ name, ...empty }))] };
}

/** How many commits and files a feature gained between two readings; negative when it lost some. */
export function movedBetween(
  before: WorkGraphSummary,
  after: WorkGraphSummary,
  feature: string,
): { readonly commits: number; readonly files: number } {
  const of = (summary: WorkGraphSummary) => summary.features.find((f) => f.name === feature);
  /** How many commits of the feature changed each of its files. */
  const touched = (summary: WorkGraphSummary): ReadonlyMap<string, number> => {
    const at = summary.features.findIndex((f) => f.name === feature);
    return new Map(
      summary.files.flatMap((file) =>
        file.touches.filter(([owner]) => owner === at).map(([, commits]) => [file.path, commits] as const),
      ),
    );
  };
  const was = touched(before);
  const is = touched(after);
  // A file the feature already held still moved when more of its commits are counted there now.
  const more = (a: ReadonlyMap<string, number>, b: ReadonlyMap<string, number>): number =>
    [...a].filter(([path, commits]) => commits > (b.get(path) ?? 0)).length;
  return {
    commits: (of(after)?.commits ?? 0) - (of(before)?.commits ?? 0),
    files: more(is, was) - more(was, is),
  };
}

/** Half the side of the square the picture is drawn in; the layout stays within 500 and the rest is for names. */
export const HALF = 570;

export const MIN_SCALE = 0.5;
export const MAX_SCALE = 8;
export const ZOOM_STEP = 1.3;
export const PAN_STEP = 60;
/** How far one key press, one wheel notch or one button turns the wheel, in degrees. */
export const TURN_STEP = 15;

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

const hundredths = (value: number): number => Math.round(value * 100) / 100;

/** The picture turned around its centre, clockwise by `degrees`; links follow, as they name their nodes. */
export function turnLayout(layout: WorkLayout, degrees: number): WorkLayout {
  if (degrees % 360 === 0) {
    return layout;
  }
  const radians = (degrees * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  return {
    ...layout,
    nodes: layout.nodes.map((node) => ({
      ...node,
      x: hundredths(node.x * cos - node.y * sin),
      y: hundredths(node.x * sin + node.y * cos),
    })),
  };
}

/**
 * The turn that brings a node (at its unturned place) to where the person is looking: towards the middle of what is on
 * screen, or to the right of the centre, where names read level, when the centre itself is in the middle.
 */
export function turnTowards(view: View, node: { readonly x: number; readonly y: number }): number {
  const seen = { x: -view.x / view.k, y: -view.y / view.k };
  const target = Math.hypot(seen.x, seen.y) < 1 ? 0 : Math.atan2(seen.y, seen.x);
  return hundredths(((target - Math.atan2(node.y, node.x)) * 180) / Math.PI);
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
  const angle = Math.atan2(node.y, node.x);
  const placed = labelPlacement(angle);
  const turned = placed.rotateDegrees !== 0;
  return {
    x: turned ? -(node.r + 9) : node.r + 9,
    y: 0,
    anchor: placed.anchor,
    rotate: Math.round(((angle * 180) / Math.PI + placed.rotateDegrees) * 100) / 100,
  };
}

/** A day as the list and the details show it, from seconds since the epoch. */
export function dayOf(seconds: number): string {
  const date = new Date(seconds * 1000);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString().slice(0, 10);
}

/** From this zoom on, the files of every feature are drawn one by one (a design value, specs/work-graph-screen-redesign C-04). */
export const FILE_ZOOM = 1.6;
/** The opacity of what a selection steps back (a design value, C-04). */
export const DIM_OPACITY = 0.45;

/** The five steps of the activity scale, from the fewest commits to the most. */
export type ActivityStep = 0 | 1 | 2 | 3 | 4;

/**
 * Each feature's step on a scale of five by its commits relative to the most active one. A feature without commits is
 * at the lowest step, and when all are equally active they share one step.
 */
export function activitySteps(counts: ReadonlyMap<string, number>): ReadonlyMap<string, ActivityStep> {
  const most = Math.max(0, ...counts.values());
  const steps = new Map<string, ActivityStep>();
  for (const [id, count] of counts) {
    const step = most <= 0 || count <= 0 ? 0 : Math.min(4, Math.floor((count / most) * 5));
    steps.set(id, step as ActivityStep);
  }
  return steps;
}

/** The package a path belongs to: `packages/<name>/...` is `<name>`, otherwise its first folder, or `(root)`. */
export function packageOf(path: string): string {
  const parts = path.split('/');
  if (parts.length < 2) {
    return '(root)';
  }
  const [first, second] = parts;
  return first === 'packages' && parts.length > 2 && second !== undefined ? second : (first ?? '(root)');
}

/** The package of each feature (by its id): the one that holds most of its files, the first by name on a tie. */
export function featurePackages(summary: WorkGraphSummary): ReadonlyMap<string, string> {
  const tallies = summary.features.map(() => new Map<string, number>());
  for (const file of summary.files) {
    const name = packageOf(file.path);
    for (const [owner] of file.touches) {
      const tally = tallies[owner];
      tally?.set(name, (tally.get(name) ?? 0) + 1);
    }
  }
  const result = new Map<string, string>();
  for (const [index, feature] of summary.features.entries()) {
    const best = [...(tallies[index] ?? [])].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0];
    if (best !== undefined) {
      result.set(featureId(feature.name), best[0]);
    }
  }
  return result;
}

/** The distinct packages of the features, in name order, which is also the order of their colours. */
export const packageNames = (packages: ReadonlyMap<string, string>): readonly string[] =>
  [...new Set(packages.values())].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

/** How many package colours there are before they repeat. */
export const PACKAGE_COLOURS = 8;

/** The colour mode of the picture, which a person chooses (specs/work-graph-screen-redesign AC-07). */
export type ColourMode = 'package' | 'activity' | 'recorded';
export const COLOUR_MODES: readonly ColourMode[] = ['package', 'activity', 'recorded'];

/**
 * The style class of each feature node and arc, by id, for a colour mode. Folded groups and files are not in it: they
 * are never coloured by a mode.
 */
export function paintOf(
  summary: WorkGraphSummary,
  mode: ColourMode,
  guessed: (featureName: string) => boolean,
): ReadonlyMap<string, string> {
  const paint = new Map<string, string>();
  if (mode === 'package') {
    const packages = featurePackages(summary);
    const names = packageNames(packages);
    for (const [id, name] of packages) {
      paint.set(id, `pkg-${names.indexOf(name) % PACKAGE_COLOURS}`);
    }
    return paint;
  }
  if (mode === 'activity') {
    const counts = new Map(summary.features.map((f) => [featureId(f.name), f.commits] as const));
    for (const [id, step] of activitySteps(counts)) {
      paint.set(id, `act-${step}`);
    }
    return paint;
  }
  for (const feature of summary.features) {
    paint.set(featureId(feature.name), guessed(feature.name) ? 'rec-guessed' : 'rec-recorded');
  }
  return paint;
}

/** Whether a feature's membership is a guess: all of its commits were put there by a rule that guesses. */
export function isGuessed(summary: WorkGraphSummary, name: string): boolean {
  const feature = summary.features.find((f) => f.name === name);
  const rules = Object.keys(feature?.rules ?? {}) as WorkRuleName[];
  return rules.length > 0 && rules.every((rule) => ruleKind(rule) !== 'recorded');
}

/**
 * The features each feature is changed together with, by id, with how many files tie them: two features are coupled
 * when files they hold often change in the same commits (the `with` partners of a file). The strongest few come first.
 */
export function coupledFeatures(
  summary: WorkGraphSummary,
  most = 5,
): ReadonlyMap<string, readonly (readonly [string, number])[]> {
  const ties = summary.features.map(() => new Map<number, number>());
  for (const file of summary.files) {
    for (const [partner] of file.with ?? []) {
      const other = summary.files[partner];
      if (other === undefined) {
        continue;
      }
      for (const [a] of file.touches) {
        for (const [b] of other.touches) {
          if (a !== b) {
            ties[a]?.set(b, (ties[a]?.get(b) ?? 0) + 1);
          }
        }
      }
    }
  }
  const result = new Map<string, readonly (readonly [string, number])[]>();
  for (const [index, feature] of summary.features.entries()) {
    const partners = [...(ties[index] ?? [])]
      .sort((a, b) => b[1] - a[1] || a[0] - b[0])
      .slice(0, most)
      .flatMap(([at, weight]) => {
        const name = summary.features[at]?.name;
        return name === undefined ? [] : [[featureId(name), weight] as const];
      });
    if (partners.length > 0) {
      result.set(featureId(feature.name), partners);
    }
  }
  return result;
}

/** The path of an arc of a circle of `radius` around the centre, from `start` to `end` radians. */
export function arcPath(radius: number, start: number, end: number): string {
  const round = (value: number): number => Math.round(value * 100) / 100;
  const point = (angle: number): string =>
    `${round(radius * Math.cos(angle))} ${round(radius * Math.sin(angle))}`;
  const large = end - start > Math.PI ? 1 : 0;
  return `M ${point(start)} A ${radius} ${radius} 0 ${large} 1 ${point(end)}`;
}

/** A pie slice from the centre to the arc, for the wedge of a selected feature. */
export function wedgePath(radius: number, start: number, end: number): string {
  return `M 0 0 L ${arcPath(radius, start, end).slice(2)} Z`;
}

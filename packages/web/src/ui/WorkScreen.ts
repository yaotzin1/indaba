import {
  layoutWorkGraph,
  type WorkGraphResponse,
  type WorkGraphSummary,
  type WorkSettings,
} from '@indaba/core';
import { createElement as h, type ReactElement, useEffect, useMemo, useRef, useState } from 'react';
import { ApiFailure, type Client, type Failure } from '../client.js';
import { messages } from '../messages.js';
import {
  ALL_TIME,
  coupledFeatures,
  featureId,
  featurePackages,
  isGuessed,
  movedBetween,
  type Period,
  packageNames,
  paintOf,
  type Span,
  search,
  spanOf,
  withHandMade,
} from '../work-model.js';
import { rulesMessages } from '../work-rules-messages.js';
import type { ColourMode } from '../work-view-settings.js';
import { readAllLines, readColourMode, saveAllLines, saveColourMode } from '../work-view-settings.js';
import type { Navigate } from './router.js';
import { WorkCanvas } from './WorkCanvas.js';
import { WorkDetails } from './WorkDetails.js';
import { WorkList } from './WorkList.js';
import { type PaneSide, readPaneSide, savePaneSide, WorkPane } from './WorkPane.js';

export interface WorkScreenProps {
  readonly client: Client;
  /** Index of the folder asked for, among the server's roots. */
  readonly root: number;
  readonly navigate: Navigate;
  readonly onFatal: (failure: Failure) => void;
  /** Asks again after a failure; the caller starts the screen afresh. */
  readonly onRetry: () => void;
}

/** The period the graph on screen was read with. */
interface Shown {
  readonly choice: Period['choice'];
  readonly span: Span | 'all';
}

const WHOLE: Shown = { choice: 'all', span: 'all' };

type Loaded =
  | { readonly state: 'loading' }
  | { readonly state: 'unavailable' }
  | { readonly state: 'failed'; readonly message: string }
  | { readonly state: 'loaded'; readonly response: WorkGraphResponse; readonly shown: Shown };

/** How many search results are offered as buttons; the picture and the list hold the rest. */
const OFFERED = 8;

/** What the last change did, and the feature to highlight for it. */
interface Effect {
  readonly id: number;
  readonly text: string;
  readonly feature?: string;
}

/** How a change of the grouping or the period is going. */
interface Change {
  readonly busy: boolean;
  readonly saving: boolean;
  readonly error?: string;
  readonly effect?: Effect | undefined;
}

const IDLE: Change = { busy: false, saving: false };

const keyOf = (a: { readonly kind: string; readonly target: string; readonly feature: string }): string =>
  JSON.stringify([a.kind, a.target, a.feature]);

/** The sentence about what saving these settings did, comparing the graph before and after (AC-17). */
function effectOf(
  before: WorkGraphResponse,
  after: WorkGraphResponse,
  next: WorkSettings,
  wholeHistory: boolean,
): Omit<Effect, 'id'> | undefined {
  const old = before.settings;
  const was = before.graph;
  const is = after.graph;
  if (was === undefined || is === undefined) {
    return undefined;
  }
  const { effect } = rulesMessages;
  if (old.grouping !== next.grouping || old.shared !== next.shared) {
    const unsorted = is.features.find((f) => f.name === 'unsorted');
    const features = is.features.length - (unsorted === undefined ? 0 : 1);
    return { text: effect.grouped(messages.work.modes[next.grouping], features, unsorted?.commits ?? 0) };
  }
  const had = new Set(old.assignments.map(keyOf));
  const added = next.assignments.find((a) => !had.has(keyOf(a)));
  if (added !== undefined) {
    const { feature } = added;
    const moved = movedBetween(was, is, feature);
    if (moved.commits > 0 || moved.files > 0) {
      const text = effect.moved(feature, Math.max(0, moved.commits), Math.max(0, moved.files));
      return { feature, text };
    }
    return { feature, text: wholeHistory ? effect.none(feature) : effect.noneInPeriod(feature) };
  }
  const kept = new Set(next.assignments.map(keyOf));
  const removed = old.assignments.find((a) => !kept.has(keyOf(a)));
  if (removed === undefined) {
    return undefined;
  }
  const moved = movedBetween(was, is, removed.feature);
  const target = removed.kind === 'commit' ? removed.target.slice(0, 7) : removed.target;
  return {
    text: effect.undone(target, removed.feature, Math.max(0, -moved.commits), Math.max(0, -moved.files)),
  };
}

const notice = (title: string, text: string, action?: ReactElement): ReactElement =>
  h('div', { className: 'panel empty' }, h('h3', null, title), h('p', null, text), action);

interface BoardProps {
  readonly response: WorkGraphResponse;
  readonly graph: WorkGraphSummary;
  readonly shown: Shown;
  readonly period: Period;
  readonly change: Change;
  readonly onPeriod: (period: Period) => void;
  readonly onChange: (settings: WorkSettings) => void;
  /** The choice of folder, when the server has several; it shares the row of the title. */
  readonly picker: ReactElement | null;
}

/** The summary strip, the toolbar, the picture or the list, and the one side pane. */
function Board(props: BoardProps): ReactElement {
  const { response, graph, shown, period, change } = props;
  const [open, setOpen] = useState<string | undefined>(undefined);
  const [focus, setFocus] = useState<string | undefined>(undefined);
  const [selected, setSelected] = useState<string | undefined>(undefined);
  const [query, setQuery] = useState('');
  const [asList, setAsList] = useState(false);
  const [side, setSide] = useState<PaneSide>(readPaneSide);
  const [hidden, setHidden] = useState(false);
  const [picking, setPicking] = useState(0);
  const [updated, setUpdated] = useState<string | undefined>(undefined);
  const [colour, setColour] = useState(readColourMode);
  const [allLines, setAllLines] = useState(readAllLines);
  const [dismissed, setDismissed] = useState(0);
  const [seen, setSeen] = useState(0);
  const { effect } = change;
  // A new effect leaves any narrow view, so that what changed can be seen.
  if (effect !== undefined && effect.id !== seen) {
    setSeen(effect.id);
    setUpdated(effect.feature);
    if (effect.feature !== undefined) {
      setFocus(undefined);
      setSelected(undefined);
    }
  }
  const summary = useMemo(() => withHandMade(graph, response.settings), [graph, response.settings]);
  const layout = useMemo(
    () =>
      layoutWorkGraph(summary, {
        ...(open === undefined ? {} : { open }),
        ...(focus === undefined ? {} : { focus }),
      }),
    [summary, open, focus],
  );
  const matches = useMemo(() => search(summary, query), [summary, query]);
  const found = useMemo(() => new Set(matches.map((match) => match.id)), [matches]);
  const paint = useMemo(
    () => paintOf(summary, colour, (name) => isGuessed(summary, name)),
    [summary, colour],
  );
  const fileCounts = useMemo(
    () => new Map(summary.features.map((feature) => [featureId(feature.name), feature.fileCount] as const)),
    [summary],
  );
  const coupled = useMemo(() => coupledFeatures(summary), [summary]);
  const packages = useMemo(() => packageNames(featurePackages(summary)).length, [summary]);
  const node = layout.nodes.find((n) => n.id === selected);
  const onInnerRing =
    node !== undefined &&
    (node.kind === 'group' || node.kind === 'feature') &&
    Math.hypot(node.x, node.y) < 300;
  const canOpen = focus === undefined && selected !== undefined && (open === selected || onInnerRing);
  const select = (id: string | undefined): void => {
    setSelected(id);
    if (id !== undefined && id !== (updated === undefined ? undefined : featureId(updated))) {
      setUpdated(undefined);
    }
  };
  // A match that is not drawn is brought to the centre, where it can be seen.
  const pick = (id: string): void => {
    select(id);
    if (!layout.nodes.some((n) => n.id === id)) {
      setFocus(id);
    }
  };
  const empty = graph.commitCount === 0;
  const { folded } = layout;
  const { span } = shown;

  const status =
    span === 'all'
      ? messages.work.showingAll(graph.commitCount, graph.files.length)
      : messages.work.showingPeriod(
          messages.work.periods[shown.choice],
          span.since,
          span.until,
          graph.commitCount,
          graph.files.length,
        );
  const { pills } = messages.work;
  const pill = (text: string, title: string): ReactElement =>
    h('li', { key: title, className: 'work-count', title }, text);

  // The title, the counts, the search and the list switch share one row.
  const toolbar = h(
    'div',
    { className: 'work-toolbar work-bar' },
    h('h2', null, messages.work.title),
    h(
      'ul',
      { className: 'work-counts', 'aria-label': status },
      pill(pills.commits(graph.commitCount), pills.commitsTitle),
      pill(pills.files(graph.files.length), pills.filesTitle),
      pill(pills.packages(packages), pills.packagesTitle),
    ),
    h('span', { className: 'work-bar-fill' }),
    props.picker,
    hidden ? h('button', { type: 'button', onClick: () => setHidden(false) }, messages.work.showPane) : null,
    h(
      'label',
      { className: 'work-search' },
      h('span', { className: 'visually-hidden' }, messages.work.search),
      h('input', {
        className: 'work-input',
        type: 'search',
        value: query,
        placeholder: messages.work.search,
        onChange: (event: { readonly target: { readonly value: string } }) => setQuery(event.target.value),
      }),
    ),
    focus === undefined
      ? null
      : h('button', { type: 'button', onClick: () => setFocus(undefined) }, messages.work.overview),
    h(
      'button',
      { type: 'button', 'aria-pressed': asList, onClick: () => setAsList(!asList) },
      asList ? messages.work.showPicture : messages.work.showList,
    ),
  );

  const matchRow =
    query.trim() === '' || asList
      ? null
      : h(
          'div',
          { className: 'work-matches' },
          h('span', { role: 'status', className: 'muted' }, messages.work.matches(matches.length)),
          ...matches
            .slice(0, OFFERED)
            .map((match) =>
              h(
                'button',
                { key: match.id, type: 'button', className: 'work-match', onClick: () => pick(match.id) },
                match.label,
              ),
            ),
        );

  let view: ReactElement;
  if (empty) {
    view =
      span === 'all'
        ? notice(messages.work.empty, messages.work.emptyBody)
        : notice(
            messages.work.emptyPeriod,
            messages.work.emptyPeriodBody(span.since, span.until),
            h('button', { type: 'button', onClick: () => props.onPeriod(ALL_TIME) }, messages.work.showAll),
          );
  } else if (asList) {
    view = h(WorkList, { summary, query, updated });
  } else {
    view = h(
      'div',
      { className: 'panel work-stage' },
      h(WorkCanvas, {
        key: graph.head,
        layout,
        project: summary.project,
        selected,
        found,
        focus,
        open,
        colour,
        paint,
        files: fileCounts,
        coupled,
        allLines,
        updated: updated === undefined ? undefined : featureId(updated),
        onSelect: select,
      }),
      folded.features + folded.files + folded.shared === 0
        ? null
        : h('p', { className: 'muted work-folded' }, messages.work.folded(folded)),
    );
  }

  const inspected =
    selected === undefined || asList || empty
      ? null
      : h(WorkDetails, {
          summary,
          id: selected,
          node,
          coupled,
          drawn: new Set(layout.nodes.map((n) => n.id)),
          open,
          focus,
          canOpen,
          onSelect: pick,
          onOpen: setOpen,
          onFocus: setFocus,
          onClose: () => setSelected(undefined),
          onPickUnsorted: hidden ? undefined : () => setPicking(picking + 1),
          onShowPane: hidden ? () => setHidden(false) : undefined,
        });

  let aside: ReactElement | null = null;
  if (!hidden) {
    aside = h(WorkPane, {
      key: 'pane',
      summary,
      settings: response.settings,
      side,
      busy: change.busy,
      saving: change.saving,
      period,
      effect: effect !== undefined && effect.id !== dismissed ? effect.text : undefined,
      inspected,
      status,
      colour,
      allLines,
      onColour: (next: ColourMode) => {
        setColour(next);
        saveColourMode(next);
      },
      onAllLines: (next: boolean) => {
        setAllLines(next);
        saveAllLines(next);
      },
      pickUnsorted: picking,
      onPeriod: props.onPeriod,
      onChange: props.onChange,
      onSide: (next: PaneSide) => {
        setSide(next);
        savePaneSide(next);
      },
      onHide: () => setHidden(true),
      onDismiss: () => {
        setDismissed(effect?.id ?? 0);
        setUpdated(undefined);
      },
    });
  } else if (inspected !== null) {
    aside = h('div', { key: 'card', className: 'panel work-pane' }, inspected);
  }
  const main = h('div', { key: 'main', className: 'work-main' }, view);
  const classes = ['work-layout', side, aside === null ? 'alone' : ''].filter((c) => c !== '').join(' ');

  return h(
    'div',
    null,
    toolbar,
    response.settingsState === 'unreadable' ? h('p', { className: 'note' }, messages.work.unreadable) : null,
    response.settingsState === 'unsaved' ? h('p', { className: 'note' }, messages.work.unsaved) : null,
    change.busy ? h('p', { role: 'status', className: 'muted' }, messages.work.saving) : null,
    change.error === undefined ? null : h('p', { role: 'alert', className: 'note' }, change.error),
    matchRow,
    h('div', { className: classes }, ...(side === 'left' ? [aside, main] : [main, aside])),
  );
}

interface ContentProps {
  readonly loaded: Loaded;
  readonly period: Period;
  readonly change: Change;
  readonly onRetry: () => void;
  readonly onPeriod: (period: Period) => void;
  readonly onChange: (settings: WorkSettings) => void;
  readonly picker: ReactElement | null;
}

function contentOf(props: ContentProps): ReactElement {
  const { loaded, onRetry } = props;
  if (loaded.state === 'loading') {
    return h('p', { role: 'status' }, messages.work.loading);
  }
  if (loaded.state === 'unavailable') {
    return notice(messages.work.unavailable, messages.work.unavailableNext);
  }
  if (loaded.state === 'failed') {
    const retry = h('button', { type: 'button', onClick: onRetry }, messages.work.retry);
    return notice(messages.work.failed, loaded.message, retry);
  }
  const { response, shown } = loaded;
  if (response.state === 'not_git_repository') {
    return notice(messages.work.notGit, messages.work.notGitBody);
  }
  const graph = response.graph;
  if (graph === undefined) {
    return notice(messages.work.empty, messages.work.emptyBody);
  }
  return h(
    'div',
    null,
    graph.shallow ? h('p', { className: 'note' }, messages.work.shallow) : null,
    graph.stoppedAt === null ? null : h('p', { className: 'note' }, messages.work.stopped),
    h(Board, {
      key: response.root,
      response,
      graph,
      shown,
      period: props.period,
      change: props.change,
      onPeriod: props.onPeriod,
      onChange: props.onChange,
      picker: props.picker,
    }),
  );
}

/** The work graph of a project: its features and the files each changed, as a picture or a list. */
export function WorkScreen(props: WorkScreenProps): ReactElement {
  const { client, root, navigate, onFatal, onRetry } = props;
  const [loaded, setLoaded] = useState<Loaded>({ state: 'loading' });
  const [period, setPeriod] = useState<Period>(ALL_TIME);
  const [change, setChange] = useState<Change>(IDLE);
  // Counts the requests made and the folders left, so that an answer that is no longer wanted is dropped.
  const latest = useRef(0);
  const effects = useRef(0);

  useEffect(() => {
    let current = true;
    setChange(IDLE);
    setPeriod(ALL_TIME);
    client.workGraph(root).then(
      (response) => {
        if (!current) {
          return;
        }
        // A folder number this server does not have answers like a missing resource: ask for the first one.
        if (response === undefined && root !== 0) {
          navigate({ name: 'graph', root: 0 });
        } else {
          setLoaded(
            response === undefined ? { state: 'unavailable' } : { state: 'loaded', response, shown: WHOLE },
          );
        }
      },
      (error: unknown) => {
        if (!current) {
          return;
        }
        const failure = error instanceof ApiFailure ? error.failure : undefined;
        if (failure?.kind === 'unauthorized' || failure?.kind === 'unreachable') {
          onFatal(failure);
          return;
        }
        const message =
          failure !== undefined && 'message' in failure ? failure.message : messages.work.failedBody;
        setLoaded({ state: 'failed', message });
      },
    );
    return () => {
      current = false;
      latest.current += 1;
    };
  }, [client, root, onFatal, navigate]);

  /** Reads the graph again, after saving settings when some are given. The old picture stays until it arrives. */
  const read = async (shown: Shown, settings?: WorkSettings): Promise<void> => {
    if (loaded.state !== 'loaded') {
      return;
    }
    const before = loaded.response;
    latest.current += 1;
    const asked = latest.current;
    setChange((now) => ({ busy: true, saving: settings !== undefined, effect: now.effect }));
    try {
      if (settings !== undefined) {
        await client.saveWorkSettings(before.root, settings);
      }
      const response = await (shown.span === 'all'
        ? client.workGraph(before.root)
        : client.workGraph(before.root, shown.span));
      if (asked !== latest.current) {
        return;
      }
      if (response === undefined) {
        setChange({ ...IDLE, error: messages.work.changeFailed });
        return;
      }
      setLoaded({ state: 'loaded', response, shown });
      const said =
        settings === undefined ? undefined : effectOf(before, response, settings, shown.span === 'all');
      if (said === undefined) {
        setChange(IDLE);
        return;
      }
      effects.current += 1;
      setChange({ ...IDLE, effect: { id: effects.current, ...said } });
    } catch (error) {
      if (asked !== latest.current) {
        return;
      }
      const failure = error instanceof ApiFailure ? error.failure : undefined;
      if (failure?.kind === 'unauthorized' || failure?.kind === 'unreachable') {
        onFatal(failure);
        return;
      }
      setChange({ ...IDLE, error: messages.work.changeFailed });
    }
  };

  const onPeriod = (next: Period): void => {
    setPeriod(next);
    const span = spanOf(next, Date.now());
    if (span !== 'invalid') {
      void read({ choice: next.choice, span });
    }
  };
  const onChange = (settings: WorkSettings): void => {
    if (loaded.state === 'loaded') {
      void read(loaded.shown, settings);
    }
  };

  const response = loaded.state === 'loaded' ? loaded.response : undefined;
  const picker =
    response === undefined || response.roots.length < 2
      ? null
      : h(
          'label',
          { className: 'work-root' },
          messages.work.folder,
          h(
            'select',
            {
              className: 'work-input',
              value: response.root,
              onChange: (event: { readonly target: { readonly value: string } }) =>
                navigate({ name: 'graph', root: Number(event.target.value) }),
            },
            ...response.roots.map((name, index) =>
              h('option', { key: `${index}:${name}`, value: index }, name),
            ),
          ),
        );

  // Once the graph is loaded its own row carries the title and the folder; before that, this row stands alone.
  const head =
    loaded.state === 'loaded' &&
    loaded.response.graph !== undefined &&
    loaded.response.state !== 'not_git_repository'
      ? null
      : h('div', { className: 'work-head' }, h('h2', null, messages.work.title), picker);
  return h(
    'div',
    { className: 'work' },
    head,
    contentOf({ loaded, period, change, onRetry, onPeriod, onChange, picker }),
  );
}

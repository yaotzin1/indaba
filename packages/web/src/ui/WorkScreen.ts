import {
  layoutWorkGraph,
  type WorkGraphResponse,
  type WorkGraphSummary,
  type WorkSettings,
} from '@indaba/core';
import { createElement as h, type ReactElement, useEffect, useMemo, useRef, useState } from 'react';
import { ApiFailure, type Client, type Failure } from '../client.js';
import { messages } from '../messages.js';
import { search } from '../work-model.js';
import { rulesMessages } from '../work-rules-messages.js';
import type { Navigate } from './router.js';
import { WorkCanvas } from './WorkCanvas.js';
import { WorkDetails } from './WorkDetails.js';
import { WorkGroupingPanel } from './WorkGroupingPanel.js';
import { WorkList } from './WorkList.js';
import { WorkRules } from './WorkRules.js';

export interface WorkScreenProps {
  readonly client: Client;
  /** Index of the folder asked for, among the server's roots. */
  readonly root: number;
  readonly navigate: Navigate;
  readonly onFatal: (failure: Failure) => void;
  /** Asks again after a failure; the caller starts the screen afresh. */
  readonly onRetry: () => void;
}

type Loaded =
  | { readonly state: 'loading' }
  | { readonly state: 'unavailable' }
  | { readonly state: 'failed'; readonly message: string }
  | { readonly state: 'loaded'; readonly response: WorkGraphResponse };

/** How many search results are offered as buttons; the picture and the list hold the rest. */
const OFFERED = 8;

function legendMark(kind: string): ReactElement {
  if (kind.startsWith('link ')) {
    return h('line', { className: `work-link ${kind.slice('link '.length)}`, x1: -9, y1: 0, x2: 9, y2: 0 });
  }
  return h(
    'g',
    { className: `work-node ${kind}` },
    h('circle', { className: 'dot', r: kind === 'file' ? 4 : 7 }),
    kind.endsWith('guessed')
      ? h('text', { className: 'work-text mark', dy: '0.36em', fontSize: 11 }, '?')
      : null,
  );
}

function Legend(): ReactElement {
  const { legend } = messages.work;
  const item = (kind: string, text: string): ReactElement =>
    h(
      'li',
      { key: kind, className: 'work-key' },
      h('svg', { viewBox: '-10 -10 20 20', width: 18, height: 18, 'aria-hidden': true }, legendMark(kind)),
      text,
    );
  return h(
    'div',
    { className: 'work-legend' },
    h(
      'ul',
      { className: 'work-keylist', 'aria-label': legend.label },
      item('feature', legend.recorded),
      item('feature guessed', legend.guessed),
      item('file', legend.file),
      item('group', legend.group),
      item('link secondary', legend.secondary),
      item('link cochange', legend.cochange),
    ),
    h('p', { className: 'muted work-note' }, legend.size),
  );
}

function Picture(props: { readonly summary: WorkGraphSummary }): ReactElement {
  const { summary } = props;
  const [open, setOpen] = useState<string | undefined>(undefined);
  const [focus, setFocus] = useState<string | undefined>(undefined);
  const [selected, setSelected] = useState<string | undefined>(undefined);
  const [query, setQuery] = useState('');
  const [asList, setAsList] = useState(false);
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
  const node = layout.nodes.find((n) => n.id === selected);
  const onInnerRing =
    node !== undefined &&
    (node.kind === 'group' || node.kind === 'feature') &&
    Math.hypot(node.x, node.y) < 300;
  const canOpen = focus === undefined && selected !== undefined && (open === selected || onInnerRing);
  // A match that is not drawn is brought to the centre, where it can be seen.
  const pick = (id: string): void => {
    setSelected(id);
    if (!layout.nodes.some((n) => n.id === id)) {
      setFocus(id);
    }
  };
  const { folded } = layout;

  const toolbar = h(
    'div',
    { className: 'work-toolbar' },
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

  return h(
    'div',
    null,
    toolbar,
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
        ),
    asList
      ? h(WorkList, { summary, query })
      : h(
          'div',
          { className: 'work-layout' },
          h(
            'div',
            { className: 'panel work-stage' },
            h(WorkCanvas, {
              layout,
              project: summary.project,
              selected,
              found,
              focus,
              onSelect: setSelected,
            }),
            folded.features + folded.files + folded.shared === 0
              ? null
              : h('p', { className: 'muted work-folded' }, messages.work.folded(folded)),
            h(Legend),
          ),
          h(WorkDetails, {
            summary,
            id: selected,
            node,
            drawn: new Set(layout.nodes.map((n) => n.id)),
            open,
            focus,
            canOpen,
            onSelect: pick,
            onOpen: setOpen,
            onFocus: setFocus,
            onClose: () => setSelected(undefined),
          }),
        ),
  );
}

const notice = (title: string, text: string, action?: ReactElement): ReactElement =>
  h('div', { className: 'panel empty' }, h('h3', null, title), h('p', null, text), action);

/** How a change of the grouping is going. */
interface Change {
  readonly busy: boolean;
  readonly error?: string;
}

const IDLE: Change = { busy: false };

/** The grouping line and the two panels that change the grouping. */
function Grouping(props: {
  readonly summary: WorkGraphSummary;
  readonly response: WorkGraphResponse;
  readonly change: Change;
  readonly onChange: (settings: WorkSettings) => void;
}): ReactElement {
  const { summary, response, change, onChange } = props;
  const shared = { settings: response.settings, busy: change.busy, onChange };
  const panel = (title: string, content: ReactElement): ReactElement =>
    h('details', { className: 'panel work-settings' }, h('summary', null, title), content);
  const note = (text: string): ReactElement => h('p', { className: 'note' }, text);
  return h(
    'div',
    null,
    h('p', { className: 'muted work-grouping' }, messages.work.grouping(summary.grouping)),
    response.settingsState === 'unreadable' ? note(messages.work.unreadable) : null,
    response.settingsState === 'unsaved' ? note(messages.work.unsaved) : null,
    change.busy ? h('p', { role: 'status', className: 'muted' }, messages.work.saving) : null,
    change.error === undefined ? null : h('p', { role: 'alert', className: 'note' }, change.error),
    panel(messages.work.panelTitle, h(WorkGroupingPanel, { grouping: summary.grouping, ...shared })),
    panel(rulesMessages.title, h(WorkRules, { summary, ...shared })),
  );
}

function contentOf(
  loaded: Loaded,
  onRetry: () => void,
  change: Change,
  onChange: (response: WorkGraphResponse, settings: WorkSettings) => void,
): ReactElement {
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
  const { response } = loaded;
  if (response.state === 'not_git_repository') {
    return notice(messages.work.notGit, messages.work.notGitBody);
  }
  const graph = response.graph;
  if (graph === undefined) {
    return notice(messages.work.empty, messages.work.emptyBody);
  }
  const grouping = h(Grouping, {
    key: response.root,
    summary: graph,
    response,
    change,
    onChange: (settings: WorkSettings) => onChange(response, settings),
  });
  if (graph.commitCount === 0) {
    return h('div', null, grouping, notice(messages.work.empty, messages.work.emptyBody));
  }
  return h(
    'div',
    null,
    graph.shallow ? h('p', { className: 'note' }, messages.work.shallow) : null,
    graph.stoppedAt === null ? null : h('p', { className: 'note' }, messages.work.stopped),
    grouping,
    h(Picture, { key: `${response.root}:${graph.head}`, summary: graph }),
  );
}

/** The work graph of a project: its features and the files each changed, as a picture or a list. */
export function WorkScreen(props: WorkScreenProps): ReactElement {
  const { client, root, navigate, onFatal, onRetry } = props;
  const [loaded, setLoaded] = useState<Loaded>({ state: 'loading' });

  const [change, setChange] = useState<Change>(IDLE);
  // Counts the folders left, so that the answer to a change made for an earlier one is dropped.
  const left = useRef(0);

  useEffect(() => {
    let current = true;
    setChange(IDLE);
    client.workGraph(root).then(
      (response) => {
        if (!current) {
          return;
        }
        // A folder number this server does not have answers like a missing resource: ask for the first one.
        if (response === undefined && root !== 0) {
          navigate({ name: 'graph', root: 0 });
        } else {
          setLoaded(response === undefined ? { state: 'unavailable' } : { state: 'loaded', response });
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
      left.current += 1;
    };
  }, [client, root, onFatal, navigate]);

  // The old picture stays until the graph of the new settings has arrived.
  const regroup = async (old: WorkGraphResponse, settings: WorkSettings): Promise<void> => {
    const asked = left.current;
    setChange({ busy: true });
    try {
      await client.saveWorkSettings(old.root, settings);
      const response = await client.workGraph(old.root);
      if (asked !== left.current) {
        return;
      }
      if (response === undefined) {
        setChange({ busy: false, error: messages.work.changeFailed });
        return;
      }
      setLoaded({ state: 'loaded', response });
      setChange(IDLE);
    } catch (error) {
      if (asked !== left.current) {
        return;
      }
      const failure = error instanceof ApiFailure ? error.failure : undefined;
      if (failure?.kind === 'unauthorized' || failure?.kind === 'unreachable') {
        onFatal(failure);
        return;
      }
      setChange({ busy: false, error: messages.work.changeFailed });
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

  return h(
    'div',
    { className: 'work' },
    h(
      'div',
      { className: 'work-head' },
      h('div', null, h('h2', null, messages.work.title), h('p', { className: 'muted' }, messages.work.lead)),
      picker,
    ),
    contentOf(loaded, onRetry, change, (old, settings) => void regroup(old, settings)),
  );
}

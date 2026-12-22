import type { WorkGraphSummary, WorkLayoutNode, WorkRuleName, WorkSummaryFeature } from '@indaba/core';
import { createElement as h, type ReactElement, type ReactNode, useState } from 'react';
import { messages } from '../messages.js';
import { dayOf, featureId, fileId, isGuessed, ruleKind } from '../work-model.js';

/** The rules that put a feature's commits there; a guess is drawn dashed and carries a '?', never colour alone. */
export function Rules(props: { readonly rules: WorkSummaryFeature['rules'] }): ReactElement {
  const entries = Object.entries(props.rules) as [WorkRuleName, number][];
  return h(
    'ul',
    { className: 'work-rules' },
    ...entries.map(([rule, count]) => {
      const kind = ruleKind(rule);
      return h(
        'li',
        { key: rule, className: `work-rule ${kind}` },
        kind === 'guessed' ? h('span', { 'aria-hidden': true }, '? ') : null,
        messages.work.rule(rule, kind, count),
      );
    }),
  );
}

export interface WorkDetailsProps {
  readonly summary: WorkGraphSummary;
  readonly id: string | undefined;
  /** The node as drawn, when it is drawn. */
  readonly node: WorkLayoutNode | undefined;
  /** The features each feature is changed together with, by id. */
  readonly coupled?: ReadonlyMap<string, readonly (readonly [string, number])[]>;
  /** The ids of every node in the picture. */
  readonly drawn: ReadonlySet<string>;
  readonly open: string | undefined;
  readonly focus: string | undefined;
  /** Whether the node sits on the inner ring, where it can be opened. */
  readonly canOpen: boolean;
  readonly onSelect: (id: string) => void;
  readonly onOpen: (id: string | undefined) => void;
  readonly onFocus: (id: string | undefined) => void;
  readonly onClose: () => void;
  /** Jumps to the unsorted items of the pane; absent while the pane is hidden. */
  readonly onPickUnsorted?: (() => void) | undefined;
  /** Brings the hidden pane back; absent while it is shown. */
  readonly onShowPane?: (() => void) | undefined;
}

const facts = (rows: readonly (readonly [string, ReactNode])[]): ReactElement =>
  h(
    'dl',
    { key: 'facts', className: 'work-facts' },
    ...rows.flatMap(([term, value]) => [
      h('dt', { key: `t:${term}`, className: 'work-term' }, term),
      h('dd', { key: `d:${term}`, className: 'work-value' }, value),
    ]),
  );

interface Entry {
  readonly id: string;
  readonly label: string;
  readonly count: number;
}

/** At most this many related names in the panel; the list view holds all of them. */
const SHOWN = 12;

function Related(props: {
  readonly title: string;
  readonly entries: readonly Entry[];
  readonly onSelect: (id: string) => void;
  readonly shown: number;
  /** When set, the list grows by this many names at a time, and a button asks for them. */
  readonly page?: number;
}): ReactElement | null {
  const { title, entries, onSelect, page } = props;
  const [shown, setShown] = useState(props.shown);
  if (entries.length === 0) {
    return null;
  }
  const rest = entries.length - shown;
  return h(
    'section',
    null,
    h('h4', null, title),
    h(
      'ul',
      { className: 'work-related' },
      ...entries
        .slice(0, shown)
        .map((entry) =>
          h(
            'li',
            { key: entry.id, className: 'work-entry' },
            h(
              'button',
              { type: 'button', className: 'link work-pick', onClick: () => onSelect(entry.id) },
              entry.label,
            ),
            h('span', { className: 'muted work-times' }, messages.work.times(entry.count)),
          ),
        ),
    ),
    rest <= 0
      ? null
      : page === undefined
        ? h('p', { className: 'muted' }, messages.work.andMore(rest))
        : h(
            'button',
            { type: 'button', onClick: () => setShown(shown + page) },
            messages.work.showMoreFiles(Math.min(page, rest)),
          ),
  );
}

function related(
  title: string,
  entries: readonly Entry[],
  onSelect: (id: string) => void,
  shown: number = SHOWN,
  page?: number,
): ReactNode {
  return h(Related, { key: title, title, entries, onSelect, shown, ...(page === undefined ? {} : { page }) });
}

/** How many changed files a feature lists before its Show more button. */
const FILES_PAGE = 50;

interface Body {
  readonly title: string;
  readonly parts: readonly ReactNode[];
}

const kindLine = (text: string): ReactElement => h('p', { key: 'kind', className: 'muted' }, text);

function featureBody(props: WorkDetailsProps, feature: WorkSummaryFeature): Body {
  const { summary } = props;
  const index = summary.features.indexOf(feature);
  const files = summary.files
    .flatMap((file) =>
      file.touches
        .filter(([at]) => at === index)
        .map(([, count]) => ({ id: fileId(file.path), label: file.path, count })),
    )
    .sort((a, b) => b.count - a.count);
  const names = new Map(summary.features.map((f) => [featureId(f.name), f.name] as const));
  const together = (props.coupled?.get(featureId(feature.name)) ?? []).flatMap(([id, count]) => {
    const name = names.get(id);
    return name === undefined ? [] : [{ id, label: name, count }];
  });
  return {
    title: feature.name,
    parts: [
      kindLine(messages.work.kindFeature(props.node?.guessed ?? isGuessed(summary, feature.name))),
      facts([
        [messages.work.facts.commits, feature.commits],
        [messages.work.facts.files, feature.fileCount],
        // A feature made by hand may hold no commit here, and then it has no dates.
        ...(feature.commits === 0
          ? []
          : ([
              [messages.work.facts.first, dayOf(feature.firstTime)],
              [messages.work.facts.last, dayOf(feature.lastTime)],
            ] as const)),
      ]),
      h('h4', { key: 'rules-title' }, messages.work.rulesTitle),
      h(Rules, { key: 'rules', rules: feature.rules }),
      related(messages.work.filesChanged, files, props.onSelect, FILES_PAGE, FILES_PAGE),
      related(messages.work.changedWith, together, props.onSelect),
    ],
  };
}

function fileBody(props: WorkDetailsProps, path: string): Body | undefined {
  const { summary, onSelect } = props;
  const file = summary.files.find((f) => f.path === path);
  if (file === undefined) {
    return undefined;
  }
  const features = file.touches.flatMap(([index, count]) => {
    const found = summary.features[index];
    return found === undefined ? [] : [{ id: featureId(found.name), label: found.name, count }];
  });
  const partners = (file.with ?? []).flatMap(([index, count]) => {
    const found = summary.files[index];
    return found === undefined ? [] : [{ id: fileId(found.path), label: found.path, count }];
  });
  const earlier = file.earlier ?? [];
  return {
    title: file.path,
    parts: [
      kindLine(messages.work.file),
      earlier.length === 0 ? null : h('p', { key: 'earlier' }, messages.work.earlier(earlier.join(', '))),
      related(messages.work.changedBy, features, onSelect),
      related(messages.work.changedWith, partners, onSelect),
    ],
  };
}

/** The files of a feature that the picture leaves out, all of them: this is the one place to reach them. */
function leftOut(props: WorkDetailsProps, id: string): ReactNode {
  const { summary, drawn, onSelect } = props;
  const index = summary.features.findIndex((f) => `more:files:${featureId(f.name)}` === id);
  if (index < 0) {
    return null;
  }
  const files = summary.files
    .flatMap((file) =>
      file.touches
        .filter(([at]) => at === index && !drawn.has(fileId(file.path)))
        .map(([, count]) => ({ id: fileId(file.path), label: file.path, count })),
    )
    .sort((a, b) => b.count - a.count);
  return related(messages.work.filesLeftOut(files.length), files, onSelect, files.length);
}

function body(props: WorkDetailsProps, id: string): Body {
  const { summary, node } = props;
  const feature = summary.features.find((f) => featureId(f.name) === id);
  if (feature !== undefined) {
    return featureBody(props, feature);
  }
  const file = id.startsWith('file:') ? fileBody(props, id.slice('file:'.length)) : undefined;
  if (file !== undefined) {
    return file;
  }
  if (id === 'project') {
    return {
      title: summary.project,
      parts: [
        kindLine(messages.work.project),
        facts([
          [messages.work.facts.commits, summary.commitCount],
          [messages.work.facts.features, summary.features.length],
          [messages.work.facts.files, summary.files.length],
          [messages.work.facts.large, summary.largeCommits],
        ]),
      ],
    };
  }
  // A folded node that has left the picture has no count to name it by, and its id is not for reading.
  let title: string = messages.work.detailsLabel;
  if (node !== undefined) {
    title =
      node.kind === 'group' ? messages.work.group(id, node.count) : messages.work.more(node.count, node.unit);
  }
  return {
    title,
    parts: [
      kindLine(messages.work.kindGroup),
      h('p', { key: 'about' }, messages.work.aboutFolded(id)),
      leftOut(props, id),
    ],
  };
}

const button = (label: string, act: () => void): ReactElement =>
  h('button', { key: label, type: 'button', onClick: act }, label);

/** The card of the node inspected on the graph, with what can be done with it. */
export function WorkDetails(props: WorkDetailsProps & { readonly id: string }): ReactElement {
  const { id, open, focus, onPickUnsorted, onShowPane } = props;
  const { title, parts } = body(props, id);
  return h(
    'section',
    { className: 'work-details', 'aria-label': messages.work.detailsLabel },
    h('p', { className: 'muted' }, messages.work.detailsLabel),
    h('h3', null, title),
    h(
      'div',
      { className: 'work-actions' },
      props.canOpen
        ? button(open === id ? messages.work.closeGroup : messages.work.open, () =>
            props.onOpen(open === id ? undefined : id),
          )
        : null,
      id === 'project' || id.startsWith('more:')
        ? null
        : button(focus === id ? messages.work.overview : messages.work.focus, () =>
            props.onFocus(focus === id ? undefined : id),
          ),
      button(messages.work.clear, props.onClose),
      id === 'group:unsorted' && onPickUnsorted !== undefined
        ? button(messages.work.pickUnsorted, onPickUnsorted)
        : null,
      onShowPane === undefined ? null : button(messages.work.showPane, onShowPane),
    ),
    ...parts,
  );
}

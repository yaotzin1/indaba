import type { WorkGraphSummary } from '@indaba/core';
import { createElement as h, type ReactElement, type ReactNode, useState } from 'react';
import { messages } from '../messages.js';
import { dayOf } from '../work-model.js';
import { Rules } from './WorkDetails.js';

export const PAGE = 100;

/** A section that draws its rows only while it is open, a hundred at a time. */
function ListSection(props: {
  readonly title: string;
  readonly head: readonly string[];
  readonly total: number;
  readonly startOpen: boolean;
  readonly row: (index: number) => ReactNode;
}): ReactElement {
  const [open, setOpen] = useState(props.startOpen);
  const [shown, setShown] = useState(PAGE);
  const rows = Math.min(shown, props.total);
  return h(
    'section',
    { className: 'panel work-list' },
    h(
      'h3',
      null,
      h(
        'button',
        { type: 'button', className: 'link', 'aria-expanded': open, onClick: () => setOpen(!open) },
        `${open ? '▾' : '▸'} ${props.title} (${props.total})`,
      ),
    ),
    open
      ? h(
          'div',
          { className: 'work-scroll' },
          h(
            'table',
            { className: 'work-table' },
            h(
              'thead',
              null,
              h(
                'tr',
                null,
                ...props.head.map((label) =>
                  h('th', { key: label, scope: 'col', className: 'work-cell' }, label),
                ),
              ),
            ),
            h('tbody', null, ...Array.from({ length: rows }, (_, index) => props.row(index))),
          ),
        )
      : null,
    open && rows < props.total
      ? h(
          'button',
          { type: 'button', onClick: () => setShown(shown + PAGE) },
          messages.work.showMore(Math.min(PAGE, props.total - rows)),
        )
      : null,
  );
}

/** The same features, files and links as the picture, as text (AC-07). Nothing is folded away here. */
export function WorkList(props: {
  readonly summary: WorkGraphSummary;
  /** The text of the search box: only the features and files whose name holds it are listed. */
  readonly query?: string;
  /** The feature the last rule changed. */
  readonly updated?: string | undefined;
}): ReactElement {
  const { summary } = props;
  const wanted = (props.query ?? '').trim().toLowerCase();
  const features = summary.features.filter((f) => f.name.toLowerCase().includes(wanted));
  const files = summary.files.filter((f) => f.path.toLowerCase().includes(wanted));
  const { columns, facts, times } = messages.work;
  const counted = (name: string | undefined, count: number): string => `${name ?? ''} (${times(count)})`;
  return h(
    'div',
    null,
    h(ListSection, {
      title: facts.features,
      head: [columns.feature, columns.commits, columns.files, columns.first, columns.last, columns.rules],
      total: features.length,
      startOpen: true,
      row: (index) => {
        const feature = features[index];
        return feature === undefined
          ? null
          : h(
              'tr',
              {
                key: feature.name,
                className: feature.name === props.updated ? 'work-updated-row' : undefined,
              },
              h(
                'th',
                { scope: 'row', className: 'work-cell work-rowhead' },
                feature.name,
                feature.name === props.updated
                  ? h('span', { className: 'work-badge' }, messages.work.updated)
                  : null,
              ),
              h('td', { className: 'work-cell' }, feature.commits),
              h('td', { className: 'work-cell' }, feature.fileCount),
              h('td', { className: 'work-cell' }, feature.commits === 0 ? '' : dayOf(feature.firstTime)),
              h('td', { className: 'work-cell' }, feature.commits === 0 ? '' : dayOf(feature.lastTime)),
              h('td', { className: 'work-cell' }, h(Rules, { rules: feature.rules })),
            );
      },
    }),
    h(ListSection, {
      title: facts.files,
      head: [columns.file, columns.changedBy, columns.changedWith],
      total: files.length,
      startOpen: false,
      row: (index) => {
        const file = files[index];
        if (file === undefined) {
          return null;
        }
        const by = file.touches.map(([at, count]) => counted(summary.features[at]?.name, count));
        const along = (file.with ?? []).map(([at, count]) => counted(summary.files[at]?.path, count));
        return h(
          'tr',
          { key: file.path },
          h('th', { scope: 'row', className: 'work-cell work-rowhead' }, file.path),
          h('td', { className: 'work-cell' }, by.join(', ')),
          h('td', { className: 'work-cell' }, along.join(', ')),
        );
      },
    }),
  );
}

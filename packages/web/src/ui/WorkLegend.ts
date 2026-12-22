/** The one-line legend of the Graph picture and the popover that lists its keys (specs/work-graph-screen-redesign, AC-02). */
import { createElement as h, type KeyboardEvent, type ReactElement, useRef, useState } from 'react';
import { messages } from '../messages.js';
import type { ColourMode } from '../work-view-settings.js';

function swatch(className: string): ReactElement {
  return h(
    'svg',
    { viewBox: '-10 -10 20 20', width: 18, height: 18, 'aria-hidden': true },
    h('g', { className: `work-node ${className}` }, h('circle', { className: 'dot', r: 7 })),
  );
}

const cochangeMark = (): ReactElement =>
  h(
    'svg',
    { viewBox: '-10 -10 20 20', width: 18, height: 18, 'aria-hidden': true },
    h('line', { className: 'work-link cochange', x1: -9, y1: 0, x2: 9, y2: 0 }),
  );

export function WorkLegend(props: { readonly colour: ColourMode }): ReactElement {
  const { legend } = messages.work;
  const [help, setHelp] = useState(false);
  const opener = useRef<HTMLButtonElement | null>(null);
  const item = (key: string, mark: ReactElement, text: string): ReactElement =>
    h('li', { key, className: 'work-key' }, mark, text);
  const close = (): void => {
    setHelp(false);
    opener.current?.focus();
  };
  const onKeyDown = (event: KeyboardEvent<HTMLElement>): void => {
    if (event.key === 'Escape' && help) {
      event.preventDefault();
      event.stopPropagation();
      close();
    }
  };
  const mode: ReactElement[] =
    props.colour === 'activity'
      ? [
          item(
            'scale',
            h(
              'span',
              { className: 'work-scale', 'aria-hidden': true },
              ...[0, 1, 2, 3, 4].map((step) => h('span', { key: step, className: `work-step act-${step}` })),
            ),
            `${legend.fewer} – ${legend.more}`,
          ),
          item('guessed', swatch('feature guessed act-2'), legend.guessed),
        ]
      : props.colour === 'recorded'
        ? [
            item('recorded', swatch('feature rec-recorded'), legend.recorded),
            item('guessed', swatch('feature guessed rec-guessed'), legend.guessed),
          ]
        : [
            item('recorded', swatch('feature pkg-0'), legend.recorded),
            item('guessed', swatch('feature guessed pkg-0'), legend.guessed),
          ];
  return h(
    'div',
    { className: 'work-legend', onKeyDown },
    h(
      'ul',
      { className: 'work-keylist', 'aria-label': legend.label },
      ...mode,
      item('group', swatch('group'), legend.group),
      item('cochange', cochangeMark(), legend.cochange),
    ),
    h(
      'button',
      {
        ref: opener,
        type: 'button',
        className: 'work-help-button',
        'aria-label': legend.help,
        title: legend.help,
        'aria-expanded': help,
        'aria-controls': 'work-keys-popover',
        onClick: () => setHelp(!help),
      },
      '?',
    ),
    help
      ? h(
          'div',
          {
            id: 'work-keys-popover',
            className: 'work-popover',
            role: 'dialog',
            'aria-label': legend.helpTitle,
          },
          h('h4', null, legend.helpTitle),
          h(
            'dl',
            { className: 'work-facts' },
            ...legend.keysList.flatMap(([key, what]) => [
              h('dt', { key: `t:${key}`, className: 'work-term' }, key),
              h('dd', { key: `d:${key}`, className: 'work-value' }, what),
            ]),
          ),
        )
      : null,
  );
}

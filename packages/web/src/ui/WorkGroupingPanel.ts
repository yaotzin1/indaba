/**
 * Choosing how the commits are grouped (specs/work-graph-feature-rules, AC-04 and AC-05). It changes only `grouping`
 * and `shared` of the settings.
 */

import type { WorkGrouping, WorkSettings } from '@indaba/core';
import { createElement as h, type ReactElement } from 'react';
import { messages } from '../messages.js';

export function WorkGroupingPanel(props: {
  readonly grouping: WorkGrouping;
  readonly settings: WorkSettings;
  readonly busy: boolean;
  readonly onChange: (settings: WorkSettings) => void;
}): ReactElement {
  const { grouping, settings, busy, onChange } = props;
  const { modes } = messages.work;
  return h(
    'fieldset',
    { className: 'work-modes', disabled: busy },
    h('legend', { className: 'visually-hidden' }, messages.work.panelTitle),
    h(
      'ul',
      { className: 'work-rules-list' },
      ...grouping.choices.map((choice) =>
        h(
          'li',
          { key: choice.mode },
          h(
            'label',
            null,
            h('input', {
              type: 'radio',
              name: 'work-grouping',
              checked: settings.grouping === choice.mode,
              'aria-describedby': `work-mode-${choice.mode}`,
              onChange: () => onChange({ ...settings, grouping: choice.mode }),
            }),
            choice.mode === 'auto' ? messages.work.autoRecommended : modes[choice.mode],
          ),
          h('p', { id: `work-mode-${choice.mode}`, className: 'muted' }, messages.work.choice(choice)),
        ),
      ),
    ),
    h(
      'label',
      null,
      h('input', {
        type: 'checkbox',
        checked: settings.shared === 'each',
        'aria-describedby': 'work-shared-help',
        onChange: () => onChange({ ...settings, shared: settings.shared === 'each' ? 'one' : 'each' }),
      }),
      messages.work.sharedEach,
    ),
    h('p', { id: 'work-shared-help', className: 'muted' }, messages.work.sharedHelp),
  );
}

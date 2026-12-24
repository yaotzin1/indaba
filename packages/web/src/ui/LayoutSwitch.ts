import { createElement as h, type ReactElement, useId } from 'react';
import { messages } from '../messages.js';
import type { GraphDirection } from '../view-settings.js';

/** The Layout control of the graph: Horizontal or Vertical (specs/graph-view-controls, AC-01). */
export function LayoutSwitch(props: {
  readonly direction: GraphDirection;
  readonly onDirection: (direction: GraphDirection) => void;
}): ReactElement {
  const label = useId();
  return h(
    'div',
    { className: 'layout-switch' },
    h('span', { className: 'view-divider', 'aria-hidden': true }),
    h('span', { id: label, className: 'layout-label' }, messages.graph.layout.label),
    h(
      'div',
      { className: 'view-switch', role: 'group', 'aria-labelledby': label },
      ...(['horizontal', 'vertical'] as const).map((which) =>
        h(
          'button',
          {
            key: which,
            type: 'button',
            'aria-pressed': props.direction === which,
            className: props.direction === which ? 'selected' : undefined,
            onClick: () => props.onDirection(which),
          },
          messages.graph.layout[which],
        ),
      ),
    ),
  );
}

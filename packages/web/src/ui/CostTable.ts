import { createElement as h, type ReactElement, useMemo } from 'react';
import { costRows, costTip } from '../cost.js';
import { formatRunCost, formatTokens } from '../format.js';
import type { GraphNode } from '../graph-model.js';
import { messages } from '../messages.js';
import { costShares } from '../run-model.js';

export interface CostTableProps {
  readonly nodes: readonly GraphNode[];
}

/**
 * A run's cost, step by step: the calls, the tokens and the cost of every step that called a model, and a bar for the
 * step's share of the known total (AC-17). Its rows add up to the total above it (both follow the engine's reducer). A step
 * whose cost is unknown says so and has no bar: unknown is never drawn as zero.
 */
export function CostTable(props: CostTableProps): ReactElement {
  const rows = useMemo(() => costRows(props.nodes), [props.nodes]);
  const shares = useMemo(() => costShares(rows), [rows]);
  if (rows.length === 0) {
    return h('p', null, messages.run.noModelCalls);
  }
  return h(
    'div',
    { className: 'table-scroll' },
    h(
      'table',
      { className: 'plain cost-table', 'aria-label': messages.run.costTableLabel },
      h(
        'thead',
        null,
        h(
          'tr',
          null,
          h('th', { scope: 'col' }, messages.run.step),
          h('th', { scope: 'col', className: 'num' }, messages.run.calls),
          h('th', { scope: 'col', className: 'num' }, messages.run.tokens),
          h('th', { scope: 'col', className: 'num' }, messages.step.cost),
        ),
      ),
      h(
        'tbody',
        null,
        ...rows.map((row, index) => {
          const share = shares[index]?.share;
          const bothUnknown = row.inputTokens === undefined && row.outputTokens === undefined;
          return h(
            'tr',
            { key: row.id },
            h('td', null, row.id),
            h(
              'td',
              { className: 'num' },
              String(row.cost.calls),
              row.running > 0
                ? h('span', { className: 'muted' }, ` (${messages.run.callsRunning(row.running)})`)
                : null,
            ),
            h(
              'td',
              {
                className: 'num',
                title: bothUnknown
                  ? undefined
                  : messages.run.tokensInOut(formatTokens(row.inputTokens), formatTokens(row.outputTokens)),
              },
              bothUnknown
                ? messages.cost.unknown
                : `${formatTokens(row.inputTokens)} / ${formatTokens(row.outputTokens)}`,
            ),
            h(
              'td',
              { className: 'num' },
              // A step whose only call is still running has no cost yet: unknown, not "no model calls".
              row.cost.calls === 0
                ? messages.cost.unknown
                : h('span', { title: costTip(row.cost) }, formatRunCost(row.cost)),
              share === undefined
                ? null
                : h(
                    'span',
                    {
                      className: 'share',
                      role: 'img',
                      'aria-label': messages.run.costShare(Math.round(share * 100)),
                      title: messages.run.costShare(Math.round(share * 100)),
                    },
                    h('span', { className: 'bar', style: { width: `${Math.round(share * 100)}%` } }),
                  ),
            ),
          );
        }),
      ),
    ),
  );
}

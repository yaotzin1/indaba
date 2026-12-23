import { createElement as h, type ReactElement, useMemo, useState } from 'react';
import { between, formatDuration } from '../format.js';
import type { GraphNode } from '../graph-model.js';
import { messages } from '../messages.js';
import { type StateLook, stepLook } from '../status.js';
import { StateChip } from './parts.js';
import { stepTime } from './RunGraph.js';

/** A row of the step list: a step, or one try of a step that ran more than once. */
export interface StepRow {
  readonly id: string;
  readonly stepId: string;
  readonly label: string;
  readonly look: StateLook;
  readonly time: string;
  /** How many times the step ran; the badge "3 tries" is drawn when it is more than one. */
  readonly tries: number;
  /** The step failed or escalated, so its tries are open. */
  readonly trouble: boolean;
  readonly children: readonly StepRow[] | undefined;
}

/**
 * The rows for these steps, in graph order: a retried step opens to show its tries, and the steps an expansion added are the
 * children of the step that was expanded (specs/step-fanout, AC-07).
 */
export function stepRows(nodes: readonly GraphNode[], now: number): readonly StepRow[] {
  const own = nodes.map((node) => ({ node, row: rowOf(node, now) }));
  const ids = new Set(nodes.map((node) => node.id));
  const grouped = (id: string): readonly StepRow[] =>
    own.filter(({ node }) => node.expandedFrom === id).map(({ row }) => row);
  return own
    .filter(({ node }) => node.expandedFrom === undefined || !ids.has(node.expandedFrom))
    .map(({ node, row }) => {
      const instances = grouped(node.id);
      return instances.length === 0 ? row : { ...row, children: [...(row.children ?? []), ...instances] };
    });
}

function rowOf(node: GraphNode, now: number): StepRow {
  const step = node.step;
  const tries =
    step !== undefined && step.history.length > 1
      ? step.history.map((attempt): StepRow => {
          const ms = between(attempt.startedAt, attempt.endedAt ?? new Date(now).toISOString());
          return {
            id: `${node.id}#${attempt.attempt}`,
            stepId: node.id,
            label: messages.run.tryLabel(attempt.attempt),
            look: stepLook(attempt.outcome),
            time: ms === undefined ? '–' : formatDuration(ms),
            tries: 0,
            trouble: attempt.outcome === 'FAILED' || attempt.outcome === 'ESCALATED',
            children: undefined,
          };
        })
      : undefined;
  return {
    id: node.id,
    stepId: node.id,
    label: node.id,
    look: stepLook(step?.status ?? 'PENDING'),
    time: (step === undefined ? undefined : stepTime(step, now)) ?? '–',
    tries: step?.history.length ?? 0,
    trouble: step?.status === 'FAILED' || step?.status === 'ESCALATED',
    children: tries,
  };
}

export interface StepsGridProps {
  readonly nodes: readonly GraphNode[];
  readonly selected: string | undefined;
  readonly now: number;
  readonly onSelect: (stepId: string) => void;
}

function StepRowView(props: {
  readonly row: StepRow;
  readonly selected: string | undefined;
  readonly open: (row: StepRow) => boolean;
  readonly toggle: (row: StepRow) => void;
  readonly onSelect: (stepId: string) => void;
  readonly depth: number;
}): ReactElement {
  const { row, selected, open, toggle, onSelect, depth } = props;
  const children = row.children ?? [];
  const isTry = row.id !== row.stepId;
  const expanded = children.length > 0 && open(row);
  const listId = `steps-children-${row.id}`;
  return h(
    'li',
    { className: `step-row${row.stepId === selected && !isTry ? ' selected' : ''}` },
    h(
      'div',
      { className: 'step-row-line', style: { paddingLeft: depth * 18 } },
      children.length > 0
        ? h(
            'button',
            {
              type: 'button',
              className: 'expander',
              'aria-expanded': expanded,
              'aria-controls': listId,
              'aria-label': messages.run.toggleTries(row.label),
              onClick: () => toggle(row),
            },
            h('span', { 'aria-hidden': true }, expanded ? '▾' : '▸'),
          )
        : h('span', { className: 'expander-space', 'aria-hidden': true }),
      isTry
        ? h('span', { className: 'try-name' }, row.label)
        : h(
            'button',
            {
              type: 'button',
              className: 'row-link',
              'aria-current': row.stepId === selected ? true : undefined,
              onClick: () => onSelect(row.stepId),
            },
            row.label,
          ),
      row.tries > 1 ? h('span', { className: 'tries-badge' }, messages.run.triesBadge(row.tries)) : null,
      h(StateChip, { look: row.look }),
      h('span', { className: 'step-time muted' }, row.time),
    ),
    expanded
      ? h(
          'ul',
          { id: listId, className: 'step-rows' },
          ...children.map((child) =>
            h(StepRowView, { key: child.id, row: child, selected, open, toggle, onSelect, depth: depth + 1 }),
          ),
        )
      : null,
  );
}

/**
 * The steps of a run beside the graph (AC-16): the same selection, reachable by keyboard. A step that ran more than once
 * shows a badge and keeps its tries closed, except the selected step and any that failed or escalated; a row opens by its
 * arrow, a button.
 */
export function StepsGrid(props: StepsGridProps): ReactElement {
  const { nodes, selected, now, onSelect } = props;
  const rows = useMemo(() => stepRows(nodes, now), [nodes, now]);
  // What the person opened or closed by hand wins over the default.
  const [manual, setManual] = useState<Readonly<Record<string, boolean>>>({});
  const open = (row: StepRow): boolean => manual[row.id] ?? (row.stepId === selected || row.trouble);
  const toggle = (row: StepRow): void => setManual((now) => ({ ...now, [row.id]: !open(row) }));
  return h(
    'ul',
    { className: 'step-rows', 'aria-label': messages.run.stepsLabel },
    ...rows.map((row) => h(StepRowView, { key: row.id, row, selected, open, toggle, onSelect, depth: 0 })),
  );
}

/**
 * The one side pane of the Graph screen (specs/work-graph-feature-rules, AC-14): the effect of the last change, what
 * is inspected on the graph, the period, the grouping and the rules of one's own.
 */

import type { WorkGraphSummary, WorkSettings } from '@indaba/core';
import {
  createElement as h,
  type ReactElement,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { messages } from '../messages.js';
import { choosePeriod, PERIODS, type Period } from '../work-model.js';
import { rulesMessages } from '../work-rules-messages.js';
import { WorkGroupingPanel } from './WorkGroupingPanel.js';
import { WorkRules } from './WorkRules.js';

export type PaneSide = 'left' | 'right';

const SIDE_KEY = 'indaba.graph.paneSide';

export function readPaneSide(): PaneSide {
  try {
    return localStorage.getItem(SIDE_KEY) === 'left' ? 'left' : 'right';
  } catch {
    return 'right';
  }
}

export function savePaneSide(side: PaneSide): void {
  try {
    localStorage.setItem(SIDE_KEY, side);
  } catch {
    // Storage is blocked: the choice lasts until the page is closed.
  }
}

export function PeriodControl(props: {
  /** The period as chosen, which the graph shows only once it is complete and has arrived. */
  readonly period: Period;
  readonly disabled: boolean;
  readonly onPeriod: (period: Period) => void;
}): ReactElement {
  const { period, disabled, onPeriod } = props;
  const date = (label: string, key: 'from' | 'to'): ReactElement =>
    h(
      'label',
      { className: 'work-rules-field' },
      label,
      h('input', {
        className: 'work-input',
        type: 'date',
        value: period[key],
        onChange: (event: { readonly target: { readonly value: string } }) =>
          onPeriod({ ...period, [key]: event.target.value }),
      }),
    );
  const custom = period.choice === 'custom';
  return h(
    'fieldset',
    { className: 'work-period', disabled },
    h('legend', null, messages.work.periodTitle),
    h('p', { className: 'muted' }, messages.work.periodHelp),
    h(
      'div',
      { className: 'work-rules-row' },
      ...PERIODS.map((choice) =>
        h(
          'label',
          { key: choice, className: 'work-pill' },
          h('input', {
            type: 'radio',
            name: 'work-period',
            checked: period.choice === choice,
            onChange: () => onPeriod(choosePeriod(period, choice, Date.now())),
          }),
          messages.work.periods[choice],
        ),
      ),
    ),
    custom
      ? h(
          'div',
          { className: 'work-rules-row' },
          date(messages.work.fromDate, 'from'),
          date(messages.work.toDate, 'to'),
        )
      : null,
    custom && period.from !== '' && period.to !== '' && period.from > period.to
      ? h('p', { role: 'alert', className: 'note' }, messages.work.wrongDates)
      : null,
  );
}

/** A section a person can close; what is in a closed one is gone, and so is what was selected in it. */
function Section(props: {
  readonly title: string;
  readonly open: boolean;
  readonly onToggle: () => void;
  readonly children?: ReactNode;
}): ReactElement {
  return h(
    'details',
    { className: 'work-settings', open: props.open },
    h(
      'summary',
      {
        onClick: (event: { preventDefault(): void }) => {
          event.preventDefault();
          props.onToggle();
        },
      },
      props.title,
    ),
    props.open ? props.children : null,
  );
}

/** The pane's body scrolls, so a card that has just appeared or changed is brought into view. */
function Inspected(props: { readonly card: ReactElement }): ReactElement {
  const at = useRef<HTMLDivElement | null>(null);
  const { id } = props.card.props as { readonly id?: string };
  useEffect(() => {
    if (id !== undefined) {
      at.current?.scrollIntoView?.({ block: 'nearest' });
    }
  }, [id]);
  return h('div', { ref: at }, props.card);
}

/**
 * Tells the style where the pane starts on the screen, so that it ends at the bottom of the window and step 3 is in
 * sight before the page is scrolled. Only the pane's height depends on it, so no row moves.
 */
function useVisibleHeight(): RefObject<HTMLElement | null> {
  const pane = useRef<HTMLElement | null>(null);
  const measure = useCallback(() => {
    const top = pane.current?.getBoundingClientRect().top ?? 0;
    pane.current?.style.setProperty('--pane-top', `${Math.max(12, Math.round(top))}px`);
  }, []);
  // What is above the pane can change with any render, such as a note that a change is being saved.
  useLayoutEffect(measure);
  useEffect(() => {
    window.addEventListener('scroll', measure, { passive: true });
    window.addEventListener('resize', measure);
    return () => {
      window.removeEventListener('scroll', measure);
      window.removeEventListener('resize', measure);
    };
  }, [measure]);
  return pane;
}

export interface WorkPaneProps {
  readonly summary: WorkGraphSummary;
  readonly settings: WorkSettings;
  readonly side: PaneSide;
  readonly busy: boolean;
  /** A save is under way, so the period waits for it. */
  readonly saving: boolean;
  readonly period: Period;
  readonly effect: string | undefined;
  /** The card of the node inspected on the graph. */
  readonly inspected: ReactElement | null;
  /** Counts the requests to open the rules on the unsorted items. */
  readonly pickUnsorted: number;
  readonly onPeriod: (period: Period) => void;
  readonly onChange: (settings: WorkSettings) => void;
  readonly onSide: (side: PaneSide) => void;
  readonly onHide: () => void;
  readonly onDismiss: () => void;
}

export function WorkPane(props: WorkPaneProps): ReactElement {
  const { summary, settings, side, busy, effect, onChange } = props;
  const [grouping, setGrouping] = useState(true);
  const [rules, setRules] = useState(true);
  const [asked, setAsked] = useState(props.pickUnsorted);
  if (asked !== props.pickUnsorted) {
    setAsked(props.pickUnsorted);
    setRules(true);
  }
  const [dock, setDock] = useState<HTMLDivElement | null>(null);
  const pane = useVisibleHeight();
  const button = (label: string, act: () => void): ReactElement =>
    h('button', { type: 'button', onClick: act }, label);
  const shared = { settings, busy, onChange };
  return h(
    'aside',
    { ref: pane, className: 'panel work-pane work-docked', 'aria-label': messages.work.paneTitle },
    h(
      'div',
      { className: 'work-pane-body' },
      h(
        'div',
        { className: 'work-pane-bar' },
        h('h3', null, messages.work.paneTitle),
        button(side === 'right' ? messages.work.moveLeft : messages.work.moveRight, () =>
          props.onSide(side === 'right' ? 'left' : 'right'),
        ),
        button(messages.work.hidePane, props.onHide),
      ),
      effect === undefined
        ? null
        : h(
            'div',
            { className: 'work-effect' },
            h('p', { role: 'status' }, effect),
            button(messages.work.dismiss, props.onDismiss),
          ),
      props.inspected === null ? null : h(Inspected, { card: props.inspected }),
      h(PeriodControl, { period: props.period, disabled: props.saving, onPeriod: props.onPeriod }),
      h(
        Section,
        { title: messages.work.panelTitle, open: grouping, onToggle: () => setGrouping(!grouping) },
        h('p', { className: 'muted' }, messages.work.panelHelp),
        h(WorkGroupingPanel, { grouping: summary.grouping, ...shared }),
      ),
      h(
        Section,
        { title: rulesMessages.title, open: rules, onToggle: () => setRules(!rules) },
        // Asking to pick unsorted items starts the form afresh, on the unsorted list.
        h(WorkRules, { key: props.pickUnsorted, summary, dock, ...shared }),
      ),
    ),
    // Step 3 of the rules is drawn here, outside the part that scrolls.
    h('div', { ref: setDock }),
  );
}

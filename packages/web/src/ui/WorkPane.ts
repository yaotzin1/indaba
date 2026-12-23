/**
 * The one side pane of the Graph screen (specs/work-graph-feature-rules, AC-14): the effect of the last change, what
 * is inspected on the graph, the period, the grouping and the rules of one's own.
 */

import type { WorkGraphSummary, WorkSettings } from '@indaba/core';
import {
  createElement as h,
  type KeyboardEvent,
  type ReactElement,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { messages } from '../messages.js';
import { COLOUR_MODES, choosePeriod, PERIODS, type Period } from '../work-model.js';
import { rulesMessages } from '../work-rules-messages.js';
import type { ColourMode } from '../work-view-settings.js';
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
            title: messages.work.periods[choice],
            'aria-label': messages.work.periods[choice],
            onChange: () => onPeriod(choosePeriod(period, choice, Date.now())),
          }),
          h('span', { 'aria-hidden': true }, messages.work.periodsShort[choice]),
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
  /** The sentence about what the picture covers, and how the project is grouped. */
  readonly status: string;
  readonly colour: ColourMode;
  readonly allLines: boolean;
  readonly onColour: (mode: ColourMode) => void;
  readonly onAllLines: (on: boolean) => void;
  /** Counts the requests to open the rules on the unsorted items. */
  readonly pickUnsorted: number;
  readonly onPeriod: (period: Period) => void;
  readonly onChange: (settings: WorkSettings) => void;
  readonly onSide: (side: PaneSide) => void;
  readonly onHide: () => void;
  readonly onDismiss: () => void;
}

const TABS = ['view', 'rules'] as const;
type Tab = (typeof TABS)[number];

function ColourControl(props: {
  readonly colour: ColourMode;
  readonly onColour: (mode: ColourMode) => void;
}): ReactElement {
  return h(
    'fieldset',
    { className: 'work-period work-colour' },
    h('legend', null, messages.work.colourTitle),
    h('p', { className: 'muted' }, messages.work.colourHelp),
    h(
      'div',
      { className: 'work-rules-row' },
      ...COLOUR_MODES.map((mode) =>
        h(
          'label',
          { key: mode, className: 'work-pill' },
          h('input', {
            type: 'radio',
            name: 'work-colour',
            checked: props.colour === mode,
            onChange: () => props.onColour(mode),
          }),
          messages.work.colourModes[mode],
        ),
      ),
    ),
  );
}

export function WorkPane(props: WorkPaneProps): ReactElement {
  const { summary, settings, side, busy, effect, onChange } = props;
  const [tab, setTab] = useState<Tab>('view');
  const [asked, setAsked] = useState(props.pickUnsorted);
  if (asked !== props.pickUnsorted) {
    setAsked(props.pickUnsorted);
    setTab('rules');
  }
  const [dock, setDock] = useState<HTMLDivElement | null>(null);
  const pane = useVisibleHeight();
  const button = (label: string, act: () => void): ReactElement =>
    h('button', { type: 'button', onClick: act }, label);
  const shared = { settings, busy, onChange };
  const tabLabel = (name: Tab): string => (name === 'view' ? messages.work.tabView : messages.work.tabRules);
  const onTabKey = (event: KeyboardEvent<HTMLElement>, at: number): void => {
    const by = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    const target = event.key === 'Home' ? 0 : event.key === 'End' ? TABS.length - 1 : at + by;
    const next = TABS[(target + TABS.length) % TABS.length];
    if (next === undefined || (by === 0 && event.key !== 'Home' && event.key !== 'End')) {
      return;
    }
    event.preventDefault();
    setTab(next);
    document.getElementById(`work-tab-${next}`)?.focus();
  };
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
      h(
        'div',
        { className: 'work-tabs', role: 'tablist', 'aria-label': messages.work.tabsLabel },
        ...TABS.map((name, at) =>
          h(
            'button',
            {
              key: name,
              id: `work-tab-${name}`,
              type: 'button',
              role: 'tab',
              className: 'work-tab',
              'aria-selected': tab === name,
              'aria-controls': `work-tabpanel-${name}`,
              tabIndex: tab === name ? 0 : -1,
              onClick: () => setTab(name),
              onKeyDown: (event: KeyboardEvent<HTMLElement>) => onTabKey(event, at),
            },
            tabLabel(name),
          ),
        ),
      ),
      // Both panels stay mounted, so that what is typed in the rules is still there after a look at the view.
      h(
        'div',
        {
          id: 'work-tabpanel-view',
          role: 'tabpanel',
          className: 'work-tabpanel',
          'aria-labelledby': 'work-tab-view',
          hidden: tab !== 'view',
        },
        h(PeriodControl, { period: props.period, disabled: props.saving, onPeriod: props.onPeriod }),
        h(ColourControl, { colour: props.colour, onColour: props.onColour }),
        h(
          'fieldset',
          { className: 'work-period' },
          h('legend', null, messages.work.groupTitle),
          h('p', { className: 'muted' }, messages.work.panelHelp),
          h(WorkGroupingPanel, { grouping: summary.grouping, ...shared }),
        ),
        h(
          'label',
          { className: 'work-lines' },
          h('input', {
            type: 'checkbox',
            checked: props.allLines,
            onChange: () => props.onAllLines(!props.allLines),
          }),
          messages.work.allLines,
        ),
        h('p', { className: 'muted work-help' }, messages.work.paneHelp),
        h('p', { className: 'muted work-help' }, props.status),
        h('p', { className: 'muted work-help work-grouping' }, messages.work.grouping(summary.grouping)),
        h('p', { className: 'muted work-help' }, messages.work.hint),
      ),
      h(
        'div',
        {
          id: 'work-tabpanel-rules',
          role: 'tabpanel',
          className: 'work-tabpanel',
          'aria-labelledby': 'work-tab-rules',
          hidden: tab !== 'rules',
        },
        // Asking to pick unsorted items starts the form afresh, on the unsorted list.
        h(WorkRules, { key: props.pickUnsorted, summary, dock, ...shared }),
      ),
      props.inspected === null ? null : h(Inspected, { card: props.inspected }),
    ),
    // Step 3 of the rules is drawn here, outside the part that scrolls.
    h('div', { ref: setDock, hidden: tab !== 'rules' }),
  );
}

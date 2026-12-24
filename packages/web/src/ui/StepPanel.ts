import {
  type DiscussionView,
  type ModelNotice,
  modelNotices,
  type OwnershipRequestView,
  type RunnerView,
  type StepView,
} from '@indaba/core';
import {
  createElement as h,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
  useMemo,
  useRef,
  useState,
} from 'react';
import { between, formatCallCost, formatDuration, formatTokens } from '../format.js';
import type { GraphNode } from '../graph-model.js';
import { messages } from '../messages.js';
import {
  type AttemptTab,
  attemptOutput,
  attemptsOf,
  type CommandRow,
  commandRows,
  failurePolicySentence,
  runnersOfAttempt,
} from '../run-model.js';
import { stepLook } from '../status.js';
import { Discussion } from './Discussion.js';
import { OutputViewer } from './OutputViewer.js';
import { Section, StateChip } from './parts.js';
import { stepTime } from './RunGraph.js';

/** The exit code as a mark and the digit, so a failure is never told by colour alone. */
function ExitCell(props: { readonly row: CommandRow }): ReactElement {
  const { row } = props;
  if (row.exitCode === undefined) {
    return h('td', { className: 'num' }, '–');
  }
  return h(
    'td',
    { className: `num exit ${row.outcome}` },
    h(
      'span',
      { 'aria-hidden': true },
      row.outcome === 'ok' ? messages.step.exitOk(row.exitCode) : messages.step.exitFailed(row.exitCode),
    ),
    h(
      'span',
      { className: 'sr-only' },
      `${row.outcome === 'ok' ? messages.step.exitOkWord : messages.step.exitFailedWord}, ${row.exitCode}`,
    ),
  );
}

interface TableProps {
  readonly rows: readonly CommandRow[];
  readonly runners: readonly RunnerView[];
  readonly selected: string | undefined;
  readonly onSelect: (spanId: string) => void;
}

function CommandsTable(props: TableProps): ReactElement {
  return h(
    'div',
    { className: 'table-scroll' },
    h(
      'table',
      { className: 'plain commands', 'aria-label': messages.step.commandsLabel },
      h(
        'thead',
        null,
        h(
          'tr',
          null,
          h('th', { scope: 'col', className: 'num' }, messages.step.number),
          h('th', { scope: 'col' }, messages.step.command),
          h('th', { scope: 'col', className: 'narrow-hide' }, messages.step.runner),
          h('th', { scope: 'col', className: 'num' }, messages.step.exitCode),
          h('th', { scope: 'col', className: 'num' }, messages.run.time),
        ),
      ),
      h(
        'tbody',
        null,
        ...props.rows.map((row) =>
          h(
            'tr',
            { key: row.spanId, className: row.spanId === props.selected ? 'selected' : undefined },
            h('td', { className: 'num' }, String(row.number)),
            h(
              'td',
              null,
              h(
                'button',
                {
                  type: 'button',
                  className: 'row-link command',
                  title: row.full,
                  'aria-current': row.spanId === props.selected ? true : undefined,
                  onClick: () => props.onSelect(row.spanId),
                },
                row.text,
              ),
            ),
            h('td', { className: 'narrow-hide' }, row.runner),
            h(ExitCell, { row }),
            h('td', { className: 'num' }, row.ms === undefined ? '–' : formatDuration(row.ms)),
          ),
        ),
      ),
    ),
  );
}

function RunnersTable(props: TableProps): ReactElement {
  if (props.runners.every((runner) => runner.operation === 'execute_tool')) {
    return h(CommandsTable, props);
  }
  return h(
    'div',
    { className: 'table-scroll' },
    h(
      'table',
      { className: 'plain' },
      h(
        'thead',
        null,
        h(
          'tr',
          null,
          h('th', { scope: 'col' }, messages.step.runner),
          h('th', { scope: 'col', className: 'narrow-hide' }, messages.step.model),
          h('th', { scope: 'col', className: 'num' }, messages.step.tokens),
          h('th', { scope: 'col', className: 'num' }, messages.step.cost),
        ),
      ),
      h(
        'tbody',
        null,
        ...props.runners.map((runner) =>
          h(
            'tr',
            { key: runner.spanId, className: runner.spanId === props.selected ? 'selected' : undefined },
            h(
              'td',
              null,
              h(
                'button',
                {
                  type: 'button',
                  className: 'row-link command',
                  'aria-current': runner.spanId === props.selected ? true : undefined,
                  onClick: () => props.onSelect(runner.spanId),
                },
                runner.name,
              ),
            ),
            h(
              'td',
              { className: 'narrow-hide' },
              runner.operation === 'execute_tool' ? '–' : (runner.model ?? messages.step.notReported),
            ),
            h(
              'td',
              { className: 'num' },
              runner.operation === 'execute_tool'
                ? '–'
                : `${formatTokens(runner.inputTokens)} / ${formatTokens(runner.outputTokens)}`,
            ),
            h(
              'td',
              { className: 'num' },
              runner.operation === 'execute_tool' ? '–' : formatCallCost(runner.costUsd),
            ),
          ),
        ),
      ),
    ),
  );
}

function happened(
  node: GraphNode,
  tab: AttemptTab | undefined,
  selected: string | undefined,
  onSelect: (spanId: string) => void,
): ReactNode[] {
  const step = node.step;
  const parts: ReactNode[] = [];
  if (step === undefined || step.status === 'PENDING') {
    parts.push(
      h(
        'p',
        { key: 'waits' },
        node.dependsOn.length === 0
          ? messages.step.waitsForNothing
          : messages.step.waitsFor(node.dependsOn.join(', ')),
      ),
    );
  }
  const runners = step === undefined ? [] : runnersOfAttempt(step, tab);
  if (step !== undefined && runners.length > 0) {
    parts.push(
      h(RunnersTable, { key: 'runners', rows: commandRows(step, tab), runners, selected, onSelect }),
    );
  } else if (step !== undefined && step.status !== 'PENDING') {
    parts.push(
      h(
        'p',
        { key: 'none', className: 'muted' },
        step.runners.length === 0 ? messages.step.noRunnerYet : messages.step.noCommands,
      ),
    );
  }
  if (step !== undefined) {
    const notes: string[] = [];
    for (const skipped of step.skipped) {
      notes.push(messages.step.skipped(skipped.runner, skipped.reason));
    }
    const tools = Object.entries(step.toolCalls);
    if (tools.length > 0) {
      notes.push(`${messages.step.tools}: ${tools.map(([kind, n]) => `${kind} ${n}`).join(', ')}.`);
    }
    if (step.permissions.allowed + step.permissions.rejected > 0) {
      notes.push(messages.step.permissions(step.permissions.allowed, step.permissions.rejected));
    }
    if (step.consensus !== undefined) {
      notes.push(messages.step.consensus(step.consensus.outcome, step.consensus.rounds));
    }
    for (const note of notes) {
      parts.push(h('p', { key: note, className: 'muted' }, note));
    }
  }
  return parts;
}

/** Indaba's own words, never the agent's: the tool ran another model than the one asked for (C-02). */
function noticesOf(notices: readonly ModelNotice[]): ReactElement[] {
  return notices.map((n) =>
    h(
      'p',
      { key: `model-${n.spanId}`, className: 'note' },
      messages.step.modelNotice(n.participant, n.requested, n.runner, n.ran),
    ),
  );
}

/** What the output of a step is: an agent's reply is Markdown, a command's output is not. */
const isReply = (runners: readonly RunnerView[]): boolean =>
  runners.some((runner) => runner.operation === 'invoke_agent');

/** The output of the shown try, in the bounded box (AC-12); Indaba's own notices stay above it. */
function OutputOf(props: {
  readonly step: StepView | undefined;
  readonly tab: AttemptTab | undefined;
  readonly title: string;
  readonly focus: { readonly line: number; readonly token: number } | undefined;
}): ReactElement {
  const { step, tab, title } = props;
  if (step === undefined) {
    return h('p', { className: 'muted' }, messages.step.outputNothing);
  }
  const runners = runnersOfAttempt(step, tab);
  const out = attemptOutput(step, tab);
  const ids = new Set(runners.map((runner) => runner.spanId));
  const notices = noticesOf(modelNotices(step).filter((n) => ids.has(n.spanId)));
  if (out.lines.every((line) => line.trim() === '')) {
    // A call that printed nothing can still have run another model than the one asked for.
    return h('div', null, ...notices, h('p', { className: 'muted' }, messages.step.outputNothing));
  }
  const above = h(
    'div',
    null,
    ...notices,
    out.dropped > 0 ? h('p', { className: 'muted' }, messages.step.callsDropped(out.dropped)) : null,
    step.outputTruncated ? h('p', { className: 'muted' }, messages.step.outputCut) : null,
  );
  return h(OutputViewer, {
    lines: out.lines,
    title,
    focus: props.focus,
    markdown: isReply(runners),
    above,
  });
}

/** The model's reasoning, shut by default and apart from the output. Plain text only, like the output. */
function thoughtOf(text: string): ReactElement | null {
  if (text === '') {
    return null;
  }
  return h(
    'details',
    { className: 'reasoning' },
    h('summary', null, messages.step.reasoning),
    h('p', { className: 'muted' }, messages.step.reasoningHint),
    h('pre', { 'aria-live': 'off', tabIndex: 0 }, text),
  );
}

/** The tab bar of a step with several tries, following the ARIA tab pattern: arrows move, Home and End jump. */
function TryTabs(props: {
  readonly tabs: readonly AttemptTab[];
  readonly shown: number | undefined;
  readonly panelId: string;
  readonly onChange: (attempt: number) => void;
}): ReactElement {
  const { tabs, shown, panelId, onChange } = props;
  const refs = useRef(new Map<number, HTMLButtonElement>());
  const move = (event: KeyboardEvent<HTMLButtonElement>, index: number): void => {
    const last = tabs.length - 1;
    const to =
      event.key === 'ArrowRight' || event.key === 'ArrowDown'
        ? index === last
          ? 0
          : index + 1
        : event.key === 'ArrowLeft' || event.key === 'ArrowUp'
          ? index === 0
            ? last
            : index - 1
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? last
              : undefined;
    const next = to === undefined ? undefined : tabs[to];
    if (next === undefined) {
      return;
    }
    event.preventDefault();
    onChange(next.attempt);
    refs.current.get(next.attempt)?.focus();
  };
  return h(
    'div',
    { className: 'try-tabs', role: 'tablist', 'aria-label': messages.step.attemptTabs },
    ...tabs.map((tab, index) =>
      h(
        'button',
        {
          key: tab.attempt,
          ref: (element: HTMLButtonElement | null) => {
            if (element === null) {
              refs.current.delete(tab.attempt);
            } else {
              refs.current.set(tab.attempt, element);
            }
          },
          id: `${panelId}-tab-${tab.attempt}`,
          type: 'button',
          role: 'tab',
          className: `try-tab${tab.attempt === shown ? ' active' : ''}`,
          'aria-selected': tab.attempt === shown,
          'aria-controls': panelId,
          tabIndex: tab.attempt === shown ? 0 : -1,
          onClick: () => onChange(tab.attempt),
          onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => move(event, index),
        },
        h('span', { className: `dot ${tab.look.tone}`, 'aria-hidden': true }),
        h('span', { className: 'try-symbol', 'aria-hidden': true }, tab.look.symbol),
        messages.step.tabLabel(tab.attempt, tab.latest),
        h('span', { className: 'sr-only' }, messages.step.tabState(tab.look.word)),
      ),
    ),
  );
}

export interface StepPanelProps {
  readonly node: GraphNode;
  readonly structureKnown: boolean;
  readonly retriedBy: readonly string[];
  readonly now: number;
  /** Ownership change requests sent by this step (specs/path-ownership, AC-16). */
  readonly ownershipRequests?: readonly OwnershipRequestView[];
  /** Fetches the kept messages of this step's debate; absent where the panel is shown without a server. */
  readonly loadDiscussion?: () => Promise<DiscussionView | undefined>;
}

/**
 * A selected step: its header, the tries in tabs, what happened in the shown try, its output in a bounded box and what
 * happens if it fails (AC-09 to AC-14). The panel is keyed by step, so a new step starts on its own default try.
 */
export function StepPanel(props: StepPanelProps): ReactElement {
  const { node, structureKnown, retriedBy, now, ownershipRequests, loadDiscussion } = props;
  const step = node.step;
  const status = step?.status ?? 'PENDING';
  const look = stepLook(status);
  const time = step === undefined ? undefined : stepTime(step, now);
  const heading =
    status === 'PENDING'
      ? messages.step.willHappen
      : look.tone === 'running'
        ? messages.step.happening
        : messages.step.happened;
  const live = look.tone === 'running';

  const attempts = step === undefined ? { tabs: [], shown: undefined } : attemptsOf(step);
  const [chosen, setChosen] = useState<number | undefined>(undefined);
  const shown = attempts.tabs.some((tab) => tab.attempt === chosen) ? chosen : attempts.shown;
  const tab = attempts.tabs.find((candidate) => candidate.attempt === shown);
  const [jump, setJump] = useState<{ readonly spanId: string; readonly token: number } | undefined>(
    undefined,
  );
  const panelId = `try-panel-${node.id}`;
  const out = step === undefined ? undefined : attemptOutput(step, tab);
  const line = jump === undefined ? undefined : out?.anchors[jump.spanId];
  const token = jump?.token ?? 0;
  const focus = useMemo(() => (line === undefined ? undefined : { line, token }), [line, token]);
  const outputTitle = messages.viewer.region;
  const thought =
    tab === undefined
      ? step === undefined
        ? ''
        : [...step.thoughts, ...(step.partialThought === '' ? [] : [step.partialThought])].join('\n')
      : (tab.thought ?? '');

  const content = [
    h(
      Section,
      { key: 'happened', title: heading },
      ...happened(node, tab, jump?.spanId, (spanId) =>
        setJump((now) => ({ spanId, token: (now?.token ?? 0) + 1 })),
      ),
    ),
    tab?.reason === undefined
      ? null
      : h(
          Section,
          { key: 'reason', title: messages.step.reason },
          h('p', { className: 'try-reason' }, tab.reason),
        ),
    h(
      Section,
      {
        key: 'output',
        title:
          live && tab?.latest !== false
            ? `${messages.step.output} (${messages.step.outputLive})`
            : messages.step.output,
      },
      h(OutputOf, { step, tab, title: outputTitle, focus }),
      thoughtOf(thought),
    ),
    h('p', { key: 'policy', className: 'policy' }, failurePolicySentence(node.onFailure, structureKnown)),
    retriedBy.length > 0
      ? h('p', { key: 'retried', className: 'muted' }, messages.step.targetOf(retriedBy.join(', ')))
      : null,
  ];

  return h(
    'article',
    { className: 'panel inspector', 'aria-labelledby': 'step-title' },
    h(
      'h3',
      { id: 'step-title' },
      node.id,
      h(StateChip, { look }),
      time === undefined ? null : h('span', { className: 'muted' }, time),
      tab !== undefined && attempts.tabs.length > 0
        ? h('span', { className: 'muted' }, messages.step.tryOf(tab.attempt, attempts.tabs.length))
        : null,
    ),
    attempts.tabs.length > 1
      ? h(TryTabs, { tabs: attempts.tabs, shown, panelId, onChange: setChosen })
      : null,
    h(
      'div',
      {
        id: panelId,
        ...(attempts.tabs.length > 1
          ? { role: 'tabpanel', 'aria-labelledby': `${panelId}-tab-${shown ?? ''}`, tabIndex: -1 }
          : {}),
      },
      ...content,
    ),
    ownershipRequests !== undefined && ownershipRequests.length > 0
      ? h(
          Section,
          { title: messages.step.ownershipTitle },
          h(
            'ul',
            null,
            ...ownershipRequests.map((req) =>
              h('li', { key: req.id }, messages.step.ownershipLine(req.id, req.owner, req.status)),
            ),
          ),
        )
      : null,
    step?.consensus !== undefined && loadDiscussion !== undefined
      ? h(Discussion, { key: node.id, load: loadDiscussion })
      : null,
  );
}

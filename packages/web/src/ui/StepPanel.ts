import {
  type DiscussionView,
  formatOutputBlockHeader,
  type ModelNotice,
  modelNotices,
  type OwnershipRequestView,
  outputBlockHeaders,
  type StepFailureRoute,
  type StepView,
} from '@indaba/core';
import { createElement as h, type ReactElement, type ReactNode, useState } from 'react';
import { between, formatCallCost, formatDuration, formatTokens } from '../format.js';
import { type GraphNode, retriesUsed } from '../graph-model.js';
import { messages } from '../messages.js';
import { stepLook } from '../status.js';
import { Discussion } from './Discussion.js';
import { Markdown, SourceToggle } from './Markdown.js';
import { Section, StateChip } from './parts.js';
import { stepTime } from './RunGraph.js';

/** Lines of output shown in the panel; the rest stays in the server's log. */
export const OUTPUT_LINES_SHOWN = 200;

/** What happens if the step fails, in plain words, from the route the run recorded. */
export function failureSentence(
  route: StepFailureRoute | undefined,
  step: StepView | undefined,
  structureKnown: boolean,
): string {
  if (!structureKnown) {
    return messages.step.failUnknown;
  }
  if (route === undefined || route.action === 'fail') {
    return messages.step.failFails;
  }
  if (route.action === 'escalate') {
    return messages.step.failEscalates;
  }
  if (route.action === 'retry_step' && route.target !== undefined) {
    return messages.step.failRetry(route.target, route.maxRetries, retriesUsed(step, route));
  }
  return messages.step.failOther(route.action);
}

function CommandsTable(props: { readonly step: StepView }): ReactElement {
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
          h('th', { scope: 'col' }, messages.step.command),
          h('th', { scope: 'col', className: 'narrow-hide' }, messages.step.runner),
          h('th', { scope: 'col', className: 'num' }, messages.step.exitCode),
          h('th', { scope: 'col', className: 'num' }, messages.run.time),
        ),
      ),
      h(
        'tbody',
        null,
        ...props.step.runners.map((runner, index) => {
          const ms = between(runner.startedAt, runner.endedAt);
          return h(
            'tr',
            { key: runner.spanId },
            h('td', null, String(index + 1)),
            h('td', { className: 'narrow-hide' }, runner.name),
            h('td', { className: 'num' }, runner.exitCode === undefined ? '–' : String(runner.exitCode)),
            h('td', { className: 'num' }, ms === undefined ? '–' : formatDuration(ms)),
          );
        }),
      ),
    ),
  );
}

function RunnersTable(props: { readonly step: StepView }): ReactElement {
  if (props.step.runners.every((runner) => runner.operation === 'execute_tool')) {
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
        ...props.step.runners.map((runner) =>
          h(
            'tr',
            { key: runner.spanId },
            h('td', null, runner.name),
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

/**
 * The tries of a step, as a list: each try's result and time on one line, and why it failed under it. A reason can be
 * long (a command's last output), so it gets the full width rather than a table column, on a phone as on a desktop.
 */
function TriesList(props: { readonly step: StepView }): ReactElement {
  return h(
    'ol',
    { className: 'tries' },
    ...props.step.history.map((attempt) => {
      const ms = between(attempt.startedAt, attempt.endedAt);
      return h(
        'li',
        { key: attempt.attempt },
        h(
          'p',
          { className: 'try-line' },
          h('b', null, messages.run.tryLabel(attempt.attempt)),
          h(StateChip, { look: stepLook(attempt.outcome) }),
          h('span', { className: 'muted' }, ms === undefined ? '–' : formatDuration(ms)),
        ),
        attempt.reason === undefined ? null : h('p', { className: 'try-reason' }, attempt.reason),
      );
    }),
  );
}

function happened(node: GraphNode): ReactNode[] {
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
  if (step !== undefined && step.runners.length > 0) {
    parts.push(h(RunnersTable, { key: 'runners', step }));
  } else if (step !== undefined && step.status !== 'PENDING') {
    parts.push(h('p', { key: 'none', className: 'muted' }, messages.step.noRunnerYet));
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
const isReply = (step: StepView): boolean =>
  step.runners.some((runner) => runner.operation === 'invoke_agent');

/** Text from a run, drawn from its Markdown or, when `source` is on, shown as written. React escapes both. */
function textOf(text: string, drawn: boolean): ReactElement {
  return drawn ? h(Markdown, { text }) : h('pre', { 'aria-live': 'off', tabIndex: 0 }, text);
}

/**
 * The newest lines of a reply, for drawing. A cut that drops the opening line of a code fence would make the closing line
 * open one that swallows the rest, so an odd number of fence lines gets one in front.
 */
export function tailForMarkdown(lines: readonly string[], limit: number): string[] {
  const kept = lines.slice(-limit);
  if (kept.length === lines.length) {
    return [...kept];
  }
  const fences = kept.filter((line) => /^ {0,3}(```|~~~)/u.test(line)).length;
  return fences % 2 === 1 ? ['```', ...kept] : [...kept];
}

/** The output of the selected step, with the switch between its drawn and its source view (AC-13). */
function Output(props: { readonly step: StepView | undefined }): ReactElement {
  const [source, setSource] = useState(false);
  return outputOf(props.step, source, setSource);
}

function outputOf(
  step: StepView | undefined,
  source = true,
  onSource: (source: boolean) => void = () => undefined,
): ReactElement {
  if (step === undefined) {
    return h('p', { className: 'muted' }, messages.step.outputNothing);
  }
  if (step.output.length === 0 && step.partialLine === '') {
    // A call that printed nothing can still have run another model than the one asked for.
    return h(
      'div',
      null,
      ...noticesOf(modelNotices(step)),
      h('p', { className: 'muted' }, messages.step.outputNothing),
    );
  }
  const headers = outputBlockHeaders(step);
  if (headers.some((header) => header !== undefined)) {
    return callsOf(step, headers, source, onSource);
  }
  const lines = step.output.slice(-OUTPUT_LINES_SHOWN);
  const cut = step.outputTruncated || step.output.length > lines.length;
  const shownLines = isReply(step) && !source ? tailForMarkdown(step.output, OUTPUT_LINES_SHOWN) : lines;
  const text = [...shownLines, ...(step.partialLine === '' ? [] : [step.partialLine])].join('\n');
  return h(
    'div',
    null,
    ...noticesOf(modelNotices(step)),
    cut ? h('p', { className: 'muted' }, messages.step.outputCut) : null,
    isReply(step) ? h(SourceToggle, { source, onChange: onSource }) : null,
    // Text from a run is shown as text: React escapes it, and the server has already dropped escape sequences (AC-16).
    textOf(text, isReply(step) && !source),
  );
}

/**
 * The output of a step of several calls, a debate: each call under a heading that names its participant, runner, model,
 * round and message type (specs/message-rendering, AC-05). The newest `OUTPUT_LINES_SHOWN` lines are shown, counted
 * across the calls.
 */
function callsOf(
  step: StepView,
  headers: ReturnType<typeof outputBlockHeaders>,
  source: boolean,
  onSource: (source: boolean) => void,
): ReactElement {
  const blocks = step.blocks ?? [];
  const notices = modelNotices(step);
  let room = OUTPUT_LINES_SHOWN;
  const shown: ReactElement[] = [];
  for (let index = blocks.length - 1; index >= 0 && room > 0; index -= 1) {
    const block = blocks[index];
    const header = headers[index];
    if (block === undefined || header === undefined) {
      continue;
    }
    const all = [...block.lines, ...(block.partialLine === '' ? [] : [block.partialLine])];
    if (all.every((line) => line.trim() === '')) {
      continue;
    }
    const lines = isReply(step) && !source ? tailForMarkdown(all, room) : all.slice(-room);
    room -= Math.min(room, all.length);
    shown.unshift(
      h(
        'section',
        { key: block.spanId, className: 'call' },
        // Text from a run is shown as text: React escapes it, and the server has already dropped escape sequences.
        h('h5', null, formatOutputBlockHeader(header, false)),
        ...noticesOf(notices.filter((n) => n.spanId === block.spanId)),
        textOf(lines.join('\n'), isReply(step) && !source),
      ),
    );
  }
  const dropped = step.blocksDropped ?? 0;
  const cut = step.outputTruncated || room <= 0;
  // A notice whose call is not shown here stays visible above the calls.
  const placed = new Set(shown.map((section) => section.key));
  return h(
    'div',
    null,
    isReply(step) ? h(SourceToggle, { source, onChange: onSource }) : null,
    ...noticesOf(notices.filter((n) => !placed.has(n.spanId))),
    dropped > 0 ? h('p', { className: 'muted' }, messages.step.callsDropped(dropped)) : null,
    cut ? h('p', { className: 'muted' }, messages.step.outputCut) : null,
    ...shown,
  );
}

/** The model's reasoning, shut by default and apart from the output. Plain text only, like the output. */
function thoughtOf(step: StepView | undefined): ReactElement | null {
  if (step === undefined || (step.thoughts.length === 0 && step.partialThought === '')) {
    return null;
  }
  const lines = step.thoughts.slice(-OUTPUT_LINES_SHOWN);
  const text = [...lines, ...(step.partialThought === '' ? [] : [step.partialThought])].join('\n');
  return h(
    'details',
    { className: 'reasoning' },
    h('summary', null, messages.step.reasoning),
    h('p', { className: 'muted' }, messages.step.reasoningHint),
    h('pre', { 'aria-live': 'off', tabIndex: 0 }, text),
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

/** A selected step: what happened in it, what happens if it fails, its tries and its output. */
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

  return h(
    'article',
    { className: 'panel inspector', 'aria-labelledby': 'step-title' },
    h(
      'h3',
      { id: 'step-title' },
      node.id,
      h(StateChip, { look }),
      time === undefined ? null : h('span', { className: 'muted' }, time),
      step !== undefined && step.attempts > 1
        ? h('span', { className: 'muted' }, messages.run.tryLabel(step.attempts))
        : null,
    ),
    h(Section, { title: heading }, ...happened(node)),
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
    h(
      Section,
      { title: messages.step.ifFails },
      h('p', null, failureSentence(node.onFailure, step, structureKnown)),
      retriedBy.length > 0
        ? h('p', { className: 'muted' }, messages.step.targetOf(retriedBy.join(', ')))
        : null,
    ),
    step !== undefined && step.history.length > 1
      ? h(Section, { title: messages.step.tries }, h(TriesList, { step }))
      : null,
    h(
      Section,
      { title: live ? `${messages.step.output} (${messages.step.outputLive})` : messages.step.output },
      h(Output, { step }),
      thoughtOf(step),
    ),
  );
}

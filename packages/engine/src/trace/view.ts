import {
  type AttemptView,
  type OutputBlockView,
  type OwnershipRequestView,
  type RunnerView,
  type RunResumeLink,
  type RunState,
  type RunStatus,
  resumeStepReason,
  type SkippedRunnerView,
  type StepStructure,
  type StepView,
  Tracer,
} from '@indaba/core';
import { isRunId, type RunRecord, type SpanEndedRecord, type SpanStartedRecord } from './records.js';
import { sanitize } from './sanitize.js';
import { EXPANSION_STRUCTURE_ATTRIBUTE, readStructure, WORKFLOW_STRUCTURE_ATTRIBUTE } from './structure.js';

export type {
  AttemptView,
  OutputBlockView,
  OwnershipRequestView,
  RunnerView,
  RunState,
  SkippedRunnerView,
  StepView,
};

/**
 * What a run looks like at one moment, built by feeding it records one at a time. Pure: the same records in
 * the same order always give the same state, and no record, however odd, makes it throw. The plain run view and
 * the terminal UI both render this and nothing else.
 */

/** Lines of output kept per step; older ones are dropped. */
export const MAX_OUTPUT_LINES = 500;
/** Longest line kept; the rest is cut. */
export const MAX_LINE_CHARS = 2000;
/** Records the view could not understand that are kept for display. */
export const MAX_NOTES = 20;

/** The attempts kept per step; `StepView.attempts` still counts them all. */
export const MAX_ATTEMPTS_KEPT = 20;

/**
 * Blocks of output kept per step, one per runner call (specs/message-rendering, AC-02); older ones are dropped. A display
 * bound chosen to hold 25 rounds of a debate of four agents, not a measurement. Their lines together stay within
 * `MAX_OUTPUT_LINES`.
 */
export const MAX_OUTPUT_BLOCKS = 100;

/** The most reused step ids kept for a resumed run's view. A display bound, not a measurement. */
const MAX_REUSED_KEPT = 500;

/** The run a root span says it continues; undefined for an ordinary run or a record that cannot be believed. */
function resumeLink(attributes: Readonly<Record<string, unknown>>): RunResumeLink | undefined {
  const from = attributes['indaba.run.resumed_from'];
  if (typeof from !== 'string' || !isRunId(from)) {
    return undefined;
  }
  const step = attributes['indaba.run.resume.step'];
  const depth = attributes['indaba.run.resume.depth'];
  return {
    from,
    step: typeof step === 'string' ? step : '',
    reused: [],
    depth: typeof depth === 'number' && Number.isFinite(depth) ? depth : 1,
  };
}

/**
 * The structure after an expansion (specs/step-fanout, AC-07): what an earlier expansion of the same step added is replaced by
 * what this one added, and each step that waited for the expanded step also waits for every step added. Pure.
 */
export function mergeExpansion(
  structure: readonly StepStructure[],
  template: string,
  added: readonly StepStructure[],
): readonly StepStructure[] {
  const kept = structure.filter((step) => step.expandedFrom !== template);
  const addedIds = added.map((step) => step.id);
  const live = new Set([...kept.map((step) => step.id), ...addedIds]);
  const widened = kept.map((step) =>
    step.dependsOn.includes(template)
      ? {
          ...step,
          dependsOn: [...new Set([...step.dependsOn.filter((id) => live.has(id)), ...addedIds])],
        }
      : { ...step, dependsOn: step.dependsOn.filter((id) => live.has(id)) },
  );
  return [...widened, ...added.map((step) => ({ ...step, expandedFrom: template }))];
}

export function emptyRun(): RunState {
  return {
    traceId: undefined,
    taskId: undefined,
    workflow: undefined,
    status: 'running',
    startedAt: undefined,
    endedAt: undefined,
    lastAt: undefined,
    steps: [],
    structure: undefined,
    cost: { usd: 0, unknown: 0, calls: 0 },
    reasoningTokens: null,
    notes: [],
    owners: {},
  };
}

const WORKFLOW_STATUS = 'indaba.workflow.status';
const STATUS_OF: Readonly<Record<string, RunStatus>> = {
  COMPLETED: 'completed',
  FAILED: 'failed',
  ESCALATED: 'escalated',
  CANCELLED: 'cancelled',
};

function newStep(id: string): StepView {
  return {
    id,
    status: 'PENDING',
    attempts: 0,
    history: [],
    reason: undefined,
    startedAt: undefined,
    endedAt: undefined,
    runners: [],
    skipped: [],
    toolCalls: {},
    permissions: { allowed: 0, rejected: 0 },
    consensus: undefined,
    output: [],
    partialLine: '',
    blocks: [],
    blocksDropped: 0,
    outputTruncated: false,
    thoughts: [],
    partialThought: '',
  };
}

function withStep(state: RunState, id: string, change: (step: StepView) => StepView): RunState {
  const found = state.steps.some((s) => s.id === id);
  const steps = found
    ? state.steps.map((s) => (s.id === id ? change(s) : s))
    : [...state.steps, change(newStep(id))];
  return { ...state, steps };
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

/** The most characters of a call's label kept in the run view. */
const MAX_LABEL_CHARS = 200;

/** The label of a call, cleaned the way output is and cut: a command line from a trace is untrusted text. */
function label(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const clean = sanitize(value).trim();
  if (clean === '') {
    return undefined;
  }
  return clean.length > MAX_LABEL_CHARS ? `${clean.slice(0, MAX_LABEL_CHARS - 1)}…` : clean;
}

function number(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function note(state: RunState, message: string): RunState {
  const cut = message.length > 200 ? `${message.slice(0, 200)}...` : message;
  return { ...state, notes: [...state.notes, cut].slice(-MAX_NOTES) };
}

function startedSpan(state: RunState, record: SpanStartedRecord): RunState {
  const base: RunState = { ...state, lastAt: record.at };

  if (record.parentSpanId === undefined) {
    const named =
      text(record.attributes['indaba.workflow.name']) ?? record.name.replace(/^indaba\.task\s+/, '');
    const resume = resumeLink(record.attributes);
    return {
      ...base,
      ...(resume === undefined ? {} : { resume }),
      traceId: record.traceId,
      taskId: text(record.attributes['indaba.task.id']),
      workflow: named,
      structure: readStructure(record.attributes[WORKFLOW_STRUCTURE_ATTRIBUTE]),
      startedAt: record.at,
      status: 'running',
      owners: { ...base.owners, [record.spanId]: { kind: 'root', stepId: undefined } },
    };
  }

  // A step expanded into more steps (specs/step-fanout, AC-07): the graph gains them, under the step that was expanded.
  if (record.name.startsWith('expansion ')) {
    const template = record.name.slice('expansion '.length);
    const added = readStructure(
      record.attributes[EXPANSION_STRUCTURE_ATTRIBUTE],
      new Set(base.structure?.map((step) => step.id) ?? []),
    );
    return base.structure === undefined || added === undefined
      ? base
      : { ...base, structure: mergeExpansion(base.structure, template, added) };
  }

  if (record.name.startsWith('step ')) {
    const id = record.name.slice('step '.length);
    return withStep(
      { ...base, owners: { ...base.owners, [record.spanId]: { kind: 'step', stepId: id } } },
      id,
      (step) => ({ ...step, startedAt: step.startedAt ?? record.at }),
    );
  }

  // A step put back to wait for another (AC-13): the span lasts as long as the wait and names the step waited for.
  if (record.name === 'indaba.step.wait') {
    const waiting = text(record.attributes['indaba.step.id']);
    const blocker = text(record.attributes['indaba.wait.blocker']);
    if (waiting !== undefined && blocker !== undefined) {
      return withStep(
        { ...base, owners: { ...base.owners, [record.spanId]: { kind: 'wait', stepId: waiting } } },
        waiting,
        (step) => ({ ...step, waitingFor: blocker }),
      );
    }
  }

  // An owner call answering a change request (specs/path-ownership, AC-16, AC-17).
  if (record.name === 'indaba.ownership.call') {
    const id = text(record.attributes['indaba.ownership.request']) ?? record.spanId;
    const ownerRole = text(record.attributes['indaba.ownership.owner']) ?? '?';
    const requester = text(record.attributes['indaba.ownership.requester']) ?? '?';
    const existing = base.ownershipRequests ?? [];
    const entry: OwnershipRequestView = {
      id,
      stepId: requester,
      owner: ownerRole,
      status: 'open',
      startedAt: record.at,
      endedAt: undefined,
    };
    const next = existing.some((item) => item.id === id)
      ? existing.map((item) => (item.id === id ? entry : item))
      : [...existing, entry];
    return {
      ...base,
      ownershipRequests: next,
      owners: { ...base.owners, [record.spanId]: { kind: 'ownership', stepId: id } },
    };
  }

  const parent = base.owners[record.parentSpanId];
  if (parent?.kind === 'ownership') {
    return { ...base, owners: { ...base.owners, [record.spanId]: { kind: 'runner', stepId: undefined } } };
  }
  if (parent?.kind === 'step' && parent.stepId !== undefined) {
    const space = record.name.indexOf(' ');
    const operation = space < 0 ? record.name : record.name.slice(0, space);
    const named =
      text(record.attributes['indaba.runner']) ?? (space < 0 ? record.name : record.name.slice(space + 1));
    const labelled = label(record.attributes['indaba.label']);
    const runner: RunnerView = {
      spanId: record.spanId,
      name: named,
      ...(labelled === undefined ? {} : { label: labelled }),
      operation,
      status: 'running',
      startedAt: record.at,
      endedAt: undefined,
      exitCode: undefined,
      model: undefined,
      costUsd: undefined,
      inputTokens: undefined,
      outputTokens: undefined,
      round: number(record.attributes[Tracer.ATTR_MESH_ROUND]),
      participant: text(record.attributes[Tracer.ATTR_MESH_PARTICIPANT]),
    };
    const stepId = parent.stepId;
    return withStep(
      { ...base, owners: { ...base.owners, [record.spanId]: { kind: 'runner', stepId } } },
      stepId,
      (step) => openBlock({ ...step, runners: [...step.runners, runner] }, record.spanId),
    );
  }

  return { ...base, owners: { ...base.owners, [record.spanId]: { kind: 'other', stepId: parent?.stepId } } };
}

function countEvents(events: SpanEndedRecord['events']): {
  toolCalls: Record<string, number>;
  allowed: number;
  rejected: number;
} {
  const toolCalls: Record<string, number> = {};
  let allowed = 0;
  let rejected = 0;
  for (const event of events) {
    const a = event.attributes;
    if (event.name === 'indaba.acp.tool_call') {
      const status = text(a['acp.tool.status']);
      if (status === 'completed' || status === 'failed') {
        const kind = text(a['acp.tool.kind']) ?? 'other';
        toolCalls[kind] = (toolCalls[kind] ?? 0) + 1;
      }
    }
    if (event.name === 'indaba.acp.permission') {
      if (text(a['acp.permission.decision']) === 'allowed') {
        allowed += 1;
      } else {
        rejected += 1;
      }
    }
  }
  return { toolCalls, allowed, rejected };
}

function endedSpan(state: RunState, record: SpanEndedRecord): RunState {
  const base: RunState = { ...state, lastAt: record.at };
  const owner = base.owners[record.spanId];
  const attributes = record.attributes;

  if (owner?.kind === 'root') {
    const named = text(attributes[WORKFLOW_STATUS]);
    return {
      ...base,
      endedAt: record.at,
      status: named === undefined ? 'unknown' : (STATUS_OF[named] ?? 'unknown'),
    };
  }

  if (owner?.kind === 'step' && owner.stepId !== undefined) {
    const outcome = text(attributes['indaba.consensus.outcome']);
    const rounds = number(attributes['indaba.consensus.rounds']);
    const skipped = record.events
      .filter((e) => e.name === 'indaba.runner.skipped')
      .map((e) => ({
        runner: text(e.attributes['indaba.runner']) ?? '?',
        reason: text(e.attributes['indaba.runner.skip_reason']) ?? '',
      }));
    return withStep(base, owner.stepId, (step) => ({
      ...step,
      endedAt: record.at,
      skipped: [...step.skipped, ...skipped],
      consensus: outcome === undefined ? step.consensus : { outcome, rounds: rounds ?? 0 },
    }));
  }

  if (owner?.kind === 'wait' && owner.stepId !== undefined) {
    return withStep(base, owner.stepId, (step) => ({ ...step, waitingFor: undefined }));
  }

  if (owner?.kind === 'ownership' && owner.stepId !== undefined) {
    const raw = text(attributes['indaba.ownership.outcome']);
    const status: OwnershipRequestView['status'] =
      raw === 'accepted' || raw === 'rejected' || raw === 'failed' || raw === 'withdrawn' ? raw : 'failed';
    const existing = base.ownershipRequests ?? [];
    return {
      ...base,
      ownershipRequests: existing.map((item) =>
        item.id === owner.stepId ? { ...item, status, endedAt: record.at } : item,
      ),
    };
  }

  if (owner?.kind === 'runner' && owner.stepId === undefined) {
    const cost = number(attributes['indaba.cost.usd']);
    const reasoning = number(attributes['indaba.usage.reasoning_tokens']);
    const operation = text(attributes[Tracer.ATTR_OPERATION]) ?? 'invoke_agent';
    const priced = operation === 'execute_tool' ? undefined : cost;
    const unknownAdded = operation === 'execute_tool' || cost !== undefined ? 0 : 1;
    return {
      ...base,
      reasoningTokens:
        reasoning === undefined ? base.reasoningTokens : (base.reasoningTokens ?? 0) + reasoning,
      cost: {
        usd: base.cost.usd + (priced ?? 0),
        unknown: base.cost.unknown + unknownAdded,
        calls: base.cost.calls + (operation === 'execute_tool' ? 0 : 1),
      },
    };
  }

  if (owner?.kind === 'runner' && owner.stepId !== undefined) {
    const cost = number(attributes['indaba.cost.usd']);
    const counted = countEvents(record.events);
    const exit = number(attributes['indaba.exit_code']);
    const reasoning = number(attributes['indaba.usage.reasoning_tokens']);
    const stepId = owner.stepId;
    const operation = base.steps
      .find((s) => s.id === stepId)
      ?.runners.find((r) => r.spanId === record.spanId)?.operation;
    // A shell command costs nothing worth reporting; an agent whose cost is not known counts as unknown.
    const priced = operation === 'execute_tool' ? undefined : cost;
    const unknownAdded = operation === 'execute_tool' || cost !== undefined ? 0 : 1;
    // A call's last line ends with the call, so the next call's output starts on a line of its own.
    const withRunner = withStep(base, stepId, (step) => ({
      ...closeLines(closeBlock(step, record.spanId)),
      runners: step.runners.map((r) =>
        r.spanId === record.spanId
          ? {
              ...r,
              status: record.status === 'error' ? 'error' : 'ok',
              endedAt: record.at,
              exitCode: exit,
              // The model that ran; a trace written before gen_ai.response.model holds it in gen_ai.request.model.
              model: text(attributes['gen_ai.response.model']) ?? text(attributes['gen_ai.request.model']),
              ...(text(attributes['gen_ai.response.model']) === undefined
                ? {}
                : { requestedModel: text(attributes['gen_ai.request.model']) }),
              costUsd: cost,
              inputTokens: number(attributes['gen_ai.usage.input_tokens']),
              outputTokens: number(attributes['gen_ai.usage.output_tokens']),
              reasoningTokens: reasoning,
            }
          : r,
      ),
      toolCalls: mergeCounts(step.toolCalls, counted.toolCalls),
      permissions: {
        allowed: step.permissions.allowed + counted.allowed,
        rejected: step.permissions.rejected + counted.rejected,
      },
    }));
    return {
      ...withRunner,
      reasoningTokens:
        reasoning === undefined ? withRunner.reasoningTokens : (withRunner.reasoningTokens ?? 0) + reasoning,
      cost: {
        usd: withRunner.cost.usd + (priced ?? 0),
        unknown: withRunner.cost.unknown + unknownAdded,
        calls: withRunner.cost.calls + (operation === 'execute_tool' ? 0 : 1),
      },
    };
  }

  return base;
}

function mergeCounts(
  current: Readonly<Record<string, number>>,
  added: Readonly<Record<string, number>>,
): Readonly<Record<string, number>> {
  const out: Record<string, number> = { ...current };
  for (const [kind, n] of Object.entries(added)) {
    out[kind] = (out[kind] ?? 0) + n;
  }
  return out;
}

/** The most reasoning text kept on one attempt; the newest is kept. */
const MAX_ATTEMPT_THOUGHT_CHARS = 4000;

function appendThought(step: StepView, chunk: string): StepView {
  const parts = (step.partialThought + chunk).split('\n');
  const partial = parts.pop() ?? '';
  const complete = parts.map((line) => (line.length > MAX_LINE_CHARS ? line.slice(0, MAX_LINE_CHARS) : line));
  const thoughts =
    complete.length === 0 ? step.thoughts : [...step.thoughts, ...complete].slice(-MAX_OUTPUT_LINES);
  const open = step.history.at(-1);
  const history =
    open === undefined
      ? step.history
      : [
          ...step.history.slice(0, -1),
          { ...open, thought: ((open.thought ?? '') + chunk).slice(-MAX_ATTEMPT_THOUGHT_CHARS) },
        ];
  return {
    ...step,
    thoughts,
    history,
    partialThought: partial.length > MAX_LINE_CHARS ? partial.slice(0, MAX_LINE_CHARS) : partial,
  };
}

/** The step with its open output and reasoning lines ended, as a finished call leaves them. */
function closeLines(step: StepView): StepView {
  const output = step.partialLine === '' ? step : appendOutput(step, '\n');
  return output.partialThought === '' ? output : appendThought(output, '\n');
}

function cutLine(line: string): string {
  return line.length > MAX_LINE_CHARS ? line.slice(0, MAX_LINE_CHARS) : line;
}

/** A new, empty block for a call that has just started, at the end (AC-01). */
function openBlock(step: StepView, spanId: string): StepView {
  const blocks = step.blocks ?? [];
  return blocks.some((b) => b.spanId === spanId)
    ? step
    : boundBlocks({ ...step, blocks: [...blocks, { spanId, lines: [], partialLine: '' }] }, spanId);
}

/** The call's block with its open line ended, as a finished call leaves it. */
function closeBlock(step: StepView, spanId: string): StepView {
  const block = (step.blocks ?? []).find((b) => b.spanId === spanId);
  return block === undefined || block.partialLine === '' ? step : appendToBlock(step, spanId, '\n');
}

/** Output of a call goes to its own block; a call with no block yet (an odd trace) gets one at the end. */
function appendToBlock(step: StepView, spanId: string, chunk: string): StepView {
  const blocks = step.blocks ?? [];
  const at = blocks.findIndex((b) => b.spanId === spanId);
  const block: OutputBlockView = blocks[at] ?? { spanId, lines: [], partialLine: '' };
  const parts = (block.partialLine + chunk).split('\n');
  const partial = parts.pop() ?? '';
  const complete = parts.map(cutLine);
  const next: OutputBlockView = {
    spanId,
    lines: complete.length === 0 ? block.lines : [...block.lines, ...complete],
    partialLine: cutLine(partial),
  };
  const list = at < 0 ? [...blocks, next] : blocks.map((b, i) => (i === at ? next : b));
  return boundBlocks({ ...step, blocks: list }, spanId);
}

/**
 * Keeps the blocks within both bounds (AC-02): the oldest lines go first, a block emptied that way goes with them, and
 * past `MAX_OUTPUT_BLOCKS` the oldest blocks go. The block being written (`keep`) is never removed for being empty.
 */
function boundBlocks(step: StepView, keep: string): StepView {
  let excess = (step.blocks ?? []).reduce((sum, b) => sum + b.lines.length, 0) - MAX_OUTPUT_LINES;
  let dropped = step.blocksDropped ?? 0;
  const kept: OutputBlockView[] = [];
  for (const block of step.blocks ?? []) {
    if (excess <= 0 || block.lines.length === 0) {
      kept.push(block);
      continue;
    }
    const cut = Math.min(excess, block.lines.length);
    excess -= cut;
    const lines = block.lines.slice(cut);
    if (lines.length === 0 && block.partialLine === '' && block.spanId !== keep) {
      dropped += 1;
      continue;
    }
    kept.push({ ...block, lines });
  }
  const over = Math.max(0, kept.length - MAX_OUTPUT_BLOCKS);
  return { ...step, blocks: kept.slice(over), blocksDropped: dropped + over };
}

function appendOutput(step: StepView, chunk: string): StepView {
  const parts = (step.partialLine + chunk).split('\n');
  const partial = parts.pop() ?? '';
  const complete = parts.map((line) => (line.length > MAX_LINE_CHARS ? line.slice(0, MAX_LINE_CHARS) : line));
  const output = complete.length === 0 ? step.output : [...step.output, ...complete].slice(-MAX_OUTPUT_LINES);
  return {
    ...step,
    output,
    partialLine: partial.length > MAX_LINE_CHARS ? partial.slice(0, MAX_LINE_CHARS) : partial,
  };
}

const ATTEMPT_ENDS = new Set(['FAILED', 'ESCALATED', 'COMPLETED']);

/** The history after a step moved to `to`: a new attempt at `RUNNING`, otherwise the open one is brought up to date. */
function nextHistory(
  step: StepView,
  to: string,
  at: string,
  reason: string | undefined,
): readonly AttemptView[] {
  if (to === 'RUNNING') {
    const begun: AttemptView = {
      attempt: step.attempts + 1,
      startedAt: at,
      endedAt: undefined,
      outcome: 'RUNNING',
      reason: undefined,
    };
    return [...step.history, begun].slice(-MAX_ATTEMPTS_KEPT);
  }
  const open = step.history.at(-1);
  if (open === undefined || open.endedAt !== undefined) {
    return step.history;
  }
  const ends = ATTEMPT_ENDS.has(to);
  const updated: AttemptView = {
    ...open,
    outcome: to,
    endedAt: ends ? at : undefined,
    reason: ends ? reason : undefined,
  };
  return [...step.history.slice(0, -1), updated];
}

/**
 * One status record applied. In a resumed run a step that moves from `PENDING` to `COMPLETED` with the fixed reason did
 * not run here (specs/resume-run, AC-16); if the engine runs it after all, the mark goes.
 */
function stepMoved(state: RunState, record: Extract<RunRecord, { type: 'step_status' }>): RunState {
  const link = state.resume;
  const reused =
    link !== undefined &&
    record.from === 'PENDING' &&
    record.to === 'COMPLETED' &&
    record.reason === resumeStepReason(link.from);
  const runs = record.to === 'RUNNING';
  const moved = withStep({ ...state, lastAt: record.at }, record.stepId, (step) => {
    const { reused: before, ...rest } = step;
    const mark = reused ? { fromRun: link.from } : runs ? undefined : before;
    return {
      ...rest,
      ...(mark === undefined ? {} : { reused: mark }),
      status: record.to,
      attempts: runs ? step.attempts + 1 : step.attempts,
      history: nextHistory(step, record.to, record.at, record.reason),
      reason: runs ? undefined : (record.reason ?? step.reason),
    };
  });
  if (link === undefined || (!reused && !runs)) {
    return moved;
  }
  const others = link.reused.filter((id) => id !== record.stepId);
  const ids = reused ? [...others, record.stepId].slice(0, MAX_REUSED_KEPT) : others;
  return { ...moved, resume: { ...link, reused: ids } };
}

/** The next state after one more record. Never throws. */
export function reduceRun(state: RunState, record: RunRecord): RunState {
  switch (record.type) {
    case 'span_started':
      return startedSpan(state, record);
    case 'span_ended':
      return endedSpan(state, record);
    case 'step_status':
      return stepMoved(state, record);
    case 'output': {
      const owner = state.owners[record.spanId];
      if (owner?.stepId === undefined) {
        return { ...state, lastAt: record.at };
      }
      return withStep({ ...state, lastAt: record.at }, owner.stepId, (step) =>
        appendToBlock(appendOutput(step, record.text), record.spanId, record.text),
      );
    }
    case 'thought': {
      const owner = state.owners[record.spanId];
      if (owner?.stepId === undefined) {
        return { ...state, lastAt: record.at };
      }
      return withStep({ ...state, lastAt: record.at }, owner.stepId, (step) =>
        appendThought(step, record.text),
      );
    }
    case 'truncated': {
      const owner = state.owners[record.spanId];
      const marked: RunState = { ...state, lastAt: record.at };
      return owner?.stepId === undefined
        ? marked
        : withStep(marked, owner.stepId, (step) => ({ ...step, outputTruncated: true }));
    }
    case 'unknown':
      return note(state, record.text);
  }
}

/**
 * The steps under way now, in the run's order: running, or validating their guards. With the limit at 1 there is at most one;
 * with several (specs/parallel-steps, AC-30) every view shows each of them, and none of them may assume the one it first finds.
 */
export function activeSteps(state: RunState): readonly StepView[] {
  return state.steps.filter((step) => step.status === 'RUNNING' || step.status === 'VALIDATING');
}

/** The state after a whole list of records. */
export function reduceAll(records: readonly RunRecord[]): RunState {
  return records.reduce(reduceRun, emptyRun());
}

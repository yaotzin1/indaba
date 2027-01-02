import { open, readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import type { RunStatus, RunSummary } from '@indaba/core';
import { isRunId, parseRecord, type RunRecord } from './records.js';
import { reduceAll } from './view.js';

export type { RunStatus, RunSummary };

export interface TraceReaderOptions {
  /** How often `follow` looks for new lines. */
  readonly pollMs?: number;
  /** Replaces the wait between polls; resolves early when the signal aborts. Tests inject one. */
  readonly sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
}

const DEFAULT_POLL_MS = 100;
const WORKFLOW_STATUS = 'indaba.workflow.status';
const WORKFLOW_NAME = 'indaba.workflow.name';
const STATUS_OF: Readonly<Record<string, RunStatus>> = {
  COMPLETED: 'completed',
  FAILED: 'failed',
  ESCALATED: 'escalated',
  CANCELLED: 'cancelled',
};

export function defaultSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted === true) {
      resolve();
      return;
    }
    const timer = setTimeout(done, ms);
    function done(): void {
      clearTimeout(timer);
      signal?.removeEventListener('abort', done);
      resolve();
    }
    signal?.addEventListener('abort', done, { once: true });
  });
}

/** The attribute names the workflow; a span named `indaba.task <name>` does too, for runs recorded without it. */
function workflowName(attributes: Readonly<Record<string, unknown>>, spanName: string): string | undefined {
  const named = attributes[WORKFLOW_NAME];
  if (typeof named === 'string' && named !== '') {
    return named;
  }
  const fromSpan = spanName.match(/^indaba\.task\s+(.+)$/)?.[1];
  return fromSpan === undefined || fromSpan === '' ? undefined : fromSpan;
}

/** Where a run stands, from its records. A run is over when its root span has ended. */
export function summariseRun(records: readonly RunRecord[]): {
  startedAt: string | undefined;
  status: RunStatus;
  workflow: string | undefined;
} {
  const roots = new Set<string>();
  let startedAt: string | undefined;
  let workflow: string | undefined;
  let status: RunStatus = 'running';
  for (const record of records) {
    if (record.type === 'span_started' && record.parentSpanId === undefined) {
      roots.add(record.spanId);
      startedAt ??= record.at;
      workflow ??= workflowName(record.attributes, record.name);
    }
    if (record.type === 'span_ended' && roots.has(record.spanId)) {
      const named = record.attributes[WORKFLOW_STATUS];
      status = typeof named === 'string' ? (STATUS_OF[named] ?? 'unknown') : 'unknown';
    }
  }
  return { startedAt, status, workflow };
}

const STEP_ID = /^[A-Za-z0-9_.-]{1,128}$/;
const STOPPED_STATE: Readonly<Partial<Record<RunStatus, string>>> = {
  running: 'RUNNING',
  failed: 'FAILED',
  escalated: 'ESCALATED',
};

/**
 * The step a run is at or stopped at: the last step in the state that names the run's status (running, failed,
 * escalated), as the run's own steps say. Undefined when no step is in that state or its id is not a step id; never a guess.
 */
export function stoppedStep(
  status: RunStatus,
  steps: readonly { readonly id: string; readonly status: string }[],
): string | undefined {
  const state = STOPPED_STATE[status];
  if (state === undefined) {
    return undefined;
  }
  const found = steps.filter((step) => step.status === state).at(-1)?.id;
  return found !== undefined && STEP_ID.test(found) ? found : undefined;
}

/**
 * Records from a trace file written before the event stream existed: its lines are spans that have ended, so each
 * becomes a start and an end. There are no step states and no output in such a run.
 */
function recordsFromTrace(text: string): RunRecord[] {
  const out: RunRecord[] = [];
  for (const line of text.split('\n')) {
    if (line.trim() === '') {
      continue;
    }
    let span: unknown;
    try {
      span = JSON.parse(line);
    } catch {
      continue;
    }
    if (typeof span !== 'object' || span === null) {
      continue;
    }
    const s = span as Record<string, unknown>;
    if (typeof s.trace_id !== 'string' || typeof s.span_id !== 'string' || typeof s.name !== 'string') {
      continue;
    }
    const start = typeof s.start === 'string' ? s.start : '';
    const end = typeof s.end === 'string' ? s.end : start;
    const started = parseRecord(
      JSON.stringify({
        type: 'span_started',
        at: start,
        trace_id: s.trace_id,
        span_id: s.span_id,
        parent_span_id: s.parent_span_id,
        name: s.name,
        attributes: s.attributes,
      }),
    );
    const ended = parseRecord(
      JSON.stringify({
        type: 'span_ended',
        at: end,
        trace_id: s.trace_id,
        span_id: s.span_id,
        status: s.status,
        status_message: s.status_message,
        attributes: s.attributes,
        events: s.events,
      }),
    );
    out.push(started, ended);
  }
  return out;
}

/**
 * Reads a run's files into records. No UI imports: the plain command, the terminal UI and the future web app all
 * read through it. A line that is not a record becomes an `unknown` record; a half-written last line waits.
 */
export class TraceReader {
  private readonly pollMs: number;
  private readonly sleep: (ms: number, signal?: AbortSignal) => Promise<void>;

  constructor(
    private readonly directory: string,
    options: TraceReaderOptions = {},
  ) {
    this.pollMs = options.pollMs ?? DEFAULT_POLL_MS;
    this.sleep = options.sleep ?? defaultSleep;
  }

  private eventsFile(runId: string): string {
    return join(this.directory, `${runId}.events.jsonl`);
  }

  private traceFile(runId: string): string {
    return join(this.directory, `${runId}.jsonl`);
  }

  private check(runId: string): void {
    if (!isRunId(runId)) {
      throw new RangeError('A run id is lowercase hexadecimal.');
    }
  }

  /** Everything written so far. A run with no event file is read from its trace file, if it has one. */
  async readAll(runId: string): Promise<RunRecord[]> {
    this.check(runId);
    try {
      return completeLines(await readFile(this.eventsFile(runId), 'utf8')).map(parseRecord);
    } catch (error) {
      if (!isMissing(error)) {
        throw error;
      }
    }
    try {
      return recordsFromTrace(await readFile(this.traceFile(runId), 'utf8'));
    } catch (error) {
      if (!isMissing(error)) {
        throw error;
      }
      return [];
    }
  }

  /**
   * Records as they are written, from the first one, until the run's root span ends or the signal aborts. A file
   * that does not exist yet is waited for.
   */
  async *follow(runId: string, signal?: AbortSignal): AsyncGenerator<RunRecord> {
    this.check(runId);
    const file = this.eventsFile(runId);
    const decoder = new StringDecoder('utf8');
    const roots = new Set<string>();
    let offset = 0;
    let tail = '';

    while (signal?.aborted !== true) {
      const size = await sizeOf(file);
      if (size !== undefined && size < offset) {
        offset = 0; // the file was replaced by a shorter one: start over
        tail = '';
      }
      if (size !== undefined && size > offset) {
        const chunk = await readRange(file, offset, size);
        offset = size;
        const lines = (tail + decoder.write(chunk)).split('\n');
        tail = lines.pop() ?? '';
        for (const line of lines) {
          if (line === '') {
            continue;
          }
          const record = parseRecord(line);
          yield record;
          if (record.type === 'span_started' && record.parentSpanId === undefined) {
            roots.add(record.spanId);
          }
          if (record.type === 'span_ended' && roots.has(record.spanId)) {
            return;
          }
        }
        continue; // more may have arrived while this was read
      }
      await this.sleep(this.pollMs, signal);
    }
  }

  /** The runs in the directory, newest first. A run is whatever has a trace file or an event file. */
  async listRuns(): Promise<RunSummary[]> {
    let names: string[];
    try {
      names = await readdir(this.directory);
    } catch (error) {
      if (isMissing(error)) {
        return [];
      }
      throw error;
    }
    const ids = new Set<string>();
    for (const name of names) {
      const match = name.match(/^([0-9a-f]{1,64})(?:\.events)?\.jsonl$/);
      if (match?.[1] !== undefined) {
        ids.add(match[1]);
      }
    }

    const runs: { summary: RunSummary; time: number }[] = [];
    for (const runId of ids) {
      let records: RunRecord[];
      try {
        records = await this.readAll(runId);
      } catch {
        continue; // something named like a run that cannot be read (a folder, no permission) is not a run
      }
      const { startedAt, status, workflow } = summariseRun(records);
      // The reducer the run's own view uses, so the cost in the list is the cost on the run's screen.
      const { cost, endedAt, steps, resume } = reduceAll(records);
      const stoppedAt = stoppedStep(status, steps);
      const time = (await modified(this.eventsFile(runId))) ?? (await modified(this.traceFile(runId))) ?? 0;
      runs.push({
        summary: {
          runId,
          startedAt,
          status,
          workflow,
          cost,
          ...(endedAt === undefined ? {} : { endedAt }),
          ...(stoppedAt === undefined ? {} : { stoppedAt }),
          ...(resume === undefined ? {} : { resumedFrom: resume.from }),
        },
        time,
      });
    }
    return linked(
      runs
        .sort((a, b) => b.time - a.time || a.summary.runId.localeCompare(b.summary.runId))
        .map((r) => r.summary),
    );
  }
}

/** The most later runs a run of the list names (specs/resume-run, AC-30). */
const MAX_RESUMED_BY = 10;

/** Each run that others continued, told which they were, in the list's order: newest first. */
function linked(runs: readonly RunSummary[]): RunSummary[] {
  const later = new Map<string, string[]>();
  for (const run of runs) {
    if (run.resumedFrom !== undefined) {
      const ids = later.get(run.resumedFrom) ?? [];
      later.set(run.resumedFrom, ids);
      if (ids.length < MAX_RESUMED_BY) {
        ids.push(run.runId);
      }
    }
  }
  return runs.map((run) => {
    const resumedBy = later.get(run.runId);
    return resumedBy === undefined ? run : { ...run, resumedBy };
  });
}

/** The lines that are complete: a last line with no newline after it is still being written. */
export function completeLines(text: string): string[] {
  const lines = text.split('\n');
  lines.pop();
  return lines.filter((line) => line !== '');
}

export function isMissing(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT';
}

export async function sizeOf(file: string): Promise<number | undefined> {
  try {
    return (await stat(file)).size;
  } catch (error) {
    if (isMissing(error)) {
      return undefined;
    }
    throw error;
  }
}

async function modified(file: string): Promise<number | undefined> {
  try {
    return (await stat(file)).mtimeMs;
  } catch {
    return undefined;
  }
}

export async function readRange(file: string, from: number, to: number): Promise<Buffer> {
  const handle = await open(file, 'r');
  try {
    const buffer = Buffer.alloc(to - from);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, from);
    return buffer.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

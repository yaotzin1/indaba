import { lstat, mkdir, realpath, writeFile } from 'node:fs/promises';
import { join, posix } from 'node:path';
import {
  type Logger,
  MAX_TOOL_CALLS,
  noopLogger,
  type RunResult,
  type SpanAttributes,
  type ToolCallRecord,
  type ToolCallReport,
} from '@indaba/core';
import { isRunId } from './records.js';
import { sanitize } from './sanitize.js';

export const DEFAULT_MAX_REPLY_BYTES = 1024 * 1024;
export const DEFAULT_MAX_FIELD_CHARS = 2048;
/** Replies and tool records of one run, together. */
export const DEFAULT_MAX_CALL_RECORD_BYTES = 64 * 1024 * 1024;

/** The most paths one tool record holds. */
const MAX_PATHS = 20;
const CALLS_SUFFIX = '.calls';

export interface CallRecordInput {
  readonly traceId: string;
  readonly spanId: string;
  readonly workdir: string;
  readonly result: RunResult;
}

export interface CallRecorder {
  /** Never rejects. Resolves, after the files are written or have failed, to the span attributes to set. */
  record(input: CallRecordInput): Promise<SpanAttributes>;
}

export interface CallRecordWriterOptions {
  /** The trace folder. */
  readonly directory: string;
  /** Required: nothing is stored unredacted. */
  readonly redact: (text: string) => string;
  readonly logger?: Logger;
  readonly maxReplyBytes?: number;
  readonly maxFieldChars?: number;
  readonly maxRunBytes?: number;
}

type Attributes = Record<string, string | number | boolean>;

/** What is ready to be written: redacted and bounded. */
interface Prepared {
  readonly reply?: { readonly data: Buffer; readonly bytes: number; readonly cut: boolean };
  readonly tools?: { readonly data: Buffer; readonly cut: boolean };
}

/** The first `maxBytes` bytes of UTF-8 text, ending at a whole character. */
function headOf(data: Buffer, maxBytes: number): Buffer {
  let end = Math.max(0, Math.min(maxBytes, data.length));
  // A byte of the form 10xxxxxx continues a character: step back to the byte that starts it.
  while (end > 0 && end < data.length && ((data[end] ?? 0) & 0xc0) === 0x80) {
    end -= 1;
  }
  return data.subarray(0, end);
}

/** A path with `/` separators and a lowercase drive letter, so that two spellings of it compare equal. */
function comparable(path: string): string {
  const slashed = path.replaceAll('\\', '/');
  return /^[A-Za-z]:\//.test(slashed) ? `${slashed.slice(0, 1).toLowerCase()}${slashed.slice(1)}` : slashed;
}

/**
 * The path relative to the first base that holds it, or undefined when it is outside them all. The comparison is
 * lexical: the reported path is data and nothing on disk is asked about it (specs/agent-call-records, AC-09).
 */
function inside(path: string, bases: readonly string[]): string | undefined {
  const given = comparable(path);
  // A home folder, a URI and a drive without a root are not places in the working directory.
  if (/^(~(\/|$)|[a-z][a-z0-9+.-]+:|[a-z]:(?!\/))/i.test(given) && !/^[a-z]:\//.test(given)) {
    return undefined;
  }
  const absolute = given.startsWith('/') || /^[a-z]:\//.test(given);
  for (const base of bases) {
    // Both sides are normalised, so that a UNC root compares equal to what is under it.
    const root = posix.normalize(comparable(base)).replace(/\/+$/, '');
    const full = posix.normalize(absolute ? given : `${root}/${given}`).replace(/(.)\/+$/, '$1');
    if (full === root) {
      return '.';
    }
    if (full.startsWith(`${root}/`)) {
      return full.slice(root.length + 1);
    }
  }
  return undefined;
}

/**
 * Keeps the whole reply of an agent call and the files its tool says it read or searched, beside the run's trace
 * (specs/agent-call-records). Everything written is untrusted text: it is stripped of control sequences, redacted
 * and then bounded, in that order. A failure is logged once per run and never reaches the run.
 */
export class CallRecordWriter implements CallRecorder {
  private readonly directory: string;
  private readonly redact: (text: string) => string;
  private readonly logger: Logger;
  private readonly maxReplyBytes: number;
  private readonly maxFieldChars: number;
  private readonly maxRunBytes: number;

  private readonly used = new Map<string, number>();
  private readonly reported = new Set<string>();

  constructor(options: CallRecordWriterOptions) {
    this.directory = options.directory;
    this.redact = options.redact;
    this.logger = options.logger ?? noopLogger;
    this.maxReplyBytes = options.maxReplyBytes ?? DEFAULT_MAX_REPLY_BYTES;
    this.maxFieldChars = options.maxFieldChars ?? DEFAULT_MAX_FIELD_CHARS;
    this.maxRunBytes = options.maxRunBytes ?? DEFAULT_MAX_CALL_RECORD_BYTES;
  }

  async record(input: CallRecordInput): Promise<SpanAttributes> {
    const { traceId, spanId, result } = input;
    const attributes: Attributes = {};
    // The ids name files: anything but plain hexadecimal writes nothing.
    if (!isRunId(traceId) || !isRunId(spanId)) {
      return attributes;
    }
    // A plugin's runner can hand over anything: a report without a list of calls says nothing.
    const report = Array.isArray(result.toolCalls?.calls) ? result.toolCalls : undefined;
    const count = report === undefined ? 0 : report.calls.length + (report.omitted ?? 0);
    if (report === undefined) {
      attributes['indaba.tools.report'] = 'unknown';
    } else {
      attributes['indaba.tools.report'] = report.complete ? 'reported' : 'partial';
      attributes['indaba.tools.count'] = count;
    }
    if (result.partial === true || result.truncated === true) {
      attributes['indaba.reply.partial'] = true;
    }
    if (result.outputUnreadable === true) {
      attributes['indaba.reply.omitted'] = 'unreadable';
    }

    let prepared: Prepared;
    try {
      prepared = await this.prepare(input, count);
    } catch (error) {
      this.fail(traceId, 'a call record could not be redacted', error);
      if (result.outputUnreadable !== true) {
        attributes['indaba.reply.omitted'] = 'failed';
      }
      if (count > 0) {
        attributes['indaba.tools.omitted'] = 'failed';
      }
      return attributes;
    }

    const { reply, tools } = prepared;
    if (reply !== undefined) {
      const file = `${traceId}${CALLS_SUFFIX}/${spanId}.reply.txt`;
      const omitted = await this.store(traceId, file, reply.data);
      if (omitted === undefined) {
        attributes['indaba.reply.file'] = file;
        attributes['indaba.reply.bytes'] = reply.bytes;
        if (reply.cut) {
          attributes['indaba.reply.cut'] = true;
        }
      } else {
        attributes['indaba.reply.omitted'] = omitted;
      }
    }
    if (tools !== undefined) {
      const file = `${traceId}${CALLS_SUFFIX}/${spanId}.tools.jsonl`;
      const omitted = await this.store(traceId, file, tools.data);
      if (omitted === undefined) {
        attributes['indaba.tools.file'] = file;
        if (tools.cut) {
          attributes['indaba.tools.cut'] = true;
        }
      } else {
        attributes['indaba.tools.omitted'] = omitted;
      }
    }
    return attributes;
  }

  private async prepare(input: CallRecordInput, count: number): Promise<Prepared> {
    const { result, workdir } = input;
    const reply = result.outputUnreadable === true ? undefined : this.reply(result.output);
    if (!Array.isArray(result.toolCalls?.calls) || count === 0) {
      return reply === undefined ? {} : { reply };
    }
    const real = await realpath(workdir).catch(() => workdir);
    const tools = this.tools(result.toolCalls, count, real === workdir ? [workdir] : [workdir, real]);
    return reply === undefined ? { tools } : { reply, tools };
  }

  private clean(text: string): string {
    return this.redact(sanitize(text));
  }

  private reply(output: string): NonNullable<Prepared['reply']> {
    const data = Buffer.from(this.clean(output), 'utf8');
    if (data.length <= this.maxReplyBytes) {
      return { data, bytes: data.length, cut: false };
    }
    const notice = Buffer.from(`\n[indaba: cut; ${data.length} bytes after redaction]\n`, 'utf8');
    const head = headOf(data, this.maxReplyBytes - notice.length);
    return { data: Buffer.concat([head, notice]), bytes: data.length, cut: true };
  }

  private tools(
    report: ToolCallReport,
    count: number,
    bases: readonly string[],
  ): NonNullable<Prepared['tools']> {
    const kept = report.calls.slice(0, MAX_TOOL_CALLS);
    let cut = kept.length < count;
    const lines = kept.map((call) => {
      const line = this.line(call, bases);
      cut ||= line.cut;
      return line.text;
    });
    if (kept.length < count) {
      lines.push(JSON.stringify({ type: 'cut', recorded: kept.length, omitted: count - kept.length }));
    }
    return { data: Buffer.from(`${lines.join('\n')}\n`, 'utf8'), cut };
  }

  /** One record as a line of JSON. Every field is cleaned before it is serialised, so escaping hides no value. */
  private line(call: ToolCallRecord, bases: readonly string[]): { text: string; cut: boolean } {
    let cut = false;
    const bounded = (value: string): string => {
      if (value.length <= this.maxFieldChars) {
        return value;
      }
      cut = true;
      const last = value.charCodeAt(this.maxFieldChars - 1);
      // Not between the two halves of a surrogate pair.
      const end = last >= 0xd800 && last <= 0xdbff ? this.maxFieldChars - 1 : this.maxFieldChars;
      return value.slice(0, end);
    };
    const field = (value: string): string => bounded(this.clean(value));

    let outside = false;
    let paths: string[] | undefined;
    if (call.paths !== undefined) {
      cut ||= call.paths.length > MAX_PATHS;
      // Compared before redaction, which could otherwise change a part of the working directory's own path; only the
      // redacted form is kept. Every path counts for `outside`, also one past the most that are held.
      const kept = call.paths.map((path) => {
        const plain = sanitize(path);
        const relative = inside(plain, bases);
        outside ||= relative === undefined;
        return this.redact(relative ?? plain);
      });
      paths = kept.slice(0, MAX_PATHS).map(bounded);
    }
    const record = {
      type: 'call',
      tool: field(call.tool),
      kind: call.kind,
      ...(paths === undefined ? {} : { paths }),
      ...(call.pattern === undefined ? {} : { pattern: field(call.pattern) }),
      ...(call.command === undefined ? {} : { command: field(call.command) }),
      ...(call.requestedRange === undefined ? {} : { requestedRange: range(call.requestedRange) }),
      ...(call.returnedRange === undefined ? {} : { returnedRange: range(call.returnedRange) }),
      outcome: call.outcome,
      ...(outside ? { outside: true } : {}),
    };
    return { text: JSON.stringify(cut ? { ...record, cut: true } : record), cut };
  }

  /** Writes one new file. Resolves to why it was left out, or to undefined when it is on disk. */
  private async store(
    traceId: string,
    file: string,
    data: Buffer,
  ): Promise<'run_limit' | 'failed' | undefined> {
    // Reserved before anything is awaited, so calls that end side by side cannot pass the limit together.
    const used = this.used.get(traceId) ?? 0;
    if (used + data.length > this.maxRunBytes) {
      return 'run_limit';
    }
    this.used.set(traceId, used + data.length);
    try {
      const folder = join(this.directory, `${traceId}${CALLS_SUFFIX}`);
      await mkdir(folder, { recursive: true });
      // A link put in the folder's place would take the files elsewhere.
      if (!(await lstat(folder)).isDirectory()) {
        throw new Error('not a directory');
      }
      await writeFile(join(this.directory, file), data, { flag: 'wx' });
      return undefined;
    } catch (error) {
      this.fail(traceId, 'a call record could not be written', error);
      return 'failed';
    }
  }

  private fail(traceId: string, message: string, error: unknown): void {
    if (this.reported.has(traceId)) {
      return;
    }
    this.reported.add(traceId);
    // The class of the error only: its message can hold a path.
    this.logger.warn('engine.calls', message, {
      traceId,
      error: error instanceof Error ? error.constructor.name : typeof error,
    });
  }
}

/** The numbers only: nothing else a plugin put on the object reaches the file. */
function range(value: { readonly start: number; readonly end?: number }): { start: number; end?: number } {
  return value.end === undefined ? { start: value.start } : { start: value.start, end: value.end };
}

import { isAbsolute, resolve } from 'node:path';
import type { ToolCallReport } from '@indaba/core';
import { lineRange, named, type PendingCall, positive, ToolCallCollector } from './tool-calls.js';

/** The kinds of the protocol that read a file, search or run a command; it names no tool. */
const KINDS: Readonly<Record<string, PendingCall['kind']>> = {
  read: 'read',
  search: 'search',
  execute: 'shell',
};

/** A read Indaba answered itself, which the agent may also have announced as a tool call. */
interface Served {
  readonly path: string;
  readonly line: unknown;
  readonly limit: unknown;
  readonly outcome: 'ok' | 'error' | 'refused';
}

/** The most served reads held for matching; the ones after are only counted. */
const MAX_SERVED = 1000;

function record(value: unknown): Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

/**
 * The tool calls of one ACP turn (specs/agent-call-records, C-09): updates that share a `toolCallId` are one call, a
 * read Indaba served is recorded once, and nothing of a call's content or output is read. The protocol's fields were
 * tested against a fake agent only.
 */
export class AcpToolCalls {
  private readonly calls = new ToolCallCollector();
  private readonly refused = new Set<string>();
  private readonly served: Served[] = [];
  /** Updates of kinds that are not recorded: they show that the agent reports its calls at all. */
  private announced = false;

  constructor(private readonly workdir: string) {}

  update(update: Readonly<Record<string, unknown>>): void {
    this.announced = true;
    const id = named(update.toolCallId);
    if (id === undefined) {
      return;
    }
    // The agent's ids and the served reads are kept apart, so that no id of an agent can name one of ours.
    const key = `call:${id}`;
    const given = named(update.kind);
    const offered = given !== undefined && Object.hasOwn(KINDS, given) ? KINDS[given] : undefined;
    // An update may leave the kind out: the open call says what it is.
    const kind = offered ?? this.calls.kindOf(key);
    if (kind === undefined) {
      return;
    }
    const input = record(update.rawInput);
    const locations = Array.isArray(update.locations) ? (update.locations as unknown[]).map(record) : [];
    const located = locations.flatMap((location) => named(location.path) ?? []);
    const fallback = named(input.path) ?? named(input.file_path);
    const paths = located.length > 0 ? located : fallback === undefined || kind === 'shell' ? [] : [fallback];
    const range =
      kind === 'read'
        ? lineRange(positive(locations[0]?.line) ?? input.line, { count: input.limit })
        : undefined;
    const pattern = named(input.pattern) ?? named(input.query);
    const command = named(input.command);
    this.calls.add(key, {
      ...(offered === undefined || given === undefined ? {} : { tool: given, kind: offered }),
      ...(paths.length > 0 ? { paths } : {}),
      ...(range !== undefined ? { requestedRange: range } : {}),
      ...(pattern !== undefined ? { pattern } : {}),
      ...(command !== undefined ? { command } : {}),
    });
    const status = update.status;
    if (status === 'completed') {
      this.calls.settle(key, 'ok');
    } else if (status === 'failed') {
      this.calls.settle(key, this.refused.has(key) ? 'refused' : 'error');
    }
  }

  /** Indaba refused the permission the agent asked for this call, which is recorded even if nothing else names it. */
  reject(tool: Readonly<Record<string, unknown>>): void {
    const id = named(tool.toolCallId);
    if (id === undefined) {
      return;
    }
    const { status: _status, ...asked } = tool;
    this.update(asked);
    if (this.refused.size < 10_000) {
      this.refused.add(`call:${id}`);
    }
    this.calls.settle(`call:${id}`, 'refused');
  }

  read(params: unknown, outcome: Served['outcome']): void {
    const request = record(params);
    const path = named(request.path);
    if (path === undefined) {
      return;
    }
    if (this.served.length < MAX_SERVED) {
      this.served.push({ path, line: request.line, limit: request.limit, outcome });
    } else {
      this.calls.lose(1);
    }
  }

  /** Absent when the agent announced no call and asked Indaba for no file: it may simply not send them. */
  report(finished: boolean): ToolCallReport | undefined {
    if (!this.announced && this.served.length === 0) {
      return undefined;
    }
    const same = (path: string): string => resolve(isAbsolute(path) ? path : resolve(this.workdir, path));
    // Each announced read stands for one served read of the same path and, where both say one, the same first line.
    const announced = this.calls
      .records()
      .filter((call) => call.kind === 'read')
      .map((call) => ({ paths: (call.paths ?? []).map(same), start: call.requestedRange?.start }));
    this.served.splice(0).forEach((served, index) => {
      const range = lineRange(positive(served.line), { count: served.limit });
      const path = same(served.path);
      const match = announced.findIndex(
        (call) =>
          call.paths.includes(path) &&
          (call.start === undefined ? range === undefined : call.start === (range?.start ?? 1)),
      );
      if (match >= 0) {
        announced.splice(match, 1);
        return;
      }
      this.calls.put(`served:${index}`, {
        tool: 'fs/read_text_file',
        kind: 'read',
        paths: [served.path],
        ...(range === undefined ? {} : { requestedRange: range }),
        outcome: served.outcome,
      });
    });
    return this.calls.report(finished);
  }
}

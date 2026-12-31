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
  readonly failed: boolean;
}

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
    const given = named(update.kind);
    const known = this.calls.has(id);
    const kind = given !== undefined && Object.hasOwn(KINDS, given) ? KINDS[given] : undefined;
    if (!known && (kind === undefined || given === undefined)) {
      return;
    }
    const input = record(update.rawInput);
    const locations = Array.isArray(update.locations) ? (update.locations as unknown[]).map(record) : [];
    const paths = locations.flatMap((location) => named(location.path) ?? []);
    const range = lineRange(locations[0]?.line ?? input.line, { count: input.limit });
    const pattern = named(input.pattern) ?? named(input.query);
    const command = named(input.command);
    const opened = known || given === undefined || kind === undefined ? {} : { tool: given, kind };
    this.calls.add(id, {
      ...opened,
      ...(paths.length > 0 ? { paths } : {}),
      ...(range !== undefined && kind !== 'shell' ? { requestedRange: range } : {}),
      ...(pattern !== undefined ? { pattern } : {}),
      ...(command !== undefined ? { command } : {}),
    });
    const status = update.status;
    if (status === 'completed' || status === 'failed') {
      this.calls.settle(id, status === 'completed' ? 'ok' : this.refused.has(id) ? 'refused' : 'error');
    }
  }

  /** Indaba refused the permission the agent asked for this call. */
  reject(toolCallId: unknown): void {
    const id = named(toolCallId);
    if (id !== undefined && this.refused.size < 10_000) {
      this.refused.add(id);
    }
  }

  read(params: unknown, failed: boolean): void {
    const request = record(params);
    const path = named(request.path);
    if (path !== undefined && this.served.length < 1000) {
      this.served.push({ path, line: request.line, limit: request.limit, failed });
    }
  }

  /** Absent when the agent announced no call and asked Indaba for no file: it may simply not send them. */
  report(finished: boolean): ToolCallReport | undefined {
    if (!this.announced && this.served.length === 0) {
      return undefined;
    }
    const same = (path: string): string => resolve(isAbsolute(path) ? path : resolve(this.workdir, path));
    const announced = new Set(
      this.calls
        .records()
        .filter((call) => call.kind === 'read')
        .flatMap((call) => call.paths?.map(same) ?? []),
    );
    this.served.splice(0).forEach((served, index) => {
      if (!announced.has(same(served.path))) {
        const range = lineRange(positive(served.line), { count: served.limit });
        this.calls.put(`served:${index}`, {
          tool: 'fs/read_text_file',
          kind: 'read',
          paths: [served.path],
          ...(range === undefined ? {} : { requestedRange: range }),
          outcome: served.failed ? 'error' : 'ok',
        });
      }
    });
    return this.calls.report(finished);
  }
}

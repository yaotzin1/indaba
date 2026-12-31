import {
  type LineRange,
  MAX_TOOL_CALLS,
  type ToolCallOutcome,
  type ToolCallRecord,
  type ToolCallReport,
} from '@indaba/core';

export type PendingCall = Omit<ToolCallRecord, 'outcome'> & { readonly outcome?: ToolCallOutcome };

/**
 * The tool calls of one run as a stream tells them: a call opens, and later lines settle it. At most
 * `MAX_TOOL_CALLS` are held; the rest are only counted. A call nothing settled has the outcome `unknown` and makes the
 * report partial (specs/agent-call-records, AC-07).
 */
export class ToolCallCollector {
  private readonly calls = new Map<string, PendingCall>();
  private readonly beyond = new Set<string>();
  /** Those of `beyond` that nothing settled yet, so that an omitted call cannot make a report look complete. */
  private readonly unsettled = new Set<string>();
  private lost = 0;

  has(id: string): boolean {
    return this.calls.has(id);
  }

  kindOf(id: string): PendingCall['kind'] | undefined {
    return this.calls.get(id)?.kind;
  }

  /** Calls that happened and could not be held at all. */
  lose(count: number): void {
    this.lost += count;
  }

  /** A new call, or what a later line adds to one already open. */
  put(id: string, call: PendingCall): void {
    const known = this.calls.get(id);
    if (known !== undefined) {
      this.calls.set(id, { ...known, ...call });
    } else if (this.calls.size < MAX_TOOL_CALLS) {
      this.calls.set(id, call);
    } else if (this.beyond.size < 100_000) {
      this.beyond.add(id);
      if (call.outcome === undefined) {
        this.unsettled.add(id);
      }
    } else if (!this.beyond.has(id)) {
      this.lost += 1;
    }
  }

  /** What an update adds to a call: a call that is not open yet needs its tool and its kind. */
  add(id: string, more: Partial<PendingCall>): void {
    const known = this.calls.get(id);
    const { tool = known?.tool, kind = known?.kind } = more;
    if (tool !== undefined && kind !== undefined) {
      this.put(id, { ...more, tool, kind });
    }
  }

  settle(id: string, outcome: ToolCallOutcome, returnedRange?: LineRange): void {
    this.unsettled.delete(id);
    const known = this.calls.get(id);
    if (known !== undefined) {
      this.calls.set(id, { ...known, outcome, ...(returnedRange === undefined ? {} : { returnedRange }) });
    }
  }

  records(): readonly PendingCall[] {
    return [...this.calls.values()];
  }

  /** `finished`: the stream reached its end and every line of it was read. */
  report(finished: boolean): ToolCallReport {
    let complete = finished && this.unsettled.size === 0 && this.lost === 0;
    const calls = this.records().map((call): ToolCallRecord => {
      complete &&= call.outcome !== undefined;
      return { ...call, outcome: call.outcome ?? 'unknown' };
    });
    const omitted = this.beyond.size + this.lost;
    return { complete, calls, ...(omitted > 0 ? { omitted } : {}) };
  }
}

/** A line number or a count as a tool gives it: a positive whole number, or nothing. */
export function positive(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : undefined;
}

/** The range that starts at `start` and holds `count` lines, or ends at `end`. */
export function lineRange(
  start: unknown,
  end: { readonly count?: unknown; readonly end?: unknown },
): LineRange | undefined {
  const count = positive(end.count);
  const last = positive(end.end);
  const first = positive(start) ?? (count !== undefined || last !== undefined ? 1 : undefined);
  if (first === undefined) {
    return undefined;
  }
  const to = last ?? (count === undefined ? undefined : first + count - 1);
  return to === undefined ? { start: first } : { start: first, end: to };
}

/** A string a tool named, or nothing: an empty or missing field is not recorded. */
export function named(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined;
}

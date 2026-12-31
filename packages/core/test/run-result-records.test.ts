import { describe, expect, it } from 'vitest';
import { MAX_TOOL_CALLS, RunResult, type ToolCallReport } from '../src/index.js';

// specs/agent-call-records, T-01: what a runner says about its tool calls and its output.

describe('RunResult call records (AC-05, AC-06)', () => {
  it('leaves the fields absent when a runner says nothing, which means unknown', () => {
    const result = new RunResult({ exitCode: 0, output: 'done' });
    expect(result.toolCalls).toBeUndefined();
    expect(result.partial).toBeUndefined();
    expect(result.outputUnreadable).toBeUndefined();
  });

  it('keeps a report of no calls apart from no report', () => {
    const toolCalls: ToolCallReport = { complete: true, calls: [] };
    expect(new RunResult({ exitCode: 0, output: '', toolCalls }).toolCalls).toBe(toolCalls);
  });

  it('keeps the partial and unreadable marks', () => {
    const result = new RunResult({ exitCode: 1, output: 'raw', partial: true, outputUnreadable: true });
    expect([result.partial, result.outputUnreadable]).toEqual([true, true]);
  });

  it('bounds the calls of one result', () => {
    expect(MAX_TOOL_CALLS).toBe(1000);
  });
});

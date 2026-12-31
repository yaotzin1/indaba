import { MAX_TOOL_CALLS } from '@indaba/core';
import { describe, expect, it } from 'vitest';
import { parseClaudeStream } from '../src/claude-stream.js';
import { ClaudeRunner } from '../src/index.js';
import { FakeSpawner, TMP } from './support.js';

// specs/agent-call-records, T-05: what Claude Code's stream says it read, searched and ran.

const line = (value: unknown): string => JSON.stringify(value);
const use = (id: string, name: string, input: unknown) =>
  line({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name, input }] } });
const done = (id: string, extra: Record<string, unknown> = {}, detail?: unknown) =>
  line({
    type: 'user',
    message: { content: [{ type: 'tool_result', tool_use_id: id, content: 'SECRET FILE TEXT', ...extra }] },
    ...(detail === undefined ? {} : { tool_use_result: detail }),
  });
const final = (extra: Record<string, unknown> = {}) => line({ type: 'result', result: 'done', ...extra });

const parse = (...lines: string[]) => parseClaudeStream(lines.join('\n'));

describe('tool calls in the stream (AC-05, AC-07, AC-08)', () => {
  it('records reads with both ranges, searches and shell commands, and nothing of the results', () => {
    const parsed = parse(
      use('1', 'Read', { file_path: '/w/a.ts', offset: 2, limit: 2 }),
      done('1', {}, { type: 'text', file: { startLine: 2, numLines: 2, content: 'SECRET FILE TEXT' } }),
      use('2', 'Grep', { pattern: 'needle', path: '/w/src' }),
      done('2'),
      use('3', 'Glob', { pattern: '*.ts' }),
      done('3', { is_error: true }),
      use('4', 'PowerShell', { command: 'dir' }),
      done('4'),
      use('5', 'Edit', { file_path: '/w/a.ts', new_string: 'x' }),
      done('5'),
      final(),
    );
    expect(parsed.toolCalls).toEqual({
      complete: true,
      calls: [
        {
          tool: 'Read',
          kind: 'read',
          paths: ['/w/a.ts'],
          requestedRange: { start: 2, end: 3 },
          returnedRange: { start: 2, end: 3 },
          outcome: 'ok',
        },
        { tool: 'Grep', kind: 'search', paths: ['/w/src'], pattern: 'needle', outcome: 'ok' },
        { tool: 'Glob', kind: 'search', pattern: '*.ts', outcome: 'error' },
        { tool: 'PowerShell', kind: 'shell', command: 'dir', outcome: 'ok' },
      ],
    });
    expect(JSON.stringify(parsed.toolCalls)).not.toContain('SECRET');
  });

  it('marks a refused call', () => {
    const parsed = parse(
      use('1', 'Bash', { command: 'rm x' }),
      done('1', { is_error: true }),
      final({ permission_denials: [{ tool_name: 'Bash', tool_use_id: '1' }] }),
    );
    expect(parsed.toolCalls?.calls[0]?.outcome).toBe('refused');
  });

  it('is partial for a call with no result, a skipped line or a stream with no end', () => {
    const open = parse(use('1', 'Read', { file_path: 'a' }), final());
    expect(open.toolCalls).toMatchObject({ complete: false, calls: [{ outcome: 'unknown' }] });
    expect(parse('{"type":"assist', final()).toolCalls?.complete).toBe(false);
    expect(parse(use('1', 'Read', {})).toolCalls?.complete).toBe(false);
  });

  it('reports no calls for a stream that has none, and nothing for output that is no stream', () => {
    expect(parse(final()).toolCalls).toEqual({ complete: true, calls: [] });
    expect(parse('plain error').toolCalls).toBeUndefined();
  });

  it('holds a bounded number of calls and counts the rest', () => {
    const lines = Array.from({ length: MAX_TOOL_CALLS + 2 }, (_, i) => use(`${i}`, 'Read', {}));
    const report = parse(...lines, final()).toolCalls;
    expect(report?.calls).toHaveLength(MAX_TOOL_CALLS);
    expect(report?.omitted).toBe(2);
  });
});

describe('the Claude runner passes them on', () => {
  const run = (stdout: string, options = {}) =>
    new ClaudeRunner({
      spawner: new FakeSpawner((spec) => {
        spec.onData('stdout', stdout);
        return {};
      }),
      ...options,
    }).run({ prompt: 'go', workdir: TMP });

  it('puts the report on the result and marks a stream that did not finish', async () => {
    const whole = await run([use('1', 'Read', { file_path: 'a' }), done('1'), final()].join('\n'));
    expect(whole.toolCalls?.calls).toHaveLength(1);
    expect(whole.partial).toBeUndefined();
    const cut = await run(use('1', 'Read', { file_path: 'a' }));
    expect(cut.partial).toBe(true);
  });

  it('says nothing about calls in plain mode, which is unknown', async () => {
    expect((await run('answer', { reportUsage: false })).toolCalls).toBeUndefined();
  });
});

describe('what the review of the diff found', () => {
  it('gives a returned range only to a read that returned lines', () => {
    const none = parse(
      use('1', 'Read', { file_path: 'a' }),
      done('1', {}, { file: { startLine: 200, numLines: 0 } }),
      use('2', 'Bash', { command: 'x' }),
      done('2', {}, { file: { startLine: 1, numLines: 4 } }),
      final(),
    );
    expect(none.toolCalls?.calls.map((c) => c.returnedRange)).toEqual([undefined, undefined]);
  });

  it('is not complete when a call past the cap never ended', () => {
    const lines = Array.from({ length: MAX_TOOL_CALLS }, (_, i) => [use(`${i}`, 'Read', {}), done(`${i}`)]);
    const report = parse(...lines.flat(), use('last', 'Read', {}), final()).toolCalls;
    expect(report).toMatchObject({ complete: false, omitted: 1 });
  });
});

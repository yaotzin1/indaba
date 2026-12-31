import { describe, expect, it } from 'vitest';
import { parseAntigravityStream } from '../src/antigravity-stream.js';
import { AntigravityRunner } from '../src/index.js';
import { FakeSpawner, TMP } from './support.js';

// specs/agent-call-records, T-06: what agy's stream says it read, searched and ran.

const step = (index: number, tool: string, state: string, parameters: unknown) =>
  JSON.stringify({
    event: 'step_update',
    step_update: {
      step_index: index,
      state,
      step_type: 'tool',
      tool_name: tool,
      tool_info: { name: tool, parameters, output: 'SECRET FILE TEXT' },
    },
  });
const final = (result: Record<string, unknown> = {}) =>
  JSON.stringify({ event: 'result', result: { status: 'SUCCESS', response: 'done', ...result } });
const parse = (...lines: string[]) => parseAntigravityStream(lines.join('\n'));

describe('tool steps (AC-05, AC-07, AC-08)', () => {
  it('records a read with its range, a command, a failed read and a search, and no output', () => {
    const parsed = parse(
      step(1, 'read_file', 'ACTIVE', { Path: 'a', StartLine: 2, EndLine: 3 }),
      step(1, 'read_file', 'DONE', { Path: 'a', StartLine: 2, EndLine: 3 }),
      step(2, 'run_command', 'DONE', { CommandLine: 'dir' }),
      step(3, 'read_file', 'ERROR', { Path: 'missing' }),
      step(4, 'grep_search', 'DONE', { SearchPath: 'src', Query: 'needle' }),
      step(5, 'list_dir', 'DONE', { Unknown: 'x' }),
      step(6, 'write_to_file', 'DONE', { Path: 'b', Content: 'x' }),
      final(),
    );
    expect(parsed.toolCalls).toEqual({
      complete: true,
      calls: [
        {
          tool: 'read_file',
          kind: 'read',
          paths: ['a'],
          requestedRange: { start: 2, end: 3 },
          outcome: 'ok',
        },
        { tool: 'run_command', kind: 'shell', command: 'dir', outcome: 'ok' },
        { tool: 'read_file', kind: 'read', paths: ['missing'], outcome: 'error' },
        { tool: 'grep_search', kind: 'search', paths: ['src'], pattern: 'needle', outcome: 'ok' },
        { tool: 'list_dir', kind: 'search', outcome: 'ok' },
      ],
    });
    expect(JSON.stringify(parsed.toolCalls)).not.toContain('SECRET');
  });

  it('is partial for a step that never ended, a skipped line or a stream with no result', () => {
    expect(parse(step(1, 'read_file', 'ACTIVE', {}), final()).toolCalls?.complete).toBe(false);
    expect(parse('{"event":', final()).toolCalls?.complete).toBe(false);
    expect(parse(step(1, 'read_file', 'DONE', {})).toolCalls?.complete).toBe(false);
    expect(parse('usage: agy').toolCalls).toBeUndefined();
  });
});

describe('the Antigravity runner passes them on', () => {
  const run = (stdout: string) =>
    new AntigravityRunner({
      spawner: new FakeSpawner((spec) => {
        spec.onData('stdout', stdout);
        return {};
      }),
    }).run({ prompt: 'go', workdir: TMP });

  it('marks raw stream lines as no reply to keep, and the stream as unfinished', async () => {
    const result = await run(step(1, 'read_file', 'DONE', { Path: 'a' }));
    expect(result).toMatchObject({ partial: true, outputUnreadable: true });
    expect(result.toolCalls?.calls).toHaveLength(1);
  });

  it('keeps a normal answer', async () => {
    const result = await run(final());
    expect(result.output).toBe('done');
    expect(result.outputUnreadable).toBeUndefined();
    expect(result.partial).toBeUndefined();
  });
});

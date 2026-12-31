import { describe, expect, it } from 'vitest';
import {
  CodexRunner,
  CommandRunner,
  CursorRunner,
  type FetchFunction,
  OpenCodeRunner,
  OpenRouterRunner,
} from '../src/index.js';
import { FakeSpawner, TMP } from './support.js';

// specs/agent-call-records, T-08 (AC-06, AC-11, C-08): a runner that reads no tool calls reports none, which is unknown.

const spawner = () =>
  new FakeSpawner((spec) => {
    spec.onData('stdout', 'answer');
    return {};
  });

describe('runners that do not report tool calls', () => {
  it.each([
    ['codex', new CodexRunner({ spawner: spawner(), usePty: false })],
    ['cursor', new CursorRunner({ spawner: spawner(), usePty: false })],
    ['opencode', new OpenCodeRunner({ spawner: spawner(), usePty: false })],
    ['a command', new CommandRunner('tool', ['tool', '{prompt}'], { spawner: spawner(), usePty: false })],
  ])('%s says nothing', async (_name, runner) => {
    const result = await runner.run({ prompt: 'go', workdir: TMP });
    expect(result.output).toBe('answer');
    expect(result.toolCalls).toBeUndefined();
  });

  it('an OpenAI-compatible call says nothing either', async () => {
    const body = `data: ${JSON.stringify({ choices: [{ delta: { content: 'a' }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`;
    const fetch: FetchFunction = async () => new Response(body);
    const runner = new OpenRouterRunner({ apiKey: ['unit', 'key'].join('-'), fetch });
    const result = await runner.run({ prompt: 'go', workdir: TMP, model: 'm' });
    expect(result.output).toBe('a');
    expect(result.toolCalls).toBeUndefined();
  });
});

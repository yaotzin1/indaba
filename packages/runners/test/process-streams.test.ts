import type { RunRequest } from '@indaba/core';
import { describe, expect, it } from 'vitest';
import { executeProcess } from '../src/process-runner.js';
import { FakeSpawner, TMP } from './support.js';

type Chunk = readonly ['stdout' | 'stderr', string];

/** What the consumer of a run receives when the child writes these chunks. */
async function received(chunks: readonly Chunk[]): Promise<string> {
  const spawner = new FakeSpawner((spec) => {
    for (const [stream, chunk] of chunks) {
      spec.onData(stream, chunk);
    }
    return undefined;
  });
  let out = '';
  const request: RunRequest = {
    prompt: 'p',
    workdir: TMP,
    onOutput: (chunk) => {
      out += chunk;
    },
  };
  await executeProcess({ command: ['tool'], request, spawner, usePty: false });
  return out;
}

describe('the two streams of a child and one consumer (specs/logging, AC-25)', () => {
  it('keeps error output out of a line of standard output', async () => {
    const out = await received([
      ['stdout', 'one '],
      ['stderr', 'warning\n'],
      ['stdout', 'two\n'],
    ]);
    expect(out).toBe('one two\nwarning\n');
  });

  it('starts a new line for what is left when standard output ended in the middle of one', async () => {
    const out = await received([
      ['stdout', 'done'],
      ['stderr', 'warning\n'],
    ]);
    expect(out).toBe('done\nwarning\n');
  });

  it('leaves out error output too long to hold, and never puts it into a line', async () => {
    const out = await received([
      ['stdout', 'one '],
      ['stderr', 'progress\n'.repeat(9000)],
      ['stderr', 'e '.repeat(40000)],
      ['stderr', 'rest of that line\nlast\n'],
      ['stdout', 'two\n'],
    ]);
    expect(out.startsWith('one two\n')).toBe(true);
    expect(out).toContain('left out');
    expect(out).not.toContain('rest of that line');
    expect(out.endsWith('last\n')).toBe(true);
  });
});

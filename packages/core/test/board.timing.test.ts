import { describe, expect, it } from 'vitest';
import { AGENT_POSTABLE_KINDS, parseBoardLines } from '../src/index.js';

// A wall-clock budget: it guards that the scan stays linear. `pnpm qa` runs it; the mutation run leaves out every
// `*.timing.test.ts`, because Stryker's instrumentation makes the same code several times slower (vitest.mutation.config.ts).
describe('parseBoardLines', () => {
  it('scans a 1 MiB reply in one pass', () => {
    const filler = `${'x'.repeat(1023)}\n`.repeat(1024);
    const hostile = `BOARD ${' '.repeat(1024 * 1024)}`;
    const started = performance.now();
    parseBoardLines(`${filler}BOARD note: end`, AGENT_POSTABLE_KINDS);
    parseBoardLines(hostile, AGENT_POSTABLE_KINDS);
    parseBoardLines('`'.repeat(1024 * 1024), AGENT_POSTABLE_KINDS);
    expect(performance.now() - started).toBeLessThan(1000);
  });
});

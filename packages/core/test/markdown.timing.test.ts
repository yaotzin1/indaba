import { describe, expect, it } from 'vitest';
import { readMarkdown } from '../src/index.js';

// A wall-clock budget: it guards that the reader stays linear (AC-08). `pnpm qa` runs it; the mutation run leaves out every
// `*.timing.test.ts`, because Stryker's instrumentation makes the same code several times slower.
function time(text: string): number {
  const started = performance.now();
  readMarkdown(text);
  return performance.now() - started;
}

const hostile: Record<string, (n: number) => string> = {
  stars: (n) => '*'.repeat(n),
  'open stars with text': (n) => '*a '.repeat(n / 3),
  brackets: (n) => '['.repeat(n),
  'bracket then one close': (n) => `${'['.repeat(n)}]`,
  'links that never close': (n) => '[a](b '.repeat(n / 6),
  backticks: (n) => '`'.repeat(n),
  'underscores in words': (n) => 'a_'.repeat(n / 2),
  'deep indentation': (n) => `${' '.repeat(n)}- x`,
  'many fences': (n) => '```\n'.repeat(n / 4),
  'quote marks': (n) => '> '.repeat(n / 2),
};

describe('readMarkdown time', () => {
  for (const [name, make] of Object.entries(hostile)) {
    it(`reads 1 MiB of ${name} in time that grows linearly`, () => {
      const small = 256 * 1024;
      const large = 1024 * 1024;
      time(make(small)); // warm up
      const tSmall = Math.max(Math.min(time(make(small)), time(make(small))), 20);
      const tLarge = time(make(large));
      expect(tLarge).toBeLessThan(2000);
      // Four times the input must not take anywhere near sixteen times as long (a quadratic reader would).
      expect(tLarge / tSmall).toBeLessThan(10);
    });
  }
});

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { workflowJsonSchema } from '../src/index.js';

// It reads the parser's source text, so it runs in `pnpm qa` only: Stryker rewrites that text (vitest.mutation.config.ts).

describe('no field without the schema (AC-10)', () => {
  it('names every key the parser reads, and none it does not', () => {
    const source = readFileSync(fileURLToPath(new URL('../src/parser/parser.ts', import.meta.url)), 'utf8');
    const read = new Set(
      [
        ...source.matchAll(
          /\.(?:string|int|stringList|stringOrList|stringOrMap|goalText|map|nodeList|nodeMap|stringMap|boundedInt|bool)\('([a-z_]+)'/g,
        ),
      ].map((m) => m[1] ?? ''),
    );
    const named = new Set<string>();
    const visit = (node: unknown): void => {
      if (node === null || typeof node !== 'object') {
        return;
      }
      for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
        if (key === 'properties' && value !== null && typeof value === 'object') {
          for (const name of Object.keys(value)) {
            named.add(name);
          }
        }
        visit(value);
      }
    };
    visit(workflowJsonSchema());
    // `read`, `write` and the agent's keys are read through helpers on a nested node; they are found the same way.
    expect([...read].filter((key) => !named.has(key)).sort()).toEqual([]);
    expect([...named].filter((key) => !read.has(key)).sort()).toEqual([]);
  });
});

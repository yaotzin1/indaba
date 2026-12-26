import { RunResult, TokenUsage } from '@indaba/core';
import { describe, expect, it } from 'vitest';
import { callAttributes } from './cost-source-support.js';

const usage = new TokenUsage(1_000_000, 1_000_000);

describe('cost-source AC-04: the source of a recorded cost', () => {
  it('says `reported` for a runner cost and `pricing_table` for a computed one', async () => {
    const reported = await callAttributes(new RunResult({ exitCode: 0, output: '', reportedCostUsd: 0.4 }));
    expect(reported['indaba.cost.source']).toBe('reported');
    const table = await callAttributes(new RunResult({ exitCode: 0, output: '', usage }));
    expect(table['indaba.cost.usd']).toBe(2);
    expect(table['indaba.cost.source']).toBe('pricing_table');
  });

  it.each([undefined, -1, Number.NaN, Number.POSITIVE_INFINITY])(
    'records neither cost nor source for %s and nothing to price',
    async (cost) => {
      const attributes = await callAttributes(
        new RunResult({ exitCode: 0, output: '', ...(cost === undefined ? {} : { reportedCostUsd: cost }) }),
      );
      expect(attributes).not.toHaveProperty(['indaba.cost.usd']);
      expect(attributes).not.toHaveProperty(['indaba.cost.source']);
    },
  );

  it('keeps the table price when the reported value is unusable', async () => {
    const attributes = await callAttributes(
      new RunResult({ exitCode: 0, output: '', usage, reportedCostUsd: -5 }),
    );
    expect(attributes['indaba.cost.usd']).toBe(2);
    expect(attributes['indaba.cost.source']).toBe('pricing_table');
  });
});

import { RunResult, TokenUsage, Tracer } from '@indaba/core';
import { describe, expect, it } from 'vitest';
import { callAttributes } from './cost-source-support.js';

describe('cost-source AC-03: the reported cost wins over the table', () => {
  it.each([0.25, 0])('records the reported %s although the table has a price', async (reportedCostUsd) => {
    const usage = new TokenUsage(1_000_000, 1_000_000);
    const attributes = await callAttributes(
      new RunResult({ exitCode: 0, output: '', usage, reportedCostUsd }),
    );
    expect(attributes[Tracer.ATTR_COST_USD]).toBe(reportedCostUsd);
  });
});

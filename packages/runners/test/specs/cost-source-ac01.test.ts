import { describe, expect, it } from 'vitest';
import { compatibleCost, openRouterCost } from './cost-source-support.js';

describe('cost-source AC-01: the cost OpenRouter reports', () => {
  it('is returned as the reported cost, zero included', async () => {
    expect(await openRouterCost({ cost: 0.0012, is_byok: false })).toBe(0.0012);
    expect(await openRouterCost({ cost: 0 })).toBe(0);
    expect(await openRouterCost({ cost: 0.5, cost_details: { upstream_inference_cost: null } })).toBe(0.5);
  });

  it('is absent when the value is not a finite number of at least 0', async () => {
    for (const cost of [undefined, null, -1, '0.1']) {
      expect(await openRouterCost({ cost })).toBeUndefined();
    }
  });

  it('is ignored from any other compatible server', async () => {
    expect(await compatibleCost({ cost: 0.0012 })).toBeUndefined();
  });
});

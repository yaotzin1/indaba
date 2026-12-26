import { describe, expect, it } from 'vitest';
import { openRouterCost } from './cost-source-support.js';

describe('cost-source AC-02: BYOK calls', () => {
  it('report no cost, because `cost` is then only a fee', async () => {
    expect(await openRouterCost({ cost: 0, is_byok: true })).toBeUndefined();
    expect(await openRouterCost({ cost: 0.01, is_byok: true })).toBeUndefined();
    expect(
      await openRouterCost({ cost: 0.01, cost_details: { upstream_inference_cost: 0.2 } }),
    ).toBeUndefined();
  });
});

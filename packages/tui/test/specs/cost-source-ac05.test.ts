import { describe, expect, it } from 'vitest';
import { costText } from '../../src/home-screen.js';

describe('cost-source AC-05: what Home says about unpriced calls', () => {
  it('writes unknown when no call has a price, never a zero', () => {
    expect(costText({ usd: 0, unknown: 3, calls: 3 })).toBe('unknown');
  });

  it('writes a floor when only some calls have a price', () => {
    expect(costText({ usd: 0.1, unknown: 2, calls: 3 })).toBe('at least $0.10 (2 unpriced)');
    expect(costText({ usd: 0, unknown: 1, calls: 2 })).toBe('at least $0.00 (1 unpriced)');
  });

  it('keeps the plain forms for no call and a full price', () => {
    expect(costText({ usd: 0, unknown: 0, calls: 0 })).toBe('-');
    expect(costText({ usd: 0.456, unknown: 0, calls: 2 })).toBe('$0.46');
  });
});

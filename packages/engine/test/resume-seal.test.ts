import { describe, expect, it } from 'vitest';
import { hmacSealer } from '../src/index.js';

describe('hmacSealer (specs/resume-safety, AC-05)', () => {
  const sealer = hmacSealer(Buffer.alloc(32, 1));

  it('matches only the same text under the same key', () => {
    const seal = sealer.seal('facts');
    expect(sealer.matches('facts', seal)).toBe(true);
    expect(sealer.matches('facts!', seal)).toBe(false);
    expect(hmacSealer(Buffer.alloc(32, 2)).matches('facts', seal)).toBe(false);
  });

  it('answers false for a seal of another length instead of throwing', () => {
    expect(sealer.matches('facts', '')).toBe(false);
    expect(sealer.matches('facts', 'zz')).toBe(false);
  });
});

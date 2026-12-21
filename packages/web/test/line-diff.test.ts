import { describe, expect, it } from 'vitest';
import { diffLines } from '../src/line-diff.js';

describe('diffLines', () => {
  it('keeps equal text as same lines', () => {
    expect(diffLines('a\nb', 'a\nb').map((l) => l.kind)).toEqual(['same', 'same']);
  });

  it('marks an inserted and a removed line', () => {
    expect(diffLines('a\nb\nc', 'a\nx\nb\nc')).toEqual([
      { kind: 'same', text: 'a' },
      { kind: 'added', text: 'x' },
      { kind: 'same', text: 'b' },
      { kind: 'same', text: 'c' },
    ]);
    expect(diffLines('a\nb\nc', 'a\nc').map((l) => `${l.kind}:${l.text}`)).toEqual([
      'same:a',
      'removed:b',
      'same:c',
    ]);
  });

  it('shows a changed line as a removal and an addition', () => {
    const kinds = diffLines('x: 1', 'x: 2').map((l) => l.kind);
    expect(kinds.sort()).toEqual(['added', 'removed']);
  });

  it('handles an empty side', () => {
    expect(
      diffLines('', 'a')
        .map((l) => l.kind)
        .sort(),
    ).toEqual(['added', 'removed']);
  });
});

import { describe, expect, it } from 'vitest';
import { HOME, turnLayout, turnTowards } from '../src/work-model.js';

describe('turning the wheel (specs/work-graph-turn)', () => {
  const layout = {
    nodes: [
      { id: 'project', kind: 'project', label: 'p', x: 0, y: 0, r: 10, count: 0, guessed: false },
      { id: 'feature:a', kind: 'feature', label: 'a', x: 100, y: 0, r: 5, count: 1, guessed: false },
    ],
    links: [],
  } as unknown as Parameters<typeof turnLayout>[0];

  it('turns clockwise around the centre and leaves the picture alone at a full turn', () => {
    expect(turnLayout(layout, 90).nodes.map((n) => [n.x, n.y])).toEqual([
      [0, 0],
      [0, 100],
    ]);
    expect(turnLayout(layout, 360)).toBe(layout);
    expect(turnLayout(layout, 0)).toBe(layout);
  });

  it('turns a node to the right at home, and towards the middle of the screen when moved away', () => {
    expect(turnTowards(HOME, { x: 0, y: 100 })).toBe(-90);
    // The picture is shifted down, so the middle of the screen is above the centre.
    expect(turnTowards({ k: 2, x: 0, y: 200 }, { x: 100, y: 0 })).toBe(-90);
  });
});

import { describe, expect, it } from 'vitest';
import { longestRun, sortStack, type StackItem } from './stack';

const item = (id: string, x: number, y: number, w = 10, h = 10, patch: Partial<StackItem> = {}): StackItem => ({ id, name: id, x, y, w, h, ink: { x, y, w, h }, ...patch });
/** The layers panel, top first. */
const panel = (items: StackItem[], by: 'position' | 'name' = 'position') => {
  const result = sortStack(items, by);
  return result && result.order.slice().reverse().join(' ');
};

describe('sortStack', () => {
  it('lists rows from top to bottom and left to right', () => {
    expect(panel([item('a', 0, 0), item('d', 20, 20), item('b', 20, 0), item('c', 0, 20)])).toBe('a b c d');
  });

  it('sorts names the way people count', () => {
    expect(panel([item('Card 10', 0, 0), item('Card 2', 20, 0), item('Card 1', 40, 0)], 'name')).toBe('Card 1 Card 2 Card 10');
  });

  it('keeps layers that overlap in their order', () => {
    // The background sits under everything and would come first by position.
    const list = [item('bg', 0, 0, 100, 100), item('two', 50, 50), item('one', 10, 10)];
    const result = sortStack(list, 'position');
    expect(result && result.order).toEqual(['bg', 'two', 'one']);
    expect(result && [result.moved, result.held]).toEqual([0, 1]);
  });

  it('counts strokes and shadows as part of a layer', () => {
    const a = item('a', 0, 0);
    const b = item('b', 0, 12);
    // Free to move, then tied by a shadow of a that reaches b.
    expect(panel([a, b])).toBe('a b');
    expect(panel([a, { ...b, ink: { x: 0, y: 8, w: 10, h: 14 } }])).toBe('b a');
  });

  it('leaves a mask between the layers it separates', () => {
    const list = [item('under', 90, 90), item('mask', 50, 50, 10, 10, { anchors: true }), item('z', 90, 0), item('y', 0, 0)];
    expect(panel(list)).toBe('y z mask under');
  });

  it('keeps equal names as they are', () => {
    const list = ['1', '2', '3'].map((id, i) => ({ ...item(id, i * 20, 0), name: 'Icon' }));
    expect(sortStack(list, 'name')).toEqual({ order: ['1', '2', '3'], moved: 0, movers: [], held: 0 });
  });

  it('never changes which of two overlapping layers is on top', () => {
    let seed = 7;
    const random = (n: number) => (seed = (seed * 16807) % 2147483647) % n;
    const list = Array.from({ length: 300 }, (_v, i) => item(String(i), random(400), random(400), 5 + random(60), 5 + random(60)));
    const result = sortStack(list, 'position');
    const place: Record<string, number> = {};
    if (result) result.order.forEach((id, i) => (place[id] = i));
    let checked = 0;
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i];
        const b = list[j];
        if (a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h) {
          checked++;
          expect(place[a.id]).toBeLessThan(place[b.id]);
        }
      }
    }
    expect(checked).toBeGreaterThan(100);
  });

  it('sorts ten thousand layers quickly, and gives up when everything overlaps', () => {
    const grid = Array.from({ length: 10000 }, (_v, i) => item(String(i), ((i * 37) % 100) * 20, Math.floor((i * 37) / 100) * 20));
    const start = Date.now();
    expect(sortStack(grid, 'position')).not.toBeNull();
    expect(Date.now() - start).toBeLessThan(8000);
    expect(sortStack(Array.from({ length: 3000 }, (_v, i) => item(String(i), 0, 0)), 'position')).toBeNull();
  });
});

describe('longestRun', () => {
  it('finds what can stay', () => {
    expect(longestRun([0, 1, 2])).toEqual([0, 1, 2]);
    expect(longestRun([2, 0, 1])).toEqual([1, 2]);
    expect(longestRun([])).toEqual([]);
  });
});

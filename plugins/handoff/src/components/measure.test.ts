import { describe, expect, it } from 'vitest';
import { measureLines, unionBox } from './measure';

const box = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });

describe('measureLines', () => {
  it('draws one line across the gap of two boxes side by side, in either order', () => {
    const a = box(0, 0, 100, 40);
    const b = box(124, 10, 50, 60);
    // They share y 10 to 40, so the line runs at 25.
    expect(measureLines(a, b)).toEqual([{ axis: 'x', x: 100, y: 25, length: 24 }]);
    expect(measureLines(b, a)).toEqual(measureLines(a, b));
  });
  it('draws one line between stacked boxes', () => {
    expect(measureLines(box(0, 0, 100, 40), box(20, 56, 40, 10))).toEqual([{ axis: 'y', x: 40, y: 40, length: 16 }]);
  });
  it('joins two lines corner to corner when the boxes are diagonal', () => {
    // Lower right: the lines meet at (30, 20).
    expect(measureLines(box(0, 0, 20, 20), box(30, 28, 10, 10))).toEqual([
      { axis: 'x', x: 20, y: 20, length: 10 },
      { axis: 'y', x: 30, y: 20, length: 8 },
    ]);
    // Lower left: the lines meet at (20, 20).
    expect(measureLines(box(30, 0, 10, 20), box(0, 28, 20, 10))).toEqual([
      { axis: 'x', x: 20, y: 20, length: 10 },
      { axis: 'y', x: 20, y: 20, length: 8 },
    ]);
  });
  it('draws the insets of a box inside another and skips the ones that are zero', () => {
    expect(measureLines(box(0, 0, 100, 60), box(10, 0, 40, 20))).toEqual([
      { axis: 'x', x: 50, y: 10, length: 50 },
      { axis: 'y', x: 30, y: 20, length: 40 },
      { axis: 'x', x: 0, y: 10, length: 10 },
    ]);
  });
  it('draws nothing for overlapping or touching boxes', () => {
    expect(measureLines(box(0, 0, 20, 20), box(10, 10, 20, 20))).toEqual([]);
    expect(measureLines(box(0, 0, 20, 20), box(20, 0, 20, 20))).toEqual([]);
  });
});

describe('unionBox', () => {
  it('covers both', () => {
    expect(unionBox(box(10, 20, 30, 10), box(-5, 25, 10, 50))).toEqual(box(-5, 20, 45, 55));
  });
});

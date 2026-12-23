import { describe, expect, it } from 'vitest';
import { besideRight, centreIn, centreOn, gridSize, overlaps, readingOrder } from './layout';

const box = (id: string, x: number, y: number, width = 40, height = 40) => ({ id, x, y, width, height });

describe('readingOrder', () => {
  it('reads rows from the top, each from the left', () => {
    const items = [box('e', 100, 60), box('a', 0, 0), box('d', 0, 60), box('c', 200, 0), box('b', 100, 0), box('f', 200, 60)];
    expect(readingOrder(items).map((i) => i.id)).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
  });
  it('keeps a row together when its boxes are a few pixels off', () => {
    const items = [box('b', 100, 6), box('a', 0, 0), box('c', 200, -4), box('d', 0, 58), box('e', 100, 64)];
    expect(readingOrder(items).map((i) => i.id)).toEqual(['a', 'b', 'c', 'd', 'e']);
  });
  it('reads a single column top to bottom', () => {
    const items = [box('c', 0, 200), box('a', 0, 0), box('b', 0, 100)];
    expect(readingOrder(items).map((i) => i.id)).toEqual(['a', 'b', 'c']);
  });
  it('does not change the list it was given', () => {
    const items = [box('b', 100, 0), box('a', 0, 0)];
    readingOrder(items);
    expect(items.map((i) => i.id)).toEqual(['b', 'a']);
    expect(readingOrder([])).toEqual([]);
  });
});

describe('placing', () => {
  it('centres one box in another', () => {
    expect(centreIn({ width: 390, height: 844 }, { width: 24, height: 24 })).toEqual({ x: 183, y: 410 });
    expect(centreIn({ width: 100, height: 100 }, { width: 33, height: 20 })).toEqual({ x: 34, y: 40 });
  });
  it('centres a box on a point', () => {
    expect(centreOn({ x: 500, y: 300 }, { width: 24, height: 24 })).toEqual({ x: 488, y: 288 });
    expect(centreOn({ x: 10.4, y: -20 }, { width: 32, height: 24 })).toEqual({ x: -6, y: -32 });
  });
  it('puts a box to the right of another, centred on it', () => {
    expect(besideRight({ x: 488, y: 288, width: 24, height: 24 }, { width: 24, height: 24 }, 16)).toEqual({ x: 528, y: 288 });
    expect(besideRight({ x: 0, y: 0, width: 48, height: 48 }, { width: 32, height: 24 }, 8)).toEqual({ x: 56, y: 12 });
  });
  it('tells whether two boxes overlap', () => {
    expect(overlaps(box('a', 0, 0), box('b', 39, 39))).toBe(true);
    expect(overlaps(box('a', 0, 0), box('b', 40, 0))).toBe(false);
    expect(overlaps(box('a', 0, 0), box('b', 0, 41))).toBe(false);
  });
});

describe('gridSize', () => {
  it('measures a grid of square cells', () => {
    expect(gridSize(8, 8, 48, 12)).toEqual({ width: 468, height: 48, rows: 1 });
    expect(gridSize(10, 8, 48, 12)).toEqual({ width: 468, height: 108, rows: 2 });
    expect(gridSize(3, 8, 48, 12)).toEqual({ width: 168, height: 48, rows: 1 });
    expect(gridSize(0, 8, 48, 12)).toEqual({ width: 48, height: 48, rows: 1 });
  });
});

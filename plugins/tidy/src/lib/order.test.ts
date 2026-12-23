import { describe, expect, it } from 'vitest';
import { columnOrder, comparePanelPaths, naturalCompare, readingOrder } from './order';

const box = (id: string, x: number, y: number, w = 100, h = 100) => ({ id, x, y, w, h });
const ids = (list: Array<{ id: string }>) => list.map((i) => i.id).join(' ');

describe('naturalCompare', () => {
  it('puts 2 before 10', () => {
    const names = ['Frame 10', 'Frame 2', 'Frame 1', 'Frame 21', 'Frame 3'];
    expect(names.sort(naturalCompare)).toEqual(['Frame 1', 'Frame 2', 'Frame 3', 'Frame 10', 'Frame 21']);
  });

  it('ignores case and compares the text around numbers', () => {
    expect(['b2', 'A10', 'a9', 'B1'].sort(naturalCompare)).toEqual(['a9', 'A10', 'B1', 'b2']);
  });

  it('treats padded numbers as the same value and keeps going', () => {
    expect(naturalCompare('Card 01 b', 'Card 1 a')).toBeGreaterThan(0);
    expect(naturalCompare('Card 01 a', 'Card 1 b')).toBeLessThan(0);
    // Same value everywhere: the one with less padding comes first.
    expect(naturalCompare('Card 1', 'Card 01')).toBeLessThan(0);
  });

  it('handles numbers too long for a float', () => {
    expect(naturalCompare('id 90071992547409931', 'id 90071992547409932')).toBeLessThan(0);
  });

  it('sorts a prefix before the longer name and equal names as equal', () => {
    expect(naturalCompare('Card', 'Card 2')).toBeLessThan(0);
    expect(naturalCompare('Card', 'Card')).toBe(0);
  });
});

describe('readingOrder', () => {
  it('reads rows left to right, top to bottom', () => {
    const items = [box('d', 120, 120), box('b', 120, 0), box('c', 0, 120), box('a', 0, 0)];
    expect(ids(readingOrder(items))).toBe('a b c d');
  });

  it('keeps frames that are slightly out of line in one row', () => {
    const items = [box('b', 120, 12), box('a', 0, 0), box('c', 240, -8), box('d', 0, 130)];
    expect(ids(readingOrder(items))).toBe('a b c d');
  });

  it('starts a new row when the overlap is under half', () => {
    const items = [box('a', 0, 0), box('b', 120, 60), box('c', 240, 0)];
    // b overlaps the first row by 40 of 100, so it belongs to the next row.
    expect(ids(readingOrder(items))).toBe('a c b');
  });

  it('puts a short frame beside a tall one in the same row', () => {
    const items = [box('tall', 120, 0, 100, 400), box('short', 0, 10, 100, 40), box('below', 0, 420, 100, 40)];
    expect(ids(readingOrder(items))).toBe('short tall below');
  });

  it('copes with zero height', () => {
    const items = [box('line', 120, 50, 100, 0), box('a', 0, 0), box('far', 0, 300, 100, 0)];
    expect(ids(readingOrder(items))).toBe('a line far');
  });
});

describe('columnOrder', () => {
  it('reads columns top to bottom, left to right', () => {
    const items = [box('d', 120, 120), box('b', 120, 0), box('c', 0, 120), box('a', 0, 0)];
    expect(ids(columnOrder(items))).toBe('a c b d');
  });
});

describe('comparePanelPaths', () => {
  it('puts the higher child index first, like the layers panel', () => {
    const paths = [[0], [2], [1]];
    expect(paths.sort(comparePanelPaths)).toEqual([[2], [1], [0]]);
  });

  it('puts a parent above its children and compares deeper levels', () => {
    const paths = [[1, 0], [1], [1, 3], [0, 5]];
    expect(paths.sort(comparePanelPaths)).toEqual([[1], [1, 3], [1, 0], [0, 5]]);
  });
});

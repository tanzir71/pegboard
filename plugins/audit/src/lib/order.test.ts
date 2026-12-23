import { describe, expect, it } from 'vitest';
import { badgeWidth, mergeOrder, moveItem, parseSaved, readingOrder, rowsOf, sameRow, toLocalDelta, type OrderBox, type Transform } from './order';

const box = (id: string, x: number, y: number, width: number, height: number): OrderBox => ({ id, x, y, width, height });
const ids = (boxes: OrderBox[]) => boxes.map((b) => b.id);

describe('sameRow', () => {
  it('joins boxes whose centres fall inside each other', () => {
    expect(sameRow(box('a', 0, 0, 100, 40), box('b', 120, 0, 100, 40))).toBe(true);
    // A 16 px link centred beside a 48 px button.
    expect(sameRow(box('button', 0, 0, 120, 48), box('link', 140, 16, 60, 16))).toBe(true);
  });

  it('keeps stacked boxes and tall neighbours apart', () => {
    expect(sameRow(box('a', 0, 0, 100, 40), box('b', 0, 48, 100, 40))).toBe(false);
    // A sidebar that runs the height of the screen is not in the same row as one field.
    expect(sameRow(box('sidebar', 0, 0, 240, 900), box('field', 280, 100, 300, 40))).toBe(false);
  });
});

describe('readingOrder', () => {
  it('reads a header, a form and a button row', () => {
    const screen = [
      box('submit', 220, 400, 100, 44),
      box('email', 40, 200, 280, 44),
      box('cart', 300, 22, 24, 24),
      box('logo', 16, 16, 80, 32),
      box('cancel', 40, 404, 100, 36),
      box('password', 40, 264, 280, 44),
      box('search', 120, 20, 160, 28),
    ];
    expect(ids(readingOrder(screen))).toEqual(['logo', 'search', 'cart', 'email', 'password', 'cancel', 'submit']);
  });

  it('groups rows by vertical overlap', () => {
    const boxes = [box('b', 200, 4, 50, 30), box('a', 0, 0, 50, 40), box('c', 0, 60, 50, 40), box('d', 100, 70, 50, 20)];
    expect(rowsOf(boxes).map(ids)).toEqual([
      ['a', 'b'],
      ['c', 'd'],
    ]);
  });

  it('gives a full-height sidebar its own stop before the rows beside it', () => {
    const boxes = [box('save', 600, 100, 80, 40), box('sidebar', 0, 0, 240, 900), box('name', 280, 100, 300, 40), box('notes', 280, 160, 300, 120)];
    expect(ids(readingOrder(boxes))).toEqual(['sidebar', 'name', 'save', 'notes']);
  });

  it('orders a grid row by row', () => {
    const grid: OrderBox[] = [];
    for (let r = 2; r >= 0; r--) for (let c = 2; c >= 0; c--) grid.push(box(`r${r}c${c}`, c * 120, r * 60, 100, 44));
    expect(ids(readingOrder(grid))).toEqual(['r0c0', 'r0c1', 'r0c2', 'r1c0', 'r1c1', 'r1c2', 'r2c0', 'r2c1', 'r2c2']);
  });

  it('handles nothing and one thing', () => {
    expect(readingOrder([])).toEqual([]);
    expect(ids(readingOrder([box('only', 5, 5, 10, 10)]))).toEqual(['only']);
  });

  it('does not reorder its input', () => {
    const boxes = [box('b', 100, 0, 10, 10), box('a', 0, 0, 10, 10)];
    readingOrder(boxes);
    expect(ids(boxes)).toEqual(['b', 'a']);
  });
});

describe('mergeOrder', () => {
  it('uses the detected order when nothing was saved', () => {
    expect(mergeOrder(null, ['a', 'b', 'c'])).toEqual({ order: ['a', 'b', 'c'], skipped: [] });
  });

  it('keeps the saved order, drops what is gone and appends what is new', () => {
    const saved = { order: ['c', 'a', 'gone'], skipped: ['b'] };
    expect(mergeOrder(saved, ['a', 'b', 'c', 'd', 'e'])).toEqual({ order: ['c', 'a', 'd', 'e'], skipped: ['b'] });
  });

  it('cleans up duplicates and ids saved in both lists', () => {
    const saved = { order: ['a', 'a', 'b'], skipped: ['b', 'c', 'c', 'gone'] };
    expect(mergeOrder(saved, ['a', 'b', 'c'])).toEqual({ order: ['a', 'b'], skipped: ['c'] });
  });
});

describe('parseSaved', () => {
  it('reads what the plugin stored', () => {
    expect(parseSaved('{"group":"9:1","order":["1:2","1:3"],"skipped":["1:4"]}')).toEqual({ order: ['1:2', '1:3'], skipped: ['1:4'] });
    expect(parseSaved('{"order":["1:2"]}')).toEqual({ order: ['1:2'], skipped: [] });
  });

  it('rejects anything else', () => {
    expect(parseSaved('')).toBeNull();
    expect(parseSaved('not json')).toBeNull();
    expect(parseSaved('[1,2]')).toBeNull();
    expect(parseSaved('{"order":[1,2]}')).toBeNull();
    expect(parseSaved('null')).toBeNull();
  });
});

describe('moveItem', () => {
  it('moves one place up or down', () => {
    expect(moveItem(['a', 'b', 'c'], 1, -1)).toEqual(['b', 'a', 'c']);
    expect(moveItem(['a', 'b', 'c'], 1, 1)).toEqual(['a', 'c', 'b']);
  });

  it('leaves the ends alone and never changes the input', () => {
    const list = ['a', 'b', 'c'];
    expect(moveItem(list, 0, -1)).toEqual(['a', 'b', 'c']);
    expect(moveItem(list, 2, 1)).toEqual(['a', 'b', 'c']);
    expect(moveItem(list, 7, -1)).toEqual(['a', 'b', 'c']);
    moveItem(list, 0, 1);
    expect(list).toEqual(['a', 'b', 'c']);
  });
});

describe('geometry', () => {
  it('passes an offset straight through an unrotated container', () => {
    const t: Transform = [
      [1, 0, 400],
      [0, 1, 250],
    ];
    expect(toLocalDelta(t, { x: 12, y: -5 })).toEqual({ x: 12, y: -5 });
  });

  it('turns an offset into the axes of a rotated container', () => {
    // A container rotated a quarter turn: its x axis points down the page, its y axis points left.
    const t: Transform = [
      [0, -1, 100],
      [1, 0, 100],
    ];
    const local = toLocalDelta(t, { x: 0, y: 10 });
    expect(local.x).toBeCloseTo(10, 10);
    expect(local.y).toBeCloseTo(0, 10);
    const other = toLocalDelta(t, { x: 10, y: 0 });
    expect(other.x).toBeCloseTo(0, 10);
    expect(other.y).toBeCloseTo(-10, 10);
  });

  it('sizes badges for one to three digits', () => {
    expect(badgeWidth(7)).toBe(20);
    expect(badgeWidth(12.2)).toBe(21);
    expect(badgeWidth(19.6)).toBe(28);
  });
});

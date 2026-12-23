import { describe, expect, it } from 'vitest';
import { nameOrder, readingOrder, sortPages, type Placed } from './order';

const frame = (name: string, x: number, y: number, width = 1920, height = 1080): Placed => ({ name, x, y, width, height });
const names = (items: Placed[]) => items.map((i) => i.name);

describe('readingOrder', () => {
  it('reads one row from left to right', () => {
    expect(names(readingOrder([frame('c', 4200, 0), frame('a', 0, 0), frame('b', 2100, 0)]))).toEqual(['a', 'b', 'c']);
  });

  it('reads rows from top to bottom', () => {
    const grid = [frame('4', 2100, 1300), frame('1', 0, 0), frame('3', 0, 1300), frame('2', 2100, 0)];
    expect(names(readingOrder(grid))).toEqual(['1', '2', '3', '4']);
  });

  it('keeps frames that are a little out of line in the same row', () => {
    const wobbly = [frame('b', 2100, 0), frame('a', 0, 60), frame('c', 4200, -40), frame('d', 0, 1300)];
    expect(names(readingOrder(wobbly))).toEqual(['a', 'b', 'c', 'd']);
  });

  it('starts a new row once a frame begins below the middle of the row', () => {
    const stacked = [frame('a', 0, 0, 400, 400), frame('b', 500, 250, 400, 400), frame('c', 1000, 0, 400, 400)];
    expect(names(readingOrder(stacked))).toEqual(['a', 'c', 'b']);
  });

  it('reads a single column from top to bottom', () => {
    expect(names(readingOrder([frame('b', 0, 1200), frame('c', 0, 2400), frame('a', 0, 0)]))).toEqual(['a', 'b', 'c']);
  });

  it('does not change the list it was given', () => {
    const input = [frame('b', 100, 0), frame('a', 0, 0)];
    readingOrder(input);
    expect(names(input)).toEqual(['b', 'a']);
  });
});

describe('nameOrder', () => {
  it('sorts numbers by value, not by digit', () => {
    expect(names(nameOrder([frame('10 Pricing', 0, 0), frame('2 Intro', 0, 0), frame('1 Cover', 0, 0)]))).toEqual(['1 Cover', '2 Intro', '10 Pricing']);
  });
  it('ignores case', () => {
    expect(names(nameOrder([frame('beta', 0, 0), frame('Alpha', 0, 0)]))).toEqual(['Alpha', 'beta']);
  });
});

describe('sortPages', () => {
  it('picks the order by its id', () => {
    const items = [frame('b', 0, 0), frame('a', 500, 0, 400, 400)];
    expect(names(sortPages(items, 'canvas'))).toEqual(['b', 'a']);
    expect(names(sortPages(items, 'name'))).toEqual(['a', 'b']);
  });
});

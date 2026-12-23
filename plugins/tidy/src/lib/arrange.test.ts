import { describe, expect, it } from 'vitest';
import { arrangeGroups, flowOrder, DEFAULT_ARRANGE, arrange, autoColumns, boundsOf, gridLayout, movedCount, sectionBox, sortItems, type ArrangeItem } from './arrange';

const item = (id: string, x: number, y: number, w = 100, h = 100, name = id): ArrangeItem => ({ id, name, x, y, w, h });
const at = (result: { placements: Array<{ id: string; x: number; y: number }> }) => result.placements.map((p) => `${p.id}@${p.x},${p.y}`);

describe('sortItems', () => {
  const items = [item('c', 500, 0, 100, 100, 'Screen 10'), item('a', 0, 400, 300, 200, 'Screen 2'), item('b', 0, 0, 200, 200, 'Screen 1')];

  it('sorts names naturally', () => {
    expect(sortItems(items, 'name').map((i) => i.name)).toEqual(['Screen 1', 'Screen 2', 'Screen 10']);
  });

  it('sorts by position in reading order', () => {
    expect(sortItems(items, 'position').map((i) => i.id)).toEqual(['b', 'c', 'a']);
  });

  it('sorts by area, largest first, then by name', () => {
    expect(sortItems(items, 'size').map((i) => i.id)).toEqual(['a', 'b', 'c']);
    const same = [item('x', 0, 0, 100, 100, 'B'), item('y', 0, 0, 50, 200, 'A')];
    expect(sortItems(same, 'size').map((i) => i.id)).toEqual(['y', 'x']);
  });

  it('leaves the input alone', () => {
    sortItems(items, 'name');
    expect(items.map((i) => i.id)).toEqual(['c', 'a', 'b']);
  });
});

describe('boundsOf', () => {
  it('wraps every item', () => {
    expect(boundsOf([item('a', -20, 10, 100, 50), item('b', 300, -5, 40, 400)])).toEqual({ x: -20, y: -5, w: 360, h: 400 });
    expect(boundsOf([])).toEqual({ x: 0, y: 0, w: 0, h: 0 });
  });
});

describe('gridLayout', () => {
  const six = ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => item(id, 0, 0, 100, 80));

  it('fills rows left to right with the gaps between', () => {
    const result = gridLayout(six, 3, 20, 40, 0, 0);
    expect(at(result)).toEqual(['a@0,0', 'b@120,0', 'c@240,0', 'd@0,120', 'e@120,120', 'f@240,120']);
    expect(result).toMatchObject({ columns: 3, rows: 2, x: 0, y: 0, width: 340, height: 200 });
  });

  it('sizes each column to its widest item and each row to its tallest, aligning tops', () => {
    const mixed = [item('a', 0, 0, 100, 50), item('b', 0, 0, 300, 200), item('c', 0, 0, 250, 80), item('d', 0, 0, 50, 60)];
    const result = gridLayout(mixed, 2, 10, 10, 1000, 2000);
    // Column widths 250 and 300; row heights 200 and 80.
    expect(at(result)).toEqual(['a@1000,2000', 'b@1260,2000', 'c@1000,2210', 'd@1260,2210']);
    expect(result.width).toBe(560);
    expect(result.height).toBe(290);
  });

  it('snaps to whole pixels and never lets a fractional frame reach into the next cell', () => {
    const fractional = [item('a', 0, 0, 100.4, 50.2), item('b', 0, 0, 100, 50), item('c', 0, 0, 100, 50)];
    const result = gridLayout(fractional, 2, 10.6, 9.5, 12.4, -7.6);
    expect(at(result)).toEqual(['a@12,-8', 'b@124,-8', 'c@12,53']);
    for (const p of result.placements) {
      expect(Number.isInteger(p.x)).toBe(true);
      expect(Number.isInteger(p.y)).toBe(true);
    }
  });

  it('clamps the column count to what makes sense', () => {
    expect(gridLayout(six, 0, 0, 0, 0, 0).columns).toBe(1);
    expect(gridLayout(six, 99, 0, 0, 0, 0)).toMatchObject({ columns: 6, rows: 1, width: 600, height: 80 });
    expect(gridLayout(six, 4, 0, 0, 0, 0)).toMatchObject({ columns: 4, rows: 2 });
    expect(gridLayout([], 3, 10, 10, 5, 5)).toEqual({ placements: [], columns: 0, rows: 0, x: 5, y: 5, width: 0, height: 0 });
  });

  it('treats a negative gap as none', () => {
    expect(at(gridLayout(six.slice(0, 2), 2, -50, 0, 0, 0))).toEqual(['a@0,0', 'b@100,0']);
  });
});

describe('autoColumns', () => {
  const squares = (n: number) => Array.from({ length: n }, (_, i) => item(`s${i}`, 0, 0, 100, 100));

  it('makes square grids from square items', () => {
    expect(autoColumns(squares(9), 0, 0)).toBe(3);
    expect(autoColumns(squares(16), 20, 20)).toBe(4);
    expect(autoColumns(squares(1), 0, 0)).toBe(1);
    expect(autoColumns([], 0, 0)).toBe(0);
  });

  it('uses more columns for tall items and fewer for wide ones', () => {
    const phones = Array.from({ length: 8 }, (_, i) => item(`p${i}`, 0, 0, 390, 844));
    // 4 x 2 phones is 1560 x 1688, closer to a square than 3 x 3 (1170 x 2532).
    expect(autoColumns(phones, 0, 0)).toBe(4);
    const banners = Array.from({ length: 8 }, (_, i) => item(`b${i}`, 0, 0, 1200, 300));
    expect(autoColumns(banners, 0, 0)).toBe(2);
  });

  it('prefers the wider grid when two are equally square', () => {
    // 2 squares: 1 column is 100 x 200, 2 columns is 200 x 100.
    expect(autoColumns(squares(2), 0, 0)).toBe(2);
  });
});

describe('arrange', () => {
  const items = [item('b', 700, 320, 200, 100, 'Card 2'), item('a', 40.4, 80.7, 200, 100, 'Card 1'), item('c', 300, 90, 200, 100, 'Card 10'), item('d', 60, 600, 200, 100, 'Card 3')];

  it('keeps the top-left of the bounding box in place, on whole pixels', () => {
    const result = arrange(items, { ...DEFAULT_ARRANGE, auto: false, columns: 2, gapX: 50, gapY: 50, sort: 'name' });
    expect(result.x).toBe(40);
    expect(result.y).toBe(81);
    expect(at(result)).toEqual(['a@40,81', 'b@290,81', 'd@40,231', 'c@290,231']);
  });

  it('picks columns automatically', () => {
    const result = arrange(items, { ...DEFAULT_ARRANGE, auto: true, gapX: 0, gapY: 0, sort: 'position' });
    // 200 x 100 cards: 1 column is 200 x 400, 2 columns 400 x 200. Equally square, so the wider grid wins.
    expect(result.columns).toBe(2);
    expect(result.placements.map((p) => p.id)).toEqual(['a', 'c', 'b', 'd']);
  });

  it('counts what would move', () => {
    const tidy = [item('a', 0, 0), item('b', 150, 0), item('c', 0, 150), item('d', 170, 150)];
    const result = arrange(tidy, { auto: false, columns: 2, gapX: 50, gapY: 50, sort: 'position' });
    expect(movedCount(tidy, result)).toBe(1);
  });
});

describe('sectionBox', () => {
  it('pads the grid on every side', () => {
    const result = gridLayout([item('a', 0, 0, 100, 80)], 1, 0, 0, 40, 60);
    expect(sectionBox(result, 80)).toEqual({ x: -40, y: -20, w: 260, h: 240 });
    expect(sectionBox(result, 0)).toEqual({ x: 40, y: 60, w: 100, h: 80 });
  });
});

describe('flowOrder', () => {
  const screens = ['Home', 'Search', 'Detail', 'Pay', 'About'].map((name, i) => item(name, (4 - i) * 500, 0, 390, 844, name));
  const order = (links: Array<[string, string]>, starts: string[]) => flowOrder(screens, { links, starts }).map((s) => s.id);

  it('follows links from the start, then adds what no link reaches in reading order', () => {
    expect(order([['Detail', 'Pay'], ['Home', 'Search'], ['Search', 'Detail']], ['Home'])).toEqual(['Home', 'Search', 'Detail', 'Pay', 'About']);
  });
  it('starts at a screen nothing links to when no start is marked, and copes with circles', () => {
    expect(order([['Search', 'Detail'], ['Detail', 'Search'], ['Pay', 'About']], [])).toEqual(['Pay', 'About', 'Detail', 'Search', 'Home']);
  });
  it('falls back to reading order without links', () => {
    expect(order([], [])).toEqual(['About', 'Pay', 'Detail', 'Search', 'Home']);
  });
});

describe('arrangeGroups', () => {
  const items = [item('a', 0, 0, 390, 844, 'Pay / Card'), item('b', 500, 0, 1440, 900, 'Home'), item('c', 2000, 0, 390, 844, 'Pay / Done'), item('d', 2500, 0, 1440, 900, 'Home 2')];
  const options = { ...DEFAULT_ARRANGE, auto: false, columns: 2, gapX: 100, gapY: 100 };

  it('gives every name its own grid, one below the other', () => {
    const { all, groups } = arrangeGroups(items, 'prefix', options, 200);
    expect(groups.map((g) => [g.name, at(g.result)])).toEqual([
      ['Pay', ['a@0,0', 'c@490,0']],
      ['Home', ['b@0,1044', 'd@1540,1044']],
    ]);
    expect([all.width, all.height, all.placements.length]).toEqual([2980, 1944, 4]);
  });
  it('groups by size with the largest first', () => {
    expect(arrangeGroups(items, 'size', options, 200).groups.map((g) => g.name)).toEqual(['1440 × 900', '390 × 844']);
  });
  it('is the plain grid without grouping', () => {
    expect(arrangeGroups(items, 'none', options, 200).all).toEqual(arrange(items, options));
  });
});

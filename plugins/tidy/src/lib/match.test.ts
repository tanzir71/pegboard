import { describe, expect, it } from 'vitest';
import { align, baseName, countLayers, findSets, structures, suggestName, sureness, type Shape } from './match';

let n = 0;
const s = (type: string, name: string, x: number, y: number, w: number, h: number, kids: Shape[] = []): Shape => ({ id: `s${++n}`, name, type, x, y, w, h, kids });
const card = (name = 'Card', extra: Shape[] = []) =>
  s('FRAME', name, 0, 0, 320, 200, [s('RECTANGLE', 'Photo', 0, 0, 320, 120), s('TEXT', 'Title', 16, 136, 200, 20), s('TEXT', 'Price', 16, 160, 60, 16), ...extra]);
const top = (shapes: Shape[]) => shapes.map((shape) => ({ shape, parents: [] as string[] }));

describe('names', () => {
  it('drops numbers and copy, but never the whole name', () => {
    expect(['Card 3', 'Card copy', 'Card copy 12', 'Card', '404'].map(baseName)).toEqual(['Card', 'Card', 'Card', 'Card', '404']);
  });
  it('suggests the shared name, a shared path, or the fallback', () => {
    expect(suggestName(['Card 1', 'Card 2', 'Card copy'], 'Component')).toBe('Card');
    expect(suggestName(['Plan / Basic', 'Plan / Team', 'Plan / Company'], 'Component')).toBe('Plan');
    expect(suggestName(['Frame 12', 'Frame 13'], 'Component')).toBe('Component');
  });
});

describe('structures', () => {
  it('sees types and order, not names, and treats a group like a frame', () => {
    const read = structures();
    expect(read(card())).toBe(read(card('Other')));
    expect(read(s('GROUP', 'G', 0, 0, 1, 1, [s('TEXT', 'a', 0, 0, 1, 1)]))).toBe(read(s('FRAME', 'F', 0, 0, 1, 1, [s('TEXT', 'b', 0, 0, 1, 1)])));
    expect(read(card())).not.toBe(read(card('Card', [s('TEXT', 'Badge', 0, 0, 1, 1)])));
  });
});

describe('align', () => {
  it('pairs layers around one that only one side has', () => {
    const a = card('Card', [s('FRAME', 'Button', 16, 180, 90, 32, [s('TEXT', 'Label', 8, 8, 60, 16)])]);
    const b = card('Card');
    const plan = align(a, b);
    expect(plan.pairs.map((p) => `${p.a.name}=${p.b.name}`)).toEqual(['Card=Card', 'Photo=Photo', 'Title=Title', 'Price=Price']);
    expect(plan.missing.map((m) => [m.a.name, m.path])).toEqual([['Button', [3]]]);
    expect(align(b, a).extra.map((e) => e.name)).toEqual(['Button']);
  });
  it('uses names when a middle layer is missing', () => {
    const b = card();
    b.kids.splice(1, 1);
    expect(align(card(), b).missing.map((m) => m.a.name)).toEqual(['Title']);
  });
});

describe('sureness', () => {
  it('is 1 for twins, less for another size, and low for something else', () => {
    expect(sureness(card(), card())).toBe(1);
    const wide = card();
    wide.w = 640;
    expect(sureness(card(), wide)).toBeGreaterThan(0.8);
    expect(sureness(card(), wide)).toBeLessThan(0.95);
    expect(sureness(card(), s('FRAME', 'Header', 0, 0, 1440, 80, [s('VECTOR', 'Logo', 0, 0, 40, 40)]))).toBeLessThan(0.4);
    expect(sureness(card(), s('TEXT', 'Card', 0, 0, 320, 200))).toBe(0);
  });
});

describe('findSets', () => {
  it('groups cards, takes in one with an extra badge as the main one, and leaves loners out', () => {
    const rich = card('Card', [s('FRAME', 'Badge', 250, 12, 60, 20, [s('TEXT', 'Label', 4, 2, 40, 16)])]);
    const sets = findSets(top([card(), card('Card 2'), rich, s('FRAME', 'Header', 0, 0, 1440, 80, [s('VECTOR', 'Logo', 0, 0, 40, 40)])]));
    expect(sets).toHaveLength(1);
    expect(sets[0].main).toBe(rich);
    expect(sets[0].members.map((m) => m.shape.name).sort()).toEqual(['Card', 'Card', 'Card 2']);
    expect(sets[0].layers).toBe(countLayers(rich));
  });
  it('leaves out a part that comes once with every card, and keeps one that repeats inside', () => {
    const row = () => s('FRAME', 'Row', 0, 0, 280, 24, [s('VECTOR', 'Check', 0, 0, 16, 16), s('TEXT', 'Label', 24, 0, 200, 16)]);
    const plan = (rows: number) => {
      const foot = s('FRAME', 'Foot', 16, 300, 280, 40, [s('TEXT', 'Price', 0, 0, 80, 20), s('TEXT', 'Period', 90, 0, 80, 20)]);
      return s('FRAME', 'Plan', 0, 0, 320, 400, [s('TEXT', 'Title', 0, 0, 100, 20), ...Array.from({ length: rows }, row), foot]);
    };
    const plans = [plan(4), plan(4), plan(4)];
    const list = plans.map((shape) => ({ shape, parents: [] as string[] }));
    for (const p of plans) for (const kid of p.kids) if (kid.type === 'FRAME') list.push({ shape: kid, parents: [p.id] });
    const sets = findSets(list);
    expect(sets.map((set) => [set.main.name, set.members.length, set.within])).toEqual([
      ['Plan', 3, null],
      ['Row', 12, 'Plan'],
    ]);
  });
  it('never puts a layer and its own parent in one set', () => {
    const inner = card();
    const outer = s('FRAME', 'Card', 0, 0, 320, 200, inner.kids.concat(inner));
    expect(findSets([{ shape: outer, parents: [] }, { shape: inner, parents: [outer.id] }])).toEqual([]);
  });
});

import { describe, expect, it } from 'vitest';
import { FILTER_SPECS, createFilter, placeFilter, refit, withMix, type Filter } from './filters';
import { cleanSaved, clipText, matches, readClip, readRecipe, sameStack, saveLook, stackFor } from './recipe';
import { MAX_NAME, MAX_SAVED } from './saved';
import { LOOKS, buildLook, fitStack, lookOf } from '../presets/filters';

const blur: Filter = { ...createFilter('gaussian', 1), values: { radius: 20 } };
const stack = [blur, withMix(createFilter('invert', 2), { blend: 'MULTIPLY', opacity: 40 })];

describe('recipes', () => {
  it('survive being copied and pasted, blend and all', () => {
    const pasted = readClip(clipText({ stack, side: 1600 }));
    expect(pasted).not.toBeNull();
    expect(pasted && pasted.side).toBe(1600);
    expect(pasted && sameStack(pasted.stack, stack)).toBe(true);
  });
  it('are not found in other text', () => {
    for (const text of ['hello', '{"kind":"something"}', '', '[1,2]', null, clipText({ stack: [], side: 100 })]) expect(readClip(text)).toBeNull();
  });
  it('drop what this version does not know and fill in what is missing', () => {
    const read = readRecipe({ stack: [{ kind: 'from-the-future' }, { kind: 'gaussian' }], side: 'x' });
    expect(read && read.stack.map((f) => f.kind)).toEqual(['gaussian']);
    expect(read && read.side).toBe(1200);
    expect(readRecipe({ stack: [{ kind: 'gone' }] })).toBeNull();
    expect(readRecipe(42)).toBeNull();
  });
  it('fit their sizes to another picture', () => {
    expect(stackFor({ stack, side: 1000 }, 2500)[0].values.radius).toBe(50);
    expect(stackFor({ stack, side: 1000 }, 1000)).toBe(stack);
    // The other settings are not sizes.
    expect(stackFor({ stack, side: 1000 }, 2500)[1]).toEqual(stack[1]);
  });
});

describe('saved looks', () => {
  it('are added first, renamed never, and replaced by name', () => {
    const one = saveLook([], '  Autumn   campaign ', { stack, side: 1200 });
    expect(one).toMatchObject([{ id: 'own-1', name: 'Autumn campaign', side: 1200 }]);
    const two = saveLook(one, 'Posts', { stack: [blur], side: 800 });
    expect(two.map((s) => s.name)).toEqual(['Posts', 'Autumn campaign']);
    expect(two[0].id).toBe('own-2');
    const three = saveLook(two, 'autumn campaign', { stack: [blur], side: 900 });
    expect(three.map((s) => s.id)).toEqual(['own-1', 'own-2']);
    expect(three[0]).toMatchObject({ name: 'autumn campaign', side: 900 });
  });
  it('need a name and an effect', () => {
    expect(saveLook([], '   ', { stack, side: 1200 })).toEqual([]);
    expect(saveLook([], 'Empty', { stack: [], side: 1200 })).toEqual([]);
  });
  it('are checked when they are read back', () => {
    const good = saveLook([], 'Good', { stack, side: 1200 })[0];
    expect(cleanSaved([good, null, { id: 'own-2', name: 'No stack' }, { ...good }, { ...good, id: 'own-3', name: 'x'.repeat(90) }]).map((s) => s.name)).toEqual(['Good', 'x'.repeat(MAX_NAME)]);
    expect(cleanSaved('nope')).toEqual([]);
    expect(cleanSaved(Array.from({ length: 80 }, (_v, i) => ({ ...good, id: `own-${i}` }))).length).toBe(MAX_SAVED);
  });
});

describe('order and size', () => {
  const ids = (list: Filter[]) => list.map((f) => f.id);
  const list = [1, 2, 3, 4].map((id) => createFilter('invert', id));
  it('takes a filter out and puts it back elsewhere', () => {
    expect(ids(placeFilter(list, 0, 2))).toEqual([2, 3, 1, 4]);
    expect(ids(placeFilter(list, 3, 0))).toEqual([4, 1, 2, 3]);
    expect(ids(placeFilter(list, 1, 99))).toEqual([1, 3, 4, 2]);
    expect(placeFilter(list, 2, 2)).toBe(list);
    expect(ids(list)).toEqual([1, 2, 3, 4]);
  });
  it('keeps sizes inside their range when fitting', () => {
    expect(refit([{ ...blur, values: { radius: 200 } }], 100, 90000)[0].values.radius).toBeLessThanOrEqual(400);
    expect(refit([blur], 0, 500)).toEqual([blur]);
  });
  it('knows a look again after a trip through a tiny picture', () => {
    const look = LOOKS.filter((l) => l.id !== 'none' && buildLook(l).some((f) => f.kind === 'halftone'))[0];
    const small = fitStack(buildLook(look), 1200, 90);
    expect(lookOf(small, 90)).toBe(look.id);
    expect(lookOf(fitStack(small, 90, 1200), 1200)).toBe(look.id);
  });
});

describe('finding an effect', () => {
  const found = (text: string) => FILTER_SPECS.filter((s) => matches(text, s)).map((s) => s.kind);
  it('looks at names, groups and everyday words, all of them', () => {
    expect(found('')).toHaveLength(FILTER_SPECS.length);
    expect(found('halftone')).toContain('halftone');
    expect(found('BLUR')).toContain('gaussian');
    expect(found('blur zoom')).toEqual(['zoom']);
    expect(found('kuwahara')).toEqual(['oil']);
    expect(found('zzz')).toEqual([]);
  });
});

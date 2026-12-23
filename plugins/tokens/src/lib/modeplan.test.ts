import { describe, expect, it } from 'vitest';
import { col, n, sampleFile, to, v } from '../testing/sample';
import { copyName, planCollectionCopy, planModeCopy, planModeSwap } from './modeplan';

const file = () => {
  const f = sampleFile();
  f.collections.push({ id: 'brand', name: 'Brand', modes: [{ id: 'b1', name: 'dark' }, { id: 'b2', name: 'Contrast' }], defaultModeId: 'b1' });
  f.variables.push(v('bt', 'text/primary', 'brand', { b1: col('#FF0000'), b2: col('#FF0000') }), v('bg', 'gray/900', 'brand', { b1: to('text'), b2: n(1) }));
  return f;
};

describe('mode plans', () => {
  it('copies a mode to another collection by name', () => {
    const plan = planModeCopy(file(), { collection: 'theme', mode: 'd' }, { collection: 'brand', mode: 'b2' });
    expect(plan.moves).toEqual([{ id: 'bt', name: 'text/primary', mode: 'b2', from: col('#FF0000'), to: to('paper') }]);
    expect(plan.unmatched).toEqual(['icon/primary', 'text/raw', 'text/lost']);
  });
  it('will not make a variable point back to itself', () => {
    const f = file();
    f.variables.push(v('p2', 'text/primary', 'prim', { p: col('#000000') }));
    f.variables.find((x) => x.id === 'text')!.values.l = to('p2');
    const plan = planModeCopy(f, { collection: 'theme', mode: 'l' }, { collection: 'prim', mode: 'p' });
    expect(plan.moves).toEqual([]);
    expect(plan.skipped).toEqual([{ name: 'text/primary', reason: 'Would point back to itself' }]);
  });
  it('trades two modes', () => {
    const plan = planModeSwap(file(), 'theme', 'l', 'd');
    expect(plan.moves.filter((m) => m.id === 'raw')).toEqual([
      { id: 'raw', name: 'text/raw', mode: 'l', from: col('#111111'), to: col('#FAFAFA') },
      { id: 'raw', name: 'text/raw', mode: 'd', from: col('#FAFAFA'), to: col('#111111') },
    ]);
  });
  it('copies a collection into another, pairing modes by name without adding any', () => {
    const plan = planCollectionCopy(file(), 'theme', 'brand', true)!;
    expect(plan.modes.map((m) => [m.targetName, m.sourceName, m.byName])).toEqual([['dark', 'Dark', true], ['Contrast', 'Light', false]]);
    expect(plan.lostModes).toEqual([]);
    expect(plan.create.map((x) => x.name)).toEqual(['icon/primary', 'text/raw', 'text/lost']);
    expect(plan.kept).toBe(1);
    expect(planCollectionCopy(file(), 'theme', 'brand', false)!.update).toHaveLength(1);
    expect(planCollectionCopy(file(), 'theme', 'prim', true)!.lostModes).toEqual(['Dark']);
  });
  it('names copies', () => {
    expect(copyName('Brand', ['Brand'])).toBe('Brand copy');
    expect(copyName('Brand', ['Brand copy', 'Brand copy 2'])).toBe('Brand copy 3');
  });
});

import { describe, expect, it } from 'vitest';
import { sampleFile, to, v } from '../testing/sample';
import { blockersOf, buildUsage, planMerge, styleTwins, variableTwins, type StyleInfo, type UseCount } from './usage';

const style = (id: string, name: string, signature: string, refs: string[] = []): StyleInfo => ({ id, kind: 'paint', name, description: '', signature, preview: { note: '' }, refs });

describe('usage', () => {
  it('counts layers, variables, styles and interactions together', () => {
    const counts = new Map<string, UseCount>([
      ['text', { layers: 3, inInstances: 2, prototypes: 0 }],
      ['ink2', { layers: 0, inInstances: 0, prototypes: 1 }],
    ]);
    const { items } = buildUsage(sampleFile(), [style('S:1', 'Paper', 'a', ['paper'])], counts);
    const item = (id: string) => items.find((i) => i.id === id)!;
    expect(item('text').total).toBe(5);
    // Not on any layer, but two theme variables and a broken one point at it.
    expect(item('ink')).toMatchObject({ total: 3, variables: ['text/primary', 'icon/primary', 'text/lost'] });
    expect(item('paper').styles).toEqual(['Paper']);
    expect(item('ink2').total).toBe(1);
    expect(blockersOf(item('ink2'))).toBe('1 interaction');
    expect(item('s4').total).toBe(0);
    expect(blockersOf(item('s4'))).toBeNull();
    expect(item('lost').broken).toBe('Points to a variable that was deleted');
  });
  it('counts a variable used by an extended collection as used', () => {
    const file = sampleFile();
    file.overrideRefs.push({ collection: 'Brand B', id: 's4' });
    expect(buildUsage(file, [], new Map()).items.find((i) => i.id === 's4')!.variables).toEqual(['Brand B']);
  });
  it('finds copies, but not the semantic names built on a primitive', () => {
    expect(variableTwins(sampleFile())).toEqual([['ink', 'ink2'], ['text', 'icon']]);
    const file = sampleFile();
    file.variables.push(v('ink3', 'text/ink', 'prim', { p: to('ink') }));
    expect(variableTwins(file).some((set) => set.indexOf('ink3') !== -1)).toBe(false);
  });
  it('puts the most used of a set first', () => {
    const { twins } = buildUsage(sampleFile(), [], new Map([['ink2', { layers: 9, inInstances: 0, prototypes: 0 }]]));
    expect(twins[0].ids).toEqual(['ink2', 'ink']);
  });
  it('groups styles that look the same', () => {
    expect(styleTwins([style('1', 'a', 'x'), style('2', 'b', 'x'), style('3', 'c', 'y')])).toEqual([['1', '2']]);
  });
  it('plans a merge: which values move, and when it would eat its own tail', () => {
    expect(planMerge(sampleFile(), 'ink2', ['ink']).values).toEqual([{ id: 'text', mode: 'l' }, { id: 'icon', mode: 'l' }, { id: 'lost', mode: 'd' }]);
    expect(planMerge(sampleFile(), 'text', ['ink']).problem).toBe('text/primary gets its value from gray/900. Keep gray/900 instead.');
    expect(planMerge(sampleFile(), 's4', ['ink']).problem).toBe('gray/900 is not the same kind of variable as space/4.');
  });
});

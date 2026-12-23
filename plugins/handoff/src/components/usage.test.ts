import { describe, expect, it } from 'vitest';
import { sampleToolRow } from '../lib/sample';
import { blankLayout, blankNode } from '../lib/snapshot';
import { variablesUsed } from './usage';

describe('variablesUsed', () => {
  it('lists colours with a swatch, then numbers with the value they have here', () => {
    const used = variablesUsed(sampleToolRow().root);
    expect(used.map((v) => `${v.name} ${v.value} x${v.count}`)).toEqual([
      'accent/label #EBCE87 x1',
      'surface/border #D8DDE3 x1',
      'surface/card #FFFFFF x1',
      'surface/card-2 #E3E6EB x1',
      'text/muted #4A525E x1',
      'text/primary #12181F x1',
      'space/4 16 x2',
      'space/3 12 x1',
    ]);
    expect(used[0].swatch).toBe('#EBCE87');
    expect(used[6].swatch).toBeUndefined();
  });
  it('counts gradient stops and shadows, and reads radius, opacity and stroke weight', () => {
    const black = { r: 0, g: 0, b: 0, a: 1 };
    const node = blankNode({
      layout: blankLayout(),
      opacity: 0.5,
      radius: { tl: 8, tr: 8, br: 8, bl: 8 },
      fills: [{ kind: 'gradient', type: 'linear', angle: 90, opacity: 1, stops: [{ position: 0, color: black, variable: 'ink' }, { position: 1, color: black, variable: 'ink' }] }],
      effects: [{ kind: 'drop-shadow', color: { ...black, a: 0.5 }, variable: 'shade', x: 0, y: 1, blur: 2, spread: 0 }],
      bound: { radius: 'radius/m', opacity: 'opacity/half', strokeWeight: 'line/thin' },
    });
    expect(variablesUsed(node)).toEqual([
      { name: 'ink', value: '#000000', swatch: '#000000', count: 2 },
      { name: 'shade', value: '#00000080', swatch: 'rgba(0, 0, 0, 0.5)', count: 1 },
      { name: 'opacity/half', value: '50%', count: 1 },
      { name: 'radius/m', value: '8', count: 1 },
    ]);
  });
  it('is empty for a layer without variables', () => {
    expect(variablesUsed(blankNode({ width: 10, height: 10 }))).toEqual([]);
  });
});

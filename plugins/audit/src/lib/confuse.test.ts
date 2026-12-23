import { describe, expect, it } from 'vitest';
import { CLOSE, MERGE, confusedPairs, pairLayers, type FrameColour } from './confuse';
import { simulateColor } from './vision';

const use = (hex: string, name: string, ids: string[]): FrameColour => ({ hex, layers: ids.length, ids, names: [name] });
const olive = use('#7A7A1F', 'Archived', ['1', '2']);
const red = use('#C0392B', 'Failed', ['3']);
const green = use('#4E7F2A', 'Paid', ['4', '2']);
const blue = use('#1D4ED8', 'Link', ['5']);
const all = [olive, red, green, blue];

describe('confusedPairs', () => {
  it('finds nothing when the colours are left as they are', () => {
    expect(confusedPairs(all, (c) => c)).toEqual([]);
  });

  it('finds the red and green pairs for deuteranopia and leaves blue out', () => {
    const pairs = confusedPairs(all, (c) => simulateColor(c, 'deuteranopia'));
    expect(pairs.length).toBeGreaterThan(0);
    for (const p of pairs) {
      expect(p.before).toBeGreaterThanOrEqual(12);
      expect(p.after).toBeLessThanOrEqual(CLOSE);
      expect(p.level).toBe(p.after <= MERGE ? 'merge' : 'close');
      expect([p.a.hex, p.b.hex]).not.toContain(blue.hex);
    }
    expect(pairs[0].after).toBeLessThanOrEqual(pairs[pairs.length - 1].after);
  });

  it('does not report shades that were already near, and skips what is not a colour', () => {
    const greys = [use('#F5F5F5', 'Panel', ['1']), use('#FFFFFF', 'Card', ['2']), use('nope', 'Broken', ['3'])];
    expect(confusedPairs(greys, (c) => simulateColor(c, 'achromatopsia'))).toEqual([]);
  });

  it('names each layer once', () => {
    expect(pairLayers({ a: olive, b: green })).toEqual(['1', '2', '4']);
  });
});

import { describe, expect, it } from 'vitest';
import { changeMap, colorTally, distance, groupNear, swapChanges, toLab } from './colors';

const use = (hex: string, uses: number) => ({ hex, uses });
const far = (a: string, b: string) => distance(toLab(a), toLab(b));

describe('distance', () => {
  it('runs from 0 for the same colour to 100 for black and white', () => {
    expect(far('#4F46E5', '#4F46E5')).toBe(0);
    expect(far('#000000', '#FFFFFF')).toBeCloseTo(100, 1);
  });
  it('is small for a typo and large for another step of a scale', () => {
    expect(far('#4F46E5', '#4F47E6')).toBeLessThan(0.5);
    expect(far('#111827', '#1F2937')).toBeGreaterThan(5);
  });
});

describe('groupNear', () => {
  const colors = [use('#FAFAFA', 3), use('#4F46E5', 120), use('#4F47E6', 4), use('#F9FAFB', 60), use('#DC2626', 9)];
  it('gathers near-duplicates under the most used one', () => {
    const groups = groupNear(colors, 2);
    expect(groups.map((g) => [g.lead.hex, g.near.map((n) => n.hex)])).toEqual([
      ['#4F46E5', ['#4F47E6']],
      ['#F9FAFB', ['#FAFAFA']],
      ['#DC2626', []],
    ]);
  });
  it('keeps everything apart at 0', () => {
    expect(groupNear(colors, 0).every((g) => g.near.length === 0)).toBe(true);
  });
  it('does not chain small steps into one group', () => {
    // Greys a step apart: each is near its neighbour, but the ends are not near each other.
    const greys = ['#808080', '#858585', '#8A8A8A', '#8F8F8F', '#949494', '#999999'].map((hex, i) => use(hex, 10 - i));
    const groups = groupNear(greys, 3);
    expect(groups.length).toBeGreaterThan(1);
    for (const g of groups) for (const n of g.near) expect(far(g.lead.hex, n.hex)).toBeLessThanOrEqual(3);
  });
  it('handles two thousand colours quickly', () => {
    const many = Array.from({ length: 2000 }, (_v, i) => use(`#${((i * 8191) % 16777216).toString(16).padStart(6, '0').toUpperCase()}`, i));
    const start = Date.now();
    groupNear(many, 2);
    expect(Date.now() - start).toBeLessThan(4000);
  });
});

describe('colorTally', () => {
  it('counts uses, layers, places and names', () => {
    const tally = colorTally();
    tally.add('#111827', 'text', '1', { linked: true, followed: false, name: 'text/strong' });
    tally.add('#111827', 'stroke', '1', { linked: false, followed: false });
    tally.add('#111827', 'text', '2', { linked: true, followed: true, name: 'text/strong' });
    expect(tally.list()).toEqual([{ hex: '#111827', uses: 3, layers: 2, places: { text: 2, stroke: 1 }, linked: 2, followed: 1, names: ['text/strong'] }]);
  });
});

describe('changeMap', () => {
  it('looks up both sides of a swap and drops changes to itself', () => {
    const find = changeMap(swapChanges('#FFFFFF', '#000000').concat([{ from: '#ff0000', to: { kind: 'color', hex: '#FF0000' } }]));
    expect(find('#FFFFFF')).toEqual({ kind: 'color', hex: '#000000' });
    expect(find('#000000')).toEqual({ kind: 'color', hex: '#FFFFFF' });
    expect(find('#FF0000')).toBeUndefined();
  });
});

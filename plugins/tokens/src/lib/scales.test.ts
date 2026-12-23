import { describe, expect, it } from 'vitest';
import { hexToRgb, type RGB } from '@ofp/shared';
import { colorRamp, DEFAULT_RAMP, hueName, lineHeightFor, RAMP_STEPS, sizeName, spacingScale, typeScale, TYPE_RATIOS } from './scales';

const rgb = (hex: string): RGB => {
  const c = hexToRgb(hex);
  if (!c) throw new Error(`Bad hex ${hex}`);
  return c;
};

describe('colorRamp', () => {
  const blue = colorRamp(rgb('#3B82F6'));

  it('makes eleven steps from 50 to 950', () => {
    expect(blue.map((s) => s.step)).toEqual([50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950]);
    expect(RAMP_STEPS).toHaveLength(11);
  });
  it('keeps the base colour, untouched, on the step nearest its lightness', () => {
    expect(blue.filter((s) => s.base).map((s) => [s.step, s.hex])).toEqual([[500, '#3B82F6']]);
    const plum = colorRamp(rgb('#6A4366'));
    expect(plum.filter((s) => s.base).map((s) => [s.step, s.hex])).toEqual([[700, '#6A4366']]);
  });
  it('gives the known ramp for a known blue', () => {
    expect(blue.map((s) => s.hex)).toEqual(['#F0F6FF', '#DCE9FF', '#B4D1FF', '#8BB7FF', '#619DFF', '#3B82F6', '#2165D2', '#0D4AA8', '#053379', '#051E48', '#06152F']);
  });
  it('runs from light to dark without a step out of order', () => {
    for (const ramp of [blue, colorRamp(rgb('#6A4366')), colorRamp(rgb('#EAB308')), colorRamp(rgb('#FFFFFF')), colorRamp(rgb('#000000'))]) {
      for (let i = 1; i < ramp.length; i++) expect(ramp[i].l).toBeLessThanOrEqual(ramp[i - 1].l + 1e-6);
    }
    expect(blue[0].l).toBeCloseTo(0.97, 2);
    expect(blue[10].l).toBeCloseTo(0.2, 2);
  });
  it('tapers chroma toward both ends', () => {
    const peak = blue[5].c;
    expect(blue[0].c).toBeLessThan(peak * 0.2);
    expect(blue[10].c).toBeLessThan(peak * 0.4);
    for (const s of blue) expect(s.c).toBeLessThanOrEqual(peak + 1e-6);
  });
  it('stays inside sRGB', () => {
    for (const hex of ['#3B82F6', '#00FF00', '#FF00FF', '#EAB308']) {
      for (const s of colorRamp(rgb(hex))) {
        for (const v of [s.color.r, s.color.g, s.color.b]) {
          expect(v).toBeGreaterThanOrEqual(0);
          expect(v).toBeLessThanOrEqual(1);
        }
      }
    }
  });
  it('reports contrast against white and black', () => {
    expect(blue[5].onWhite).toBeCloseTo(3.68, 2);
    expect(blue[5].onBlack).toBeCloseTo(5.71, 2);
    // The two ratios of any colour multiply to 21, the ratio of black on white.
    for (const s of blue) expect(s.onWhite * s.onBlack).toBeCloseTo(21, 6);
    for (let i = 1; i < blue.length; i++) expect(blue[i].onWhite).toBeGreaterThan(blue[i - 1].onWhite);
  });
  it('spaces lightness evenly when the base is not anchored', () => {
    const free = colorRamp(rgb('#3B82F6'), { ...DEFAULT_RAMP, anchor: false });
    expect(free.some((s) => s.base)).toBe(false);
    expect(free[5].hex).toBe('#2F76E9');
    // 100 sits one eighteenth of the way down, 500 exactly half way.
    expect(free[1].l).toBeCloseTo(0.97 - 0.77 / 18, 2);
    expect(free[5].l).toBeCloseTo(0.585, 2);
  });
  it('pulls the ends together with the soft curve', () => {
    const soft = colorRamp(rgb('#3B82F6'), { ...DEFAULT_RAMP, curve: 'soft' });
    expect(soft[1].hex).toBe('#E4EEFF');
    expect(soft[1].l).toBeGreaterThan(blue[1].l);
    expect(soft[9].l).toBeLessThan(blue[9].l);
    expect(soft[5].hex).toBe('#3B82F6');
  });
  it('keeps a grey neutral', () => {
    const grey = colorRamp(rgb('#808080'));
    expect(grey.map((s) => s.hex)).toEqual(['#F5F5F5', '#E7E7E7', '#CCCCCC', '#B2B2B2', '#999999', '#808080', '#666666', '#4E4E4E', '#363636', '#202020', '#161616']);
  });
  it('accepts the two lightness ends in either order', () => {
    const swapped = colorRamp(rgb('#3B82F6'), { ...DEFAULT_RAMP, lightest: 0.2, darkest: 0.97 });
    expect(swapped.map((s) => s.hex)).toEqual(blue.map((s) => s.hex));
  });
  it('follows a narrower lightness range', () => {
    const narrow = colorRamp(rgb('#3B82F6'), { ...DEFAULT_RAMP, lightest: 0.9, darkest: 0.3, anchor: false });
    expect(narrow[0].l).toBeCloseTo(0.9, 2);
    expect(narrow[10].l).toBeCloseTo(0.3, 2);
  });
});

describe('hueName', () => {
  it('names common brand colours', () => {
    const names: Array<[string, string]> = [
      ['#EF4444', 'red'],
      ['#F43F5E', 'red'],
      ['#F97316', 'orange'],
      ['#EAB308', 'yellow'],
      ['#84CC16', 'lime'],
      ['#22C55E', 'green'],
      ['#14B8A6', 'teal'],
      ['#06B6D4', 'cyan'],
      ['#3B82F6', 'blue'],
      ['#2563EB', 'blue'],
      ['#6366F1', 'indigo'],
      ['#8B5CF6', 'purple'],
      ['#A855F7', 'purple'],
      ['#D946EF', 'purple'],
      ['#6A4366', 'purple'],
      ['#EC4899', 'pink'],
    ];
    for (const [hex, name] of names) expect([hex, hueName(rgb(hex))]).toEqual([hex, name]);
  });
  it('calls weak colours grey', () => {
    expect(hueName(rgb('#808080'))).toBe('grey');
    expect(hueName(rgb('#64748B'))).toBe('grey');
    expect(hueName(rgb('#FFFFFF'))).toBe('grey');
  });
});

describe('typeScale', () => {
  it('multiplies the base by the ratio for each step', () => {
    expect(typeScale({ base: 16, ratio: 1.25, up: 5, down: 2, round: 1 })).toEqual([
      { name: 'xs', value: 10 },
      { name: 'sm', value: 13 },
      { name: 'base', value: 16 },
      { name: 'lg', value: 20 },
      { name: 'xl', value: 25 },
      { name: '2xl', value: 31 },
      { name: '3xl', value: 39 },
      { name: '4xl', value: 49 },
    ]);
  });
  it('keeps two decimals when rounding is off', () => {
    expect(typeScale({ base: 16, ratio: TYPE_RATIOS['perfect-fourth'], up: 3, down: 1, round: 0 }).map((s) => s.value)).toEqual([12, 16, 21.33, 28.43, 37.9]);
  });
  it('rounds to a grid', () => {
    expect(typeScale({ base: 16, ratio: 1.5, up: 3, down: 0, round: 4 }).map((s) => s.value)).toEqual([16, 24, 36, 56]);
    expect(typeScale({ base: 16, ratio: 1.2, up: 2, down: 0, round: 0.5 }).map((s) => s.value)).toEqual([16, 19, 23]);
  });
  it('never goes below one pixel and ignores negative counts', () => {
    expect(typeScale({ base: 2, ratio: 2, up: 0, down: 3, round: 1 }).map((s) => s.value)).toEqual([1, 1, 1, 2]);
    expect(typeScale({ base: 16, ratio: 1.2, up: -2, down: -1, round: 1 })).toEqual([{ name: 'base', value: 16 }]);
  });
  it('names steps like T-shirts', () => {
    expect([-4, -3, -2, -1, 0, 1, 2, 3, 4].map(sizeName)).toEqual(['3xs', '2xs', 'xs', 'sm', 'base', 'lg', 'xl', '2xl', '3xl']);
  });
  it('lists the named ratios', () => {
    expect(TYPE_RATIOS).toEqual({ 'minor-third': 1.2, 'major-third': 1.25, 'perfect-fourth': 1.333, golden: 1.618 });
  });
});

describe('spacingScale', () => {
  it('counts up in whole units', () => {
    expect(spacingScale({ base: 4, series: 'linear', steps: 6, ratio: 2 })).toEqual([
      { name: '1', value: 4 },
      { name: '2', value: 8 },
      { name: '3', value: 12 },
      { name: '4', value: 16 },
      { name: '5', value: 20 },
      { name: '6', value: 24 },
    ]);
    expect(spacingScale({ base: 2.5, series: 'linear', steps: 3, ratio: 2 }).map((s) => s.value)).toEqual([2.5, 5, 7.5]);
  });
  it('multiplies by the ratio and rounds to whole pixels', () => {
    expect(spacingScale({ base: 4, series: 'geometric', steps: 6, ratio: 2 }).map((s) => s.value)).toEqual([4, 8, 16, 32, 64, 128]);
    expect(spacingScale({ base: 4, series: 'geometric', steps: 6, ratio: 1.5 }).map((s) => s.value)).toEqual([4, 6, 9, 14, 20, 30]);
  });
  it('always grows, even when the ratio is too small to move a pixel', () => {
    expect(spacingScale({ base: 4, series: 'geometric', steps: 5, ratio: 1.05 }).map((s) => s.value)).toEqual([4, 5, 6, 7, 8]);
  });
  it('makes at least one step', () => {
    expect(spacingScale({ base: 8, series: 'linear', steps: 0, ratio: 2 })).toEqual([{ name: '1', value: 8 }]);
  });
});

describe('lineHeightFor', () => {
  it('tightens from the body size up and never goes under 110 per cent', () => {
    expect([12, 16, 24, 40, 96].map((size) => lineHeightFor(size, 150, 16, true))).toEqual([150, 150, 135, 125, 115]);
    expect(lineHeightFor(4000, 150, 16, true)).toBe(110);
  });

  it('leaves every size alone when it is switched off, and a tight base stays tight', () => {
    expect(lineHeightFor(96, 150, 16, false)).toBe(150);
    expect(lineHeightFor(96, 100, 16, true)).toBe(100);
  });
});

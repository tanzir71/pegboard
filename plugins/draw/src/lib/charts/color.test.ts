import { hexToRgb, rgbToHex, simulateVision, type RGB } from '@ofp/shared';
import { describe, expect, it } from 'vitest';
import { CHROME, MAX_COLORS, PALETTE_SETS, assignColors, contrast, diverge, fromLch, opposite, ramp, steps, textOn, toLch, type ChartTheme } from './color';

const THEMES: ChartTheme[] = ['light', 'dark'];
/** How far apart two colours look, in OKLab times 100. */
const apart = (a: string, b: string): number => {
  const p = toLch(a);
  const q = toLch(b);
  return 100 * Math.hypot(p.l - q.l, p.c * Math.cos(p.h) - q.c * Math.cos(q.h), p.c * Math.sin(p.h) - q.c * Math.sin(q.h));
};

describe('palettes', () => {
  it('come in both themes, eight different colours each', () => {
    expect(PALETTE_SETS).toHaveLength(9);
    for (const set of PALETTE_SETS)
      for (const theme of THEMES) {
        expect(set[theme]).toHaveLength(MAX_COLORS);
        expect(set[theme].every((c) => /^#[0-9A-F]{6}$/.test(c))).toBe(true);
      }
  });
  it('keep neighbours apart for normal sight and for the common kinds of colour blindness', () => {
    for (const set of PALETTE_SETS)
      for (const theme of THEMES)
        for (let i = 1; i < MAX_COLORS; i++) {
          const [a, b] = [set[theme][i - 1], set[theme][i]];
          expect(apart(a, b), `${set.id} ${theme} ${i}`).toBeGreaterThan(15);
          for (const kind of ['protanopia', 'deuteranopia'] as const) {
            const see = (hex: string) => rgbToHex(simulateVision(hexToRgb(hex) as RGB, kind));
            expect(apart(see(a), see(b)), `${set.id} ${theme} ${i} ${kind}`).toBeGreaterThan(6);
          }
        }
  });
  it('never invent a ninth colour: what is over turns grey', () => {
    const ten = assignColors({ kind: 'set', id: 'clear' }, 10, 'light');
    expect(ten.slice(0, 8)).toEqual(PALETTE_SETS[0].light);
    expect(ten.slice(8)).toEqual([CHROME.light.rest, CHROME.light.rest]);
    expect(assignColors({ kind: 'own', name: 'x', colors: ['#FF0000'] }, 2, 'light')).toEqual(['#FF0000', CHROME.light.rest]);
  });
});

describe('one colour', () => {
  it('survives the trip through lightness, chroma and hue', () => {
    for (const hex of ['#0D99FF', '#6A4366', '#2E7A5A', '#808080']) expect(apart(fromLch(toLch(hex)), hex)).toBeLessThan(0.6);
  });
  it('steps from strong to faint, toward the ground', () => {
    for (const theme of THEMES) {
      const list = steps('#0D99FF', 5, theme);
      expect(new Set(list).size).toBe(5);
      const l = list.map((c) => toLch(c).l);
      for (let i = 1; i < 5; i++) expect(theme === 'light' ? l[i] > l[i - 1] : l[i] < l[i - 1]).toBe(true);
    }
  });
  it('gets stronger with the amount', () => {
    const l = [0, 0.25, 0.5, 0.75, 1].map((t) => toLch(ramp('#0D99FF', t, 'light')).l);
    for (let i = 1; i < l.length; i++) expect(l[i]).toBeLessThan(l[i - 1]);
    expect(diverge('#0D99FF', '#F24822', 0, 'light')).toBe('#EFEFEF');
    expect(toLch(diverge('#0D99FF', '#F24822', -1, 'light')).h).toBeCloseTo(toLch(ramp('#0D99FF', 1, 'light')).h, 1);
  });
  it('finds another side for a middle, even when the palette has one hue', () => {
    expect(opposite(PALETTE_SETS[0].light)).not.toBe(PALETTE_SETS[0].light[0]);
    const other = opposite(['#0D99FF', '#66BBFF']);
    expect(apart(other, '#0D99FF')).toBeGreaterThan(20);
  });
});

describe('text on a fill', () => {
  it('can be read on every palette colour', () => {
    expect(textOn('#FFFFFF')).toBe('#1E1E1E');
    expect(textOn('#1E1E1E')).toBe('#FFFFFF');
    for (const set of PALETTE_SETS) for (const theme of THEMES) for (const c of set[theme]) expect(contrast(textOn(c), c)).toBeGreaterThan(3.5);
  });
});

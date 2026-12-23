import { describe, expect, it } from 'vitest';
import { contrastRatio, hexToRgb, rgbToHex, type RGBA } from '@ofp/shared';
import { liftToContrast, mirrorLightness, planDark } from './darkmode';
import type { Token } from './model';
import { rgbToOklch } from './oklch';

const rgba = (hex: string): RGBA => {
  const c = hexToRgb(hex);
  if (!c) throw new Error(`Bad hex ${hex}`);
  return { r: c.r, g: c.g, b: c.b, a: c.a === undefined ? 1 : c.a };
};
const color = (name: string, hex: string): Token => ({ name, type: 'color', description: '', scopes: [], values: { light: { kind: 'color', color: rgba(hex) } } });

const TOKENS: Token[] = [
  color('surface/bg', '#F1F3F5'),
  color('surface/card', '#FFFFFF'),
  color('text/primary', '#12181F'),
  color('text/muted', '#4A525E'),
  color('text/faint', '#79818D'),
  color('accent/signal', '#6A4366'),
  color('accent/blue', '#1D4ED8'),
  color('border', '#D8DDE3'),
  { name: 'text/kicker', type: 'color', description: '', scopes: [], values: { light: { kind: 'alias', collection: 'Color', name: 'text/primary' } } },
  { name: 'space/4', type: 'number', description: '', scopes: [], values: { light: { kind: 'number', value: 16 } } },
  { name: 'only/dark', type: 'color', description: '', scopes: [], values: { dark: { kind: 'color', color: rgba('#FF0000') } } },
];

describe('mirrorLightness', () => {
  it('swaps white and black and keeps alpha', () => {
    expect(rgbToHex(mirrorLightness(rgba('#FFFFFF')))).toBe('#000000');
    expect(mirrorLightness({ r: 0, g: 0, b: 0, a: 0.5 })).toMatchObject({ a: 0.5 });
    expect(rgbToHex(mirrorLightness({ r: 0, g: 0, b: 0, a: 0.5 }))).toBe('#FFFFFF80');
  });
  it('puts lightness at one minus what it was and keeps the hue', () => {
    for (const hex of ['#12181F', '#4A525E', '#6A4366', '#79818D']) {
      const before = rgbToOklch(rgba(hex));
      const after = rgbToOklch(mirrorLightness(rgba(hex)));
      expect(after.l).toBeCloseTo(1 - before.l, 2);
      expect(Math.abs(after.h - before.h)).toBeLessThan(3);
    }
  });
  it('gives the known mirror of known colours', () => {
    expect(rgbToHex(mirrorLightness(rgba('#12181F')))).toBe('#B4BDC6');
    expect(rgbToHex(mirrorLightness(rgba('#6A4366')))).toBe('#8E6489');
  });
  it('lands white on the black point and still turns black into white', () => {
    const grey = mirrorLightness(rgba('#FFFFFF'), 0.15);
    expect(rgbToOklch(grey).l).toBeCloseTo(0.15, 2);
    expect(grey.r).toBeCloseTo(grey.g, 3);
    expect(rgbToHex(mirrorLightness(rgba('#000000'), 0.15))).toBe('#FFFFFF');
    // Two near-white surfaces stay two colours instead of both turning black.
    expect(rgbToHex(mirrorLightness(rgba('#F1F3F5'), 0.15))).not.toBe(rgbToHex(grey));
  });
});

describe('liftToContrast', () => {
  const black = { r: 0, g: 0, b: 0 };
  it('returns the same colour when it already passes', () => {
    const c = rgba('#B4BDC6');
    expect(liftToContrast(c, black, 4.5)).toBe(c);
  });
  it('lightens just enough on a dark background', () => {
    const lifted = liftToContrast(rgba('#2356E0'), black, 4.5);
    expect(rgbToHex(lifted)).toBe('#336AF5');
    const ratio = contrastRatio(lifted, black);
    expect(ratio).toBeGreaterThanOrEqual(4.5);
    expect(ratio).toBeLessThan(4.6);
  });
  it('darkens on a light background and keeps alpha', () => {
    const lifted = liftToContrast({ ...rgba('#9AA4B2'), a: 0.4 }, { r: 1, g: 1, b: 1 }, 7);
    expect(contrastRatio(lifted, { r: 1, g: 1, b: 1 })).toBeGreaterThanOrEqual(7);
    expect(contrastRatio(lifted, { r: 1, g: 1, b: 1 })).toBeLessThan(7.15);
    expect(lifted.a).toBe(0.4);
  });
  it('stops at white or black when the ratio cannot be reached', () => {
    const mid = { r: 0.5, g: 0.5, b: 0.5 };
    expect(rgbToHex(liftToContrast(rgba('#909090'), mid, 15))).toBe('#FFFFFF');
    expect(rgbToHex(liftToContrast(rgba('#707070'), mid, 15))).toBe('#000000');
  });
});

describe('planDark', () => {
  const hexes = (floor: number, blackPoint = 0) => planDark(TOKENS, 'light', floor, blackPoint).rows.map((r) => [r.name, rgbToHex(r.after), r.lifted]);

  it('takes the lightest surface colour as the background', () => {
    const plan = planDark(TOKENS, 'light', 0);
    expect(plan.background && plan.background.name).toBe('surface/card');
    expect(plan.background && rgbToHex(plan.background.after)).toBe('#000000');
  });
  it('mirrors every plain colour in the mode and leaves the rest alone', () => {
    const plan = planDark(TOKENS, 'light', 0);
    expect(plan.rows.map((r) => r.name)).toEqual(['surface/bg', 'surface/card', 'text/primary', 'text/muted', 'text/faint', 'accent/signal', 'accent/blue', 'border']);
    expect(plan.aliases).toBe(1);
    expect(hexes(0)).toEqual([
      ['surface/bg', '#000000', false],
      ['surface/card', '#000000', false],
      ['text/primary', '#B4BDC6', false],
      ['text/muted', '#6E7683', false],
      ['text/faint', '#414853', false],
      ['accent/signal', '#8E6489', false],
      ['accent/blue', '#2356E0', false],
      ['border', '#020406', false],
    ]);
  });
  it('reports contrast before and after against the background', () => {
    const row = planDark(TOKENS, 'light', 0).rows[2];
    expect(row.contrastBefore).toBeCloseTo(17.85, 2);
    expect(row.contrastAfter).toBeCloseTo(11.02, 2);
  });
  it('lifts colours that met the floor before and would not after', () => {
    expect(hexes(4.5).filter((r) => r[2])).toEqual([
      ['accent/signal', '#90678C', true],
      ['accent/blue', '#3369F5', true],
    ]);
    const plan = planDark(TOKENS, 'light', 4.5);
    for (const row of plan.rows) if (row.contrastBefore >= 4.5) expect(row.contrastAfter).toBeGreaterThanOrEqual(4.5);
  });
  it('leaves colours that were already below the floor where the mirror put them', () => {
    const faint = planDark(TOKENS, 'light', 4.5).rows[4];
    expect(faint.contrastBefore).toBeLessThan(4.5);
    expect(faint.lifted).toBe(false);
    expect(rgbToHex(faint.after)).toBe('#414853');
    // At 7:1 the blue was not passing in the light mode either, so it is not lifted.
    expect(hexes(7).filter((r) => r[2]).map((r) => r[0])).toEqual(['text/muted', 'accent/signal']);
  });
  it('counts colours that end up on the same hex code', () => {
    expect(planDark(TOKENS, 'light', 0).collapsed).toBe(1);
    const spread = planDark(TOKENS, 'light', 0, 0.15);
    expect(spread.collapsed).toBe(0);
    expect(spread.background && rgbToOklch(spread.background.after).l).toBeCloseTo(0.15, 2);
    const bg = spread.rows[0];
    const card = spread.rows[1];
    expect(rgbToOklch(bg.after).l).toBeGreaterThan(rgbToOklch(card.after).l);
  });
  it('does not hold translucent colours to the floor', () => {
    const plan = planDark([color('surface/bg', '#FFFFFF'), { ...color('overlay', '#1D4ED8'), values: { light: { kind: 'color', color: { ...rgba('#1D4ED8'), a: 0.5 } } } }], 'light', 4.5);
    expect(plan.rows[1].lifted).toBe(false);
    expect(plan.rows[1].after.a).toBe(0.5);
    expect(plan.background && plan.background.name).toBe('surface/bg');
  });
  it('falls back to the lightest colour when no name says surface', () => {
    const plan = planDark([color('ink', '#111111'), color('paper', '#FAFAFA')], 'light', 4.5);
    expect(plan.background && plan.background.name).toBe('paper');
  });
  it('has no background when the mode holds no plain colour', () => {
    const plan = planDark(TOKENS, 'nope', 4.5);
    expect(plan).toEqual({ background: null, rows: [], aliases: 0, collapsed: 0 });
  });
});

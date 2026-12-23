import { describe, expect, it } from 'vitest';
import { hexToRgb, rgbToHex } from '@ofp/shared';
import { inGamut, oklchToRgb, rgbToOklch } from './oklch';

const rgb = (hex: string) => {
  const c = hexToRgb(hex);
  if (!c) throw new Error(`Bad hex ${hex}`);
  return c;
};

describe('rgbToOklch', () => {
  it('puts white at lightness 1 and black at 0, both without chroma', () => {
    const white = rgbToOklch(rgb('#FFFFFF'));
    expect(white.l).toBeCloseTo(1, 3);
    expect(white.c).toBeCloseTo(0, 3);
    const black = rgbToOklch(rgb('#000000'));
    expect(black.l).toBeCloseTo(0, 5);
    expect(black.c).toBeCloseTo(0, 5);
  });
  it('gives the published values for the sRGB primaries', () => {
    const red = rgbToOklch(rgb('#FF0000'));
    expect(red.l).toBeCloseTo(0.628, 3);
    expect(red.c).toBeCloseTo(0.2577, 3);
    expect(red.h).toBeCloseTo(29.23, 1);
    const green = rgbToOklch(rgb('#00FF00'));
    expect(green.l).toBeCloseTo(0.8664, 3);
    expect(green.h).toBeCloseTo(142.5, 1);
    const blue = rgbToOklch(rgb('#0000FF'));
    expect(blue.l).toBeCloseTo(0.452, 3);
    expect(blue.h).toBeCloseTo(264.05, 1);
  });
});

describe('oklchToRgb', () => {
  it('returns the colour it was given after a round trip', () => {
    for (const hex of ['#6A4366', '#3B82F6', '#F2C63E', '#12181F', '#F1F3F5', '#808080']) expect(rgbToHex(oklchToRgb(rgbToOklch(rgb(hex))))).toBe(hex);
  });
  it('pulls a colour outside sRGB back in by lowering chroma, keeping lightness and hue', () => {
    const wide = { l: 0.7, c: 0.4, h: 150 };
    expect(inGamut(wide)).toBe(false);
    const fitted = oklchToRgb(wide);
    for (const v of [fitted.r, fitted.g, fitted.b]) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }
    const back = rgbToOklch(fitted);
    expect(back.l).toBeCloseTo(0.7, 2);
    expect(back.c).toBeLessThan(0.4);
    expect(Math.abs(back.h - 150)).toBeLessThan(2);
  });
});

describe('inGamut', () => {
  it('accepts every sRGB colour and rejects chroma no screen in sRGB can show', () => {
    expect(inGamut(rgbToOklch(rgb('#FF0000')))).toBe(true);
    expect(inGamut({ l: 0.5, c: 0, h: 0 })).toBe(true);
    expect(inGamut({ l: 0.5, c: 0.37, h: 30 })).toBe(false);
    expect(inGamut({ l: 0.98, c: 0.2, h: 260 })).toBe(false);
  });
});

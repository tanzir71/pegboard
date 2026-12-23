import { rgbToHex, type RGBA } from '@ofp/shared';
import { describe, expect, it } from 'vitest';
import { darken, lchToRgb, lighten, mix, rgbToLch, shiftColor, type ModifySpace } from './colormath';
import { parseColor } from './colorparse';
import { rgbToOklch } from './oklch';

const c = (hex: string): RGBA => parseColor(hex)!;

describe('colour maths', () => {
  it('goes to CIE LCH and back', () => {
    for (const hex of ['#6A4366', '#3B82F6', '#00FF00', '#FFFFFF', '#000000', '#808080']) expect(rgbToHex(lchToRgb(rgbToLch(c(hex))))).toBe(hex);
    const red = rgbToLch(c('#FF0000'));
    // Reference values for sRGB red under D50.
    expect(red.l).toBeCloseTo(54.29, 1);
    expect(red.c).toBeCloseTo(106.84, 0);
    expect(red.h).toBeCloseTo(40.85, 0);
  });
  it('lightens and darkens by a share in every space', () => {
    for (const space of ['lch', 'srgb', 'p3', 'hsl', 'oklch'] as ModifySpace[]) {
      expect(rgbToHex(lighten(c('#6A4366'), 0, space))).toBe('#6A4366');
      expect(rgbToHex(lighten(c('#6A4366'), 1, space))).toBe('#FFFFFF');
      expect(rgbToHex(darken(c('#6A4366'), 1, space))).toBe('#000000');
      expect(rgbToOklch(lighten(c('#6A4366'), 0.3, space)).l).toBeGreaterThan(rgbToOklch(c('#6A4366')).l);
    }
    expect(rgbToHex(lighten(c('#804020'), 0.5, 'srgb'))).toBe('#C0A090');
    expect(lighten(c('#80402080'), 0.5).a).toBeCloseTo(0.502, 2);
  });
  it('mixes, going the short way round the hues', () => {
    expect(rgbToHex(mix(c('#FF0000'), c('#0000FF'), 0.5, 'srgb'))).toBe('#800080');
    const between = rgbToOklch(mix(c('#FF0000'), c('#FF00FF'), 0.5, 'oklch'));
    expect(between.h > 325 || between.h < 40).toBe(true);
    // Grey has no hue, so it must not pull blue through another colour.
    const soft = rgbToOklch(mix(c('#808080'), c('#0000FF'), 0.5, 'oklch'));
    expect(Math.abs(soft.h - rgbToOklch(c('#0000FF')).h)).toBeLessThan(2);
  });
  it('adjusts colours in bulk', () => {
    const none = { light: 0, saturate: 0, hue: 0, alpha: null };
    expect(shiftColor(c('#3B82F680'), none)).toEqual(c('#3B82F680'));
    expect(rgbToHex(shiftColor(c('#3B82F6'), { ...none, light: 100 }))).toBe('#FFFFFF');
    expect(rgbToOklch(shiftColor(c('#3B82F6'), { ...none, saturate: -100 })).c).toBeLessThan(0.001);
    expect(rgbToHex(shiftColor(c('#3B82F6'), { ...none, alpha: 40 }))).toBe('#3B82F666');
    const turned = rgbToOklch(shiftColor(c('#6A4366'), { ...none, hue: 90 }));
    expect(turned.l).toBeCloseTo(rgbToOklch(c('#6A4366')).l, 2);
  });
});

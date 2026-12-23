import { describe, expect, it } from 'vitest';
import { parseColor } from './colorparse';
import { elevationScale, SHADOW_LOOKS } from './elevation';
import { closeToBrand, harmonyColors, HARMONIES, hueGap, statusColors, tintedNeutral, uniqueNames } from './harmony';
import { rgbToOklch } from './oklch';
import { shadowCss } from './stylespec';

const c = (hex: string) => parseColor(hex)!;

describe('harmonies', () => {
  it('turns the hue by the right amount and keeps lightness', () => {
    const base = c('#3B82F6');
    const lch = rgbToOklch(base);
    for (const h of HARMONIES) {
      const colors = harmonyColors(base, h.id);
      expect(colors).toHaveLength(h.turns.length);
      expect(colors[0].color).toBe(base);
      expect(new Set(colors.map((x) => x.name)).size).toBe(colors.length);
      colors.forEach((x, i) => {
        const got = rgbToOklch(x.color);
        expect(got.l).toBeCloseTo(lch.l, 1);
        if (h.id !== 'mono') expect(hueGap(got.h, lch.h + h.turns[i])).toBeLessThan(6);
      });
    }
  });
  it('makes a quiet grey that leans to the brand', () => {
    const grey = rgbToOklch(tintedNeutral(c('#6A4366')));
    expect(grey.c).toBeGreaterThan(0.004);
    expect(grey.c).toBeLessThan(0.05);
    expect(hueGap(grey.h, rgbToOklch(c('#6A4366')).h)).toBeLessThan(12);
    expect(rgbToOklch(tintedNeutral(c('#777777'), 1)).c).toBeLessThan(0.002);
    expect(rgbToOklch(tintedNeutral(c('#6A4366'), 0)).c).toBeLessThan(0.002);
  });
  it('keeps status colours apart from the brand where it can', () => {
    for (const hex of ['#3B82F6', '#6A4366', '#22A35A', '#D92D20', '#F2A60C']) {
      const status = statusColors(c(hex));
      expect(status.map((s) => s.name)).toEqual(['success', 'warning', 'danger']);
      const [ok, warn, bad] = status.map((s) => rgbToOklch(s.color).h);
      expect(ok).toBeGreaterThan(125);
      expect(ok).toBeLessThan(175);
      expect(warn).toBeGreaterThan(50);
      expect(warn).toBeLessThan(96);
      expect(hueGap(bad, 22)).toBeLessThan(20);
    }
    const red = c('#D92D20');
    expect(hueGap(rgbToOklch(statusColors(red)[2].color).h, rgbToOklch(red).h)).toBeGreaterThan(12);
    expect(closeToBrand(c('#3B82F6'), statusColors(c('#3B82F6'))[0].color)).toBe(false);
  });
  it('numbers names that come up twice', () => {
    expect(uniqueNames([{ name: 'blue', color: c('#00f') }, { name: 'blue', color: c('#00e') }]).map((x) => x.name)).toEqual(['blue', 'blue-2']);
  });
});

describe('elevation', () => {
  it('grows level by level in every look, and no two looks are the same', () => {
    const seen = new Set<string>();
    for (const { id } of SHADOW_LOOKS) {
      const levels = elevationScale({ look: id, levels: 6, strength: 12, color: c('#000000') });
      expect(levels.map((l) => l.name)).toEqual(['xs', 'sm', 'md', 'lg', 'xl', '2xl']);
      const reach = levels.map((l) => Math.max(...l.shadows.map((s) => s.y + s.blur)));
      for (let i = 1; i < reach.length; i++) expect(reach[i]).toBeGreaterThan(reach[i - 1]);
      seen.add(shadowCss(levels[3].shadows));
    }
    expect(seen.size).toBe(SHADOW_LOOKS.length);
  });
});

import { hexToRgb, luminance, rgbToHsl } from '@ofp/shared';
import { describe, expect, it } from 'vitest';
import { backdropColors, mainHue } from './backdrops';

const picture = (...parts: Array<[count: number, r: number, g: number, b: number]>): Uint8ClampedArray =>
  new Uint8ClampedArray(parts.flatMap(([count, r, g, b]) => Array.from({ length: count }, () => [r, g, b, 255]).flat()));
const hueOf = (hex: string) => rgbToHsl(hexToRgb(hex)!).h;

describe('colours from the screens', () => {
  it('finds the colour of a few buttons on a white screen', () => {
    const main = mainHue([picture([950, 255, 255, 255], [50, 11, 79, 74])]);
    expect(main!.hue).toBeGreaterThan(165);
    expect(main!.hue).toBeLessThan(185);
  });

  it('is not fooled by the faint tint of a near white', () => {
    const main = mainHue([picture([900, 254, 250, 250], [60, 30, 90, 240])]);
    expect(main!.hue).toBeGreaterThan(215);
    expect(main!.hue).toBeLessThan(235);
  });

  it('joins reds on both sides of zero degrees', () => {
    const { hue } = mainHue([picture([50, 230, 40, 60], [50, 230, 60, 40])])!;
    expect(Math.min(hue, 360 - hue)).toBeLessThan(12);
  });

  it('gives neutral colours for black and white screens', () => {
    expect(mainHue([picture([100, 255, 255, 255], [100, 20, 20, 20])])).toBeNull();
    expect(mainHue([])).toBeNull();
    for (const hex of backdropColors([])) {
      const { r, g, b } = hexToRgb(hex)!;
      expect(Math.max(r, g, b) - Math.min(r, g, b)).toBeLessThan(0.02);
    }
  });

  it('runs from light to dark in the hue of the screens', () => {
    const colors = backdropColors([picture([900, 255, 255, 255], [100, 11, 79, 74])]);
    expect(colors).toHaveLength(7);
    const light = colors.map((hex) => luminance(hexToRgb(hex)!));
    expect([...light].sort((a, b) => b - a)).toEqual(light);
    for (const hex of colors.slice(1, 6)) expect(Math.abs(hueOf(hex) - 175)).toBeLessThan(8);
  });
});

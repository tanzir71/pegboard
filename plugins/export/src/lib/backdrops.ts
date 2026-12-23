// Flat colours to put behind screens, taken from the screens themselves so they belong together.
import { hslToRgb, rgbToHex, rgbToHsl } from '@ofp/shared';

const hex = (h: number, s: number, l: number): string => rgbToHex(hslToRgb(h, s, l));

/** Hues are counted in 24 slices of 15 degrees. */
const SLICES = 24;

/**
 * The hue that colours the screens most, and how strong it is. Greys do not count.
 * RGBA pixels in. null when the screens are all black, white and grey.
 */
export function mainHue(pictures: ReadonlyArray<Uint8ClampedArray>): { hue: number; saturation: number } | null {
  const weight = new Array<number>(SLICES).fill(0);
  const sums = Array.from({ length: SLICES }, () => ({ x: 0, y: 0, s: 0 }));
  let pixels = 0;
  for (const data of pictures) {
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 128) continue;
      pixels++;
      const { h, s, l } = rgbToHsl({ r: data[i] / 255, g: data[i + 1] / 255, b: data[i + 2] / 255 });
      // Near black and near white any tint has a high saturation without being seen as a colour.
      const seen = s * (1 - Math.abs(2 * l - 1));
      if (seen < 0.12) continue;
      const slice = Math.floor((((h % 360) + 360) % 360) / (360 / SLICES)) % SLICES;
      weight[slice] += seen;
      sums[slice].x += Math.cos((h * Math.PI) / 180) * seen;
      sums[slice].y += Math.sin((h * Math.PI) / 180) * seen;
      sums[slice].s += s * seen;
    }
  }
  // Neighbours share a colour that falls on the line between two slices.
  const near = weight.map((w, i) => w + (weight[(i + 1) % SLICES] + weight[(i + SLICES - 1) % SLICES]) / 2);
  const best = near.indexOf(Math.max(...near));
  if (pixels === 0 || near[best] / pixels < 0.004 || weight[best] === 0) return null;
  const { x, y, s } = sums[best];
  return { hue: ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360, saturation: Math.min(1, s / weight[best]) };
}

/** Seven colours from light to dark. The second is a quiet tint that suits most screens. */
export function backdropColors(pictures: ReadonlyArray<Uint8ClampedArray>): string[] {
  const main = mainHue(pictures);
  if (!main) return ['#F6F6F4', '#E9E9E6', '#D5D5D1', '#A9A9A6', '#6B6B6B', '#333436', '#17181A'];
  const { hue } = main;
  const s = Math.max(0.25, main.saturation);
  return [hex(hue, s * 0.3, 0.965), hex(hue, s * 0.45, 0.89), hex(hue, s * 0.5, 0.79), hex(hue, s * 0.6, 0.6), hex(hue, s * 0.75, 0.38), hex(hue, s * 0.65, 0.2), hex(hue, s * 0.25, 0.09)];
}

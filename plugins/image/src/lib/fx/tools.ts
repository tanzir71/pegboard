// Small pieces the effects share.
import { oncePass, rowsPass, type Pass } from '../pass';
import { hexToBytes } from '../raster';
import type { Settings } from './spec';

export const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
export const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
export const TAU = Math.PI * 2;
export const radians = (degrees: number): number => (degrees * Math.PI) / 180;

/** 0 below `from`, 1 above `to`, an even S-curve in between. Works the other way round as well. */
export function ease(from: number, to: number, v: number): number {
  const t = clamp01((v - from) / (to - from));
  return t * t * (3 - 2 * t);
}

/** Perceived brightness of the pixel at byte `i`, 0 to 255. */
export const lumaAt = (data: Uint8ClampedArray, i: number): number => 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];

/** Do something to every pixel: `fn` gets its first byte and its place. */
export function eachPixel(width: number, height: number, fn: (i: number, x: number, y: number) => void): Pass {
  return rowsPass(height, (y) => {
    for (let x = 0, i = y * width * 4; x < width; x++, i += 4) fn(i, x, y);
  });
}

/** Swap every value of each channel through a table. */
export function tablePass(data: Uint8ClampedArray, width: number, height: number, tables: () => [ArrayLike<number>, ArrayLike<number>, ArrayLike<number>]): Pass {
  let t: [ArrayLike<number>, ArrayLike<number>, ArrayLike<number>] | null = null;
  return rowsPass(height, (y) => {
    const [r, g, b] = t || (t = tables());
    const end = (y + 1) * width * 4;
    for (let i = y * width * 4; i < end; i += 4) {
      data[i] = r[data[i]];
      data[i + 1] = g[data[i + 1]];
      data[i + 2] = b[data[i + 2]];
    }
  });
}

export function table(fn: (value: number) => number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(256);
  for (let i = 0; i < 256; i++) out[i] = fn(i);
  return out;
}

/** A setting from 0 to 100, as 0 to 1. */
export const share = (s: Settings, key: string): number => s.n(key) / 100;
export const rgb = (s: Settings, key: string): [number, number, number] => hexToBytes(s.t(key));

/** The colours of a list setting. */
export const rgbList = (text: string): Array<[number, number, number]> => text.split(',').map(hexToBytes);

/** 256 steps through a row of evenly spaced colours: three bytes each. */
export function ramp(stops: ReadonlyArray<ReadonlyArray<number>>): Uint8ClampedArray {
  const out = new Uint8ClampedArray(256 * 3);
  const last = stops.length - 1;
  for (let l = 0; l < 256; l++) {
    const at = (l / 255) * last;
    const k = Math.min(last - 1, Math.floor(at));
    for (let c = 0; c < 3; c++) out[l * 3 + c] = mix(stops[k][c], stops[k + 1][c], at - k);
  }
  return out;
}

/** The picture as it was before the effect, copied when the work begins. */
export function original(data: Uint8ClampedArray): { pass: Pass; get(): Uint8ClampedArray } {
  let kept = data;
  return { pass: oncePass(() => (kept = data.slice())), get: () => kept };
}

/** Hue from 0 to 6, saturation and lightness from 0 to 1, written to `out`. */
export function toHsl(r: number, g: number, b: number, out: Float64Array): void {
  const high = Math.max(r, g, b);
  const low = Math.min(r, g, b);
  const d = high - low;
  const l = (high + low) / 510;
  out[2] = l;
  if (d === 0) {
    out[0] = out[1] = 0;
    return;
  }
  out[1] = d / 255 / (1 - Math.abs(2 * l - 1));
  out[0] = high === r ? ((g - b) / d + 6) % 6 : high === g ? (b - r) / d + 2 : (r - g) / d + 4;
}

const channel = (h: number, chroma: number, base: number): number => {
  const k = ((h % 6) + 6) % 6;
  return (base + chroma * clamp01(Math.abs(k - 3) - 1)) * 255;
};

/** The way back from `toHsl`, into the pixel at byte `i`. */
export function putHsl(data: Uint8ClampedArray, i: number, h: number, s: number, l: number): void {
  const chroma = (1 - Math.abs(2 * l - 1)) * s;
  const base = l - chroma / 2;
  data[i] = channel(h, chroma, base);
  data[i + 1] = channel(h - 2, chroma, base);
  data[i + 2] = channel(h - 4, chroma, base);
}

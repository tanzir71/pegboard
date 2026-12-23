// Dithering: fewer colours, with the missing tones suggested by patterns of dots.
// Error diffusion pushes each pixel's rounding error onto its neighbours, each method with its own shares. Atkinson passes on
// only three quarters, which keeps blacks and whites clean. The others compare against a fixed map: Bayer's grid, blue noise,
// or dots that grow from the middle of each cell as on a printing press.
import { blueNoise, BLUE_SIDE } from './blue-noise';
import type { Pass } from './pass';
import { luma } from './raster';

/** Shares of the error: columns to the side, rows down, weight. The first number is what the weights are divided by. */
const DIFFUSION = {
  floyd: [16, [1, 0, 7], [-1, 1, 3], [0, 1, 5], [1, 1, 1]],
  atkinson: [8, [1, 0, 1], [2, 0, 1], [-1, 1, 1], [0, 1, 1], [1, 1, 1], [0, 2, 1]],
  burkes: [32, [1, 0, 8], [2, 0, 4], [-2, 1, 2], [-1, 1, 4], [0, 1, 8], [1, 1, 4], [2, 1, 2]],
  stucki: [42, [1, 0, 8], [2, 0, 4], [-2, 1, 2], [-1, 1, 4], [0, 1, 8], [1, 1, 4], [2, 1, 2], [-2, 2, 1], [-1, 2, 2], [0, 2, 4], [1, 2, 2], [2, 2, 1]],
  jarvis: [48, [1, 0, 7], [2, 0, 5], [-2, 1, 3], [-1, 1, 5], [0, 1, 7], [1, 1, 5], [2, 1, 3], [-2, 2, 1], [-1, 2, 3], [0, 2, 5], [1, 2, 3], [2, 2, 1]],
  sierra: [32, [1, 0, 5], [2, 0, 3], [-2, 1, 2], [-1, 1, 4], [0, 1, 5], [1, 1, 4], [2, 1, 2], [-1, 2, 2], [0, 2, 3], [1, 2, 2]],
} as const;

type Diffusion = keyof typeof DIFFUSION;
export type DitherMethod = Diffusion | 'bayer4' | 'bayer8' | 'blue' | 'cluster';

/** Dots at 45 degrees that grow from two middles per 8 by 8 cell, the way a press screen does. */
const CLUSTER = [24, 10, 12, 26, 35, 47, 49, 37, 8, 0, 2, 14, 45, 59, 61, 51, 22, 6, 4, 16, 43, 57, 63, 53, 30, 20, 18, 28, 33, 41, 55, 39, 34, 46, 48, 36, 25, 11, 13, 27, 44, 58, 60, 50, 9, 1, 3, 15, 42, 56, 62, 52, 23, 7, 5, 17, 32, 40, 54, 38, 31, 21, 19, 29];

/** The thresholds of a method that compares against a map, 0 to 1. */
function thresholds(method: DitherMethod): { size: number; map: ArrayLike<number> } | null {
  if (method === 'blue') return { size: BLUE_SIDE, map: blueNoise() };
  if (method === 'cluster') return { size: 8, map: CLUSTER.map((v) => (v + 0.5) / 64) };
  if (method === 'bayer4' || method === 'bayer8') {
    const size = method === 'bayer8' ? 8 : 4;
    return { size, map: bayerMatrix(size).map((v) => (v + 0.5) / (size * size)) };
  }
  return null;
}

export interface DitherOptions {
  method: DitherMethod;
  /** Greys only. Otherwise each of red, green and blue is reduced on its own. */
  mono: boolean;
  /** Steps per channel, 2 to 8. Two steps in colour gives 8 colours; in greys, black and white. */
  levels: number;
  /** Side of one dither dot in pixels. */
  cell: number;
  /** Use only these colours. Takes the place of `mono` and `levels`. */
  palette?: ReadonlyArray<ReadonlyArray<number>>;
}

/** The n by n Bayer threshold map (n a power of two): the numbers 0 to n*n-1, row by row. */
export function bayerMatrix(n: number): number[] {
  if (n <= 1) return [0];
  const h = n / 2;
  const quarter = bayerMatrix(h);
  const out: number[] = new Array(n * n);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < h; x++) {
      const v = quarter[y * h + x] * 4;
      out[y * n + x] = v;
      out[y * n + x + h] = v + 2;
      out[(y + h) * n + x] = v + 3;
      out[(y + h) * n + x + h] = v + 1;
    }
  }
  return out;
}

/** The closest of `levels` evenly spaced values between 0 and 255. */
export function nearestLevel(value: number, levels: number): number {
  const steps = levels - 1;
  const v = value <= 0 ? 0 : value >= 255 ? 255 : value;
  return Math.round(Math.round((v / 255) * steps) * (255 / steps));
}

/** How many different colours a dither with these options can produce. */
export function ditherColours(mono: boolean, levels: number): number {
  return mono ? levels : levels * levels * levels;
}

/** The palette colour that looks nearest: differences count more in green, and more in red the redder it gets. */
function closest(palette: ReadonlyArray<ReadonlyArray<number>>, [r, g, b]: number[]): ReadonlyArray<number> {
  let best = palette[0];
  let least = Infinity;
  for (const c of palette) {
    const red = (c[0] + Math.min(255, Math.max(0, r))) / 512;
    const d = (2 + red) * (c[0] - r) * (c[0] - r) + 4 * (c[1] - g) * (c[1] - g) + (3 - red) * (c[2] - b) * (c[2] - b);
    if (d < least) {
      least = d;
      best = c;
    }
  }
  return best;
}

/** How bright a colour is, and how far it is from grey. */
const toneOf = ([r, g, b]: ReadonlyArray<number>) => ({ light: luma(r, g, b), rich: Math.max(r, g, b) - Math.min(r, g, b) });

/**
 * Whether a palette is one colour from dark to light, such as four greens. It has nothing for the hues of a picture, and
 * often nothing for its whites, so it is used for tone alone: darkest colour for black, lightest for white.
 */
export function isRamp(palette: ReadonlyArray<ReadonlyArray<number>>): boolean {
  if (palette.length <= 2) return true;
  if (palette.some((c) => toneOf(c).light > 190 && toneOf(c).rich < 60)) return false;
  // Directions on the colour wheel, of the colours that have one.
  const turns = palette
    .filter((c) => toneOf(c).rich > 30)
    .map(([r, g, b]) => (Math.atan2(Math.sqrt(3) * (g - b), 2 * r - g - b) * 180) / Math.PI);
  return turns.every((a) => turns.every((b) => 180 - Math.abs(180 - Math.abs(a - b)) <= 60));
}

export function createDitherPass(data: Uint8ClampedArray, width: number, height: number, options: DitherOptions): Pass {
  const cell = Math.max(1, Math.round(options.cell));
  const cols = Math.ceil(width / cell);
  const rows = Math.ceil(height / cell);
  // A ramp is a dither in greys with one step per colour, painted in those colours at the end.
  const ramp = options.palette && options.palette.length > 1 && isRamp(options.palette) ? options.palette.slice().sort((a, b) => toneOf(a).light - toneOf(b).light) : null;
  const palette = ramp ? undefined : options.palette;
  const mono = ramp !== null || (options.mono && !palette);
  const levels = ramp ? ramp.length : Math.min(16, Math.max(2, Math.round(options.levels)));
  const channels = mono ? 1 : 3;
  const ordered = thresholds(options.method);
  const shares = ordered ? null : DIFFUSION[options.method as Diffusion];
  // How far a map may push a value: the gap between two steps, or for a palette the typical gap between its colours.
  const spread = palette ? 255 / Math.max(1.6, Math.cbrt(palette.length) + 0.4) : 255 / (levels - 1);
  // Rounding error waiting for the current row of cells and the two after it, with two spare slots at each end.
  let errorNow = new Float32Array((cols + 4) * channels);
  let errorNext = new Float32Array((cols + 4) * channels);
  let errorAfter = new Float32Array((cols + 4) * channels);
  const colour = [0, 0, 0];
  const wanted = [0, 0, 0];

  return {
    units: rows,
    step(from, to) {
      for (let gy = from; gy < to; gy++) {
        const y0 = gy * cell;
        const y1 = Math.min(height, y0 + cell);
        for (let gx = 0; gx < cols; gx++) {
          const x0 = gx * cell;
          const x1 = Math.min(width, x0 + cell);
          let r = 0;
          let g = 0;
          let b = 0;
          for (let y = y0; y < y1; y++) {
            for (let x = x0, i = (y * width + x0) * 4; x < x1; x++, i += 4) {
              r += data[i];
              g += data[i + 1];
              b += data[i + 2];
            }
          }
          const count = (y1 - y0) * (x1 - x0);
          if (mono) {
            colour[0] = luma(r, g, b) / count;
          } else {
            colour[0] = r / count;
            colour[1] = g / count;
            colour[2] = b / count;
          }
          const slot = (gx + 2) * channels;
          for (let c = 0; c < channels; c++) {
            if (ordered) colour[c] += (ordered.map[(gy % ordered.size) * ordered.size + (gx % ordered.size)] - 0.5) * spread;
            else colour[c] += errorNow[slot + c];
            wanted[c] = colour[c];
          }
          if (palette) {
            const nearest = closest(palette, colour);
            for (let c = 0; c < 3; c++) colour[c] = nearest[c];
          } else for (let c = 0; c < channels; c++) colour[c] = nearestLevel(colour[c], levels);
          if (shares) {
            for (let c = 0; c < channels; c++) {
              const error = palette ? Math.max(-160, Math.min(160, wanted[c] - colour[c])) : wanted[c] - colour[c];
              for (let k = 1; k < shares.length; k++) {
                const [dx, dy, weight] = shares[k] as readonly [number, number, number];
                (dy === 0 ? errorNow : dy === 1 ? errorNext : errorAfter)[slot + dx * channels + c] += (error * weight) / shares[0];
              }
            }
          }
          const ink = ramp ? ramp[Math.round((colour[0] / 255) * (levels - 1))] : null;
          const outR = ink ? ink[0] : colour[0];
          const outG = ink ? ink[1] : mono ? colour[0] : colour[1];
          const outB = ink ? ink[2] : mono ? colour[0] : colour[2];
          for (let y = y0; y < y1; y++) {
            for (let x = x0, i = (y * width + x0) * 4; x < x1; x++, i += 4) {
              data[i] = outR;
              data[i + 1] = outG;
              data[i + 2] = outB;
            }
          }
        }
        if (shares) {
          const spent = errorNow;
          errorNow = errorNext;
          errorNext = errorAfter;
          errorAfter = spent;
          errorAfter.fill(0);
        }
      }
    },
  };
}

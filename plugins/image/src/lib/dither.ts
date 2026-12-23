// Dithering: fewer colours, with the missing tones suggested by patterns of dots.
// Floyd–Steinberg and Atkinson push each pixel's rounding error onto its neighbours, Atkinson only three quarters of it,
// which keeps blacks and whites clean; ordered dithering compares against a fixed Bayer map.
import type { Pass } from './pass';
import { luma } from './raster';

export type DitherMethod = 'floyd' | 'atkinson' | 'bayer4' | 'bayer8';

export interface DitherOptions {
  method: DitherMethod;
  /** Greys only. Otherwise each of red, green and blue is reduced on its own. */
  mono: boolean;
  /** Steps per channel, 2 to 8. Two steps in colour gives 8 colours; in greys, black and white. */
  levels: number;
  /** Side of one dither dot in pixels. */
  cell: number;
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

export function createDitherPass(data: Uint8ClampedArray, width: number, height: number, options: DitherOptions): Pass {
  const cell = Math.max(1, Math.round(options.cell));
  const levels = Math.min(16, Math.max(2, Math.round(options.levels)));
  const cols = Math.ceil(width / cell);
  const rows = Math.ceil(height / cell);
  const channels = options.mono ? 1 : 3;
  const size = options.method === 'bayer8' ? 8 : 4;
  const map = options.method === 'floyd' || options.method === 'atkinson' ? null : bayerMatrix(size);
  const spread = 255 / (levels - 1);
  // Rounding error waiting for the current row of cells and the two after it, with two spare slots at each end.
  let errorNow = new Float32Array((cols + 4) * channels);
  let errorNext = new Float32Array((cols + 4) * channels);
  let errorAfter = new Float32Array((cols + 4) * channels);
  const colour = [0, 0, 0];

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
          if (options.mono) {
            colour[0] = luma(r, g, b) / count;
          } else {
            colour[0] = r / count;
            colour[1] = g / count;
            colour[2] = b / count;
          }
          for (let c = 0; c < channels; c++) {
            if (map) {
              const threshold = (map[(gy % size) * size + (gx % size)] + 0.5) / (size * size);
              colour[c] = nearestLevel(colour[c] + (threshold - 0.5) * spread, levels);
            } else {
              const slot = (gx + 2) * channels + c;
              const wanted = colour[c] + errorNow[slot];
              const chosen = nearestLevel(wanted, levels);
              const error = wanted - chosen;
              if (options.method === 'atkinson') {
                const part = error / 8;
                errorNow[slot + channels] += part;
                errorNow[slot + 2 * channels] += part;
                errorNext[slot - channels] += part;
                errorNext[slot] += part;
                errorNext[slot + channels] += part;
                errorAfter[slot] += part;
              } else {
                errorNow[slot + channels] += (error * 7) / 16;
                errorNext[slot - channels] += (error * 3) / 16;
                errorNext[slot] += (error * 5) / 16;
                errorNext[slot + channels] += error / 16;
              }
              colour[c] = chosen;
            }
          }
          const outR = colour[0];
          const outG = options.mono ? colour[0] : colour[1];
          const outB = options.mono ? colour[0] : colour[2];
          for (let y = y0; y < y1; y++) {
            for (let x = x0, i = (y * width + x0) * 4; x < x1; x++, i += 4) {
              data[i] = outR;
              data[i + 1] = outG;
              data[i + 2] = outB;
            }
          }
        }
        if (!map) {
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

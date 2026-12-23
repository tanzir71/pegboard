// Soft copies of a picture: averages over a wide area, which most effects need for one thing or another
// (local contrast, glows, variable blur, edges). A wide blur holds no fine detail, so it is worked out on a
// shrunken copy and read back in between, which makes it as quick at 100 px as at 5.
import { rowsPass, stages, type Pass } from '../pass';

/** Reads one full-size row at a time: `channels` numbers per pixel, in the units they were loaded in. */
export interface Soft {
  channels: number;
  row(y: number, out: Float32Array): void;
}

/** Box widths that, run three times over, come to a bell curve of this width. */
const boxRadius = (sigma: number) => (Math.sqrt(4 * sigma * sigma + 1) - 1) / 2;

/** One box blur along a line of `count` steps. The radius may be a fraction; the ends repeat. */
function boxLine(src: Float32Array, dst: Float32Array, count: number, channels: number, radius: number): void {
  const whole = Math.floor(radius);
  const part = radius - whole;
  const norm = 1 / (2 * radius + 1);
  const last = count - 1;
  for (let c = 0; c < channels; c++) {
    let sum = src[c] * (whole + 1);
    for (let k = 1; k <= whole; k++) sum += src[(k > last ? last : k) * channels + c];
    for (let i = 0, o = c; i < count; i++, o += channels) {
      const ahead = src[(i + whole + 1 > last ? last : i + whole + 1) * channels + c];
      const behind = src[(i - whole - 1 < 0 ? 0 : i - whole - 1) * channels + c];
      dst[o] = (sum + part * (ahead + behind)) * norm;
      sum += ahead - src[(i - whole < 0 ? 0 : i - whole) * channels + c];
    }
  }
}

/** How many columns are lifted out of the picture together. One by one they would miss the processor's cache on every step. */
const BUNCH = 16;

/** A bell-curve blur of a grid of numbers, in place: rows first, then bunches of columns. */
export function blurGrid(grid: () => Float32Array, cols: number, rows: number, channels: number, sigma: number): Pass {
  if (sigma < 0.2) return { units: 0, step: () => undefined };
  const radius = boxRadius(sigma);
  const size = Math.max(cols, rows) * channels;
  let a = new Float32Array(size);
  let b = new Float32Array(size);
  const thrice = (count: number) => {
    boxLine(a, b, count, channels, radius);
    boxLine(b, a, count, channels, radius);
    boxLine(a, b, count, channels, radius);
  };
  const held = new Float32Array(BUNCH * rows * channels);
  return stages(
    rowsPass(rows, (y) => {
      const line = grid().subarray(y * cols * channels, (y + 1) * cols * channels);
      a.set(line);
      thrice(cols);
      line.set(b.subarray(0, line.length));
    }),
    rowsPass(Math.ceil(cols / BUNCH), (k) => {
      const g = grid();
      const x0 = k * BUNCH;
      const n = Math.min(BUNCH, cols - x0);
      for (let y = 0; y < rows; y++) {
        const from = (y * cols + x0) * channels;
        for (let i = 0; i < n * channels; i++) held[i * rows + y] = g[from + i];
      }
      for (let x = 0; x < n; x++) {
        for (let c = 0; c < channels; c++) for (let y = 0, at = (x * channels + c) * rows; y < rows; y++) a[y * channels + c] = held[at + y];
        thrice(rows);
        for (let c = 0; c < channels; c++) for (let y = 0, at = (x * channels + c) * rows; y < rows; y++) held[at + y] = b[y * channels + c];
      }
      for (let y = 0; y < rows; y++) {
        const to = (y * cols + x0) * channels;
        for (let i = 0; i < n * channels; i++) g[to + i] = held[i * rows + y];
      }
    }),
  );
}

/** Reads a grid whose cells are `step` px wide as if it were full size, easing from cell to cell. */
export function gridReader(grid: () => Float32Array, cols: number, rows: number, channels: number, step: number, width: number): Soft {
  if (step === 1) return { channels, row: (y, out) => out.set(grid().subarray(y * width * channels, (y + 1) * width * channels)) };
  const left = new Int32Array(width);
  const share = new Float32Array(width);
  for (let x = 0; x < width; x++) {
    const at = Math.min(cols - 1, Math.max(0, (x + 0.5) / step - 0.5));
    left[x] = Math.min(Math.max(0, cols - 2), Math.floor(at));
    share[x] = at - left[x];
  }
  const line = new Float32Array((cols + 1) * channels);
  const wide = cols > 1 ? channels : 0;
  return {
    channels,
    row(y, out) {
      const g = grid();
      const at = Math.min(rows - 1, Math.max(0, (y + 0.5) / step - 0.5));
      const top = Math.min(Math.max(0, rows - 2), Math.floor(at));
      const ty = at - top;
      const a = top * cols * channels;
      const b = Math.min(rows - 1, top + 1) * cols * channels;
      for (let i = 0; i < cols * channels; i++) line[i] = g[a + i] + (g[b + i] - g[a + i]) * ty;
      if (channels === 1) {
        for (let x = 0; x < width; x++) {
          const l = left[x];
          out[x] = line[l] + (line[l + wide] - line[l]) * share[x];
        }
        return;
      }
      for (let x = 0, o = 0; x < width; x++) {
        const l = left[x] * channels;
        const t = share[x];
        for (let c = 0; c < channels; c++, o++) out[o] = line[l + c] + (line[l + c + wide] - line[l + c]) * t;
      }
    },
  };
}

/** Adds the pixel at byte `at` to `sum`, starting at slot `to`. */
export type Load = (at: number, sum: Float32Array, to: number) => void;

export interface SoftCopy {
  /** Makes the copy. Has to run before the first row is read. */
  pass: Pass;
  soft: Soft;
  /** The copy itself, for the few effects that read it out of order. */
  grid(): Float32Array;
  cols: number;
  rows: number;
  /** Side of one cell in px. */
  step: number;
}

/**
 * A blurred copy of whatever `load` takes from each pixel. `sigma` is the width of the bell curve in px.
 * `step` can be set to shrink by a given amount; otherwise it follows from the blur.
 */
export function softCopy(width: number, height: number, sigma: number, channels: number, load: Load, step = sigma < 2 ? 1 : Math.min(64, Math.max(2, Math.floor(sigma / 2)))): SoftCopy {
  const cols = Math.ceil(width / step);
  const rows = Math.ceil(height / step);
  let held: Float32Array | null = null;
  const grid = () => held || (held = new Float32Array(cols * rows * channels));
  // Shrinking and reading back both blur a little themselves.
  const rest = step === 1 ? sigma : Math.sqrt(Math.max(0, (sigma * sigma) / (step * step) - 0.25));
  const pass = stages(
    rowsPass(rows, (gy) => {
      const g = grid();
      const row = gy * cols * channels;
      const y1 = Math.min(height, (gy + 1) * step);
      for (let y = gy * step; y < y1; y++) {
        for (let gx = 0, i = y * width * 4; gx < cols; gx++) {
          const end = Math.min(width, (gx + 1) * step);
          for (let x = gx * step; x < end; x++, i += 4) load(i, g, row + gx * channels);
        }
      }
      if (step === 1) return;
      for (let gx = 0; gx < cols; gx++) {
        const n = (y1 - gy * step) * (Math.min(width, (gx + 1) * step) - gx * step);
        for (let c = 0; c < channels; c++) g[row + gx * channels + c] /= n;
      }
    }),
    blurGrid(grid, cols, rows, channels, rest),
  );
  return { pass, soft: gridReader(grid, cols, rows, channels, step, width), grid, cols, rows, step };
}

/** Colour times alpha, and alpha: what has to be averaged so see-through pixels do not leak their colour. */
export const loadColour =
  (data: Uint8ClampedArray): Load =>
  (at, sum, to) => {
    const a = data[at + 3] / 255;
    sum[to] += data[at] * a;
    sum[to + 1] += data[at + 1] * a;
    sum[to + 2] += data[at + 2] * a;
    sum[to + 3] += data[at + 3];
  };

/** Brightness from 0 to 255. See-through pixels count as white paper. */
export const loadLuma =
  (data: Uint8ClampedArray): Load =>
  (at, sum, to) => {
    const l = 0.2126 * data[at] + 0.7152 * data[at + 1] + 0.0722 * data[at + 2];
    sum[to] += data[at + 3] === 255 ? l : 255 + ((l - 255) * data[at + 3]) / 255;
  };

/** Write a row of averaged colour back as pixels. */
export function putRow(data: Uint8ClampedArray, width: number, y: number, line: Float32Array): void {
  for (let x = 0, i = y * width * 4; x < width; x++, i += 4) {
    const a = line[x * 4 + 3];
    if (a > 0) {
      const k = 255 / a;
      data[i] = line[x * 4] * k;
      data[i + 1] = line[x * 4 + 1] * k;
      data[i + 2] = line[x * 4 + 2] * k;
    }
    data[i + 3] = a;
  }
}

/** A bell-curve blur of the whole picture, alpha included. */
export function gaussPass(data: Uint8ClampedArray, width: number, height: number, sigma: number): Pass {
  if (sigma >= 3) {
    const copy = softCopy(width, height, sigma, 4, loadColour(data));
    const line = new Float32Array(width * 4);
    return stages(
      copy.pass,
      rowsPass(height, (y) => {
        copy.soft.row(y, line);
        putRow(data, width, y, line);
      }),
    );
  }
  // A narrow blur needs every pixel. Working on the bytes, a line at a time, saves holding a second picture four times the size.
  const radius = boxRadius(sigma);
  const longest = Math.max(width, height) * 4;
  const a = new Float32Array(longest);
  const b = new Float32Array(longest);
  const along = (at: number, stride: number, count: number) => {
    for (let i = 0, p = at; i < count; i++, p += stride) {
      const alpha = data[p + 3];
      const k = alpha === 255 ? 1 : alpha / 255;
      a[i * 4] = data[p] * k;
      a[i * 4 + 1] = data[p + 1] * k;
      a[i * 4 + 2] = data[p + 2] * k;
      a[i * 4 + 3] = alpha;
    }
    boxLine(a, b, count, 4, radius);
    boxLine(b, a, count, 4, radius);
    boxLine(a, b, count, 4, radius);
    for (let i = 0, p = at; i < count; i++, p += stride) {
      const alpha = b[i * 4 + 3];
      if (alpha > 0) {
        const k = 255 / alpha;
        data[p] = b[i * 4] * k;
        data[p + 1] = b[i * 4 + 1] * k;
        data[p + 2] = b[i * 4 + 2] * k;
      }
      data[p + 3] = alpha;
    }
  };
  return stages(
    rowsPass(height, (y) => along(y * width * 4, 4, width)),
    rowsPass(width, (x) => along(x * 4, width * 4, height)),
  );
}

/**
 * Blurs each pixel by its own amount: `amount(x, y)` is 0 (sharp) to 1 (the full `sigma`). Several blurs are made
 * and each pixel is mixed from the two nearest, so the change from sharp to soft has no double image.
 */
export function varyBlur(data: Uint8ClampedArray, width: number, height: number, sigma: number, amount: (x: number, y: number) => number): Pass {
  const widths: number[] = [];
  for (let s = sigma; s >= 2 && widths.length < 5; s /= 2.2) widths.unshift(s);
  if (widths.length === 0) widths.push(sigma);
  const copies = widths.map((s) => softCopy(width, height, s, 4, loadColour(data)));
  const lines = widths.map(() => new Float32Array(width * 4));
  return stages(
    ...copies.map((c) => c.pass),
    rowsPass(height, (y) => {
      const read = widths.map(() => false);
      for (let x = 0, i = y * width * 4; x < width; x++, i += 4) {
        const wanted = Math.min(1, Math.max(0, amount(x + 0.5, y + 0.5))) * sigma;
        if (wanted < 0.05) continue;
        let k = 0;
        while (k < widths.length - 1 && widths[k] < wanted) k++;
        const below = k > 0 ? widths[k - 1] : 0;
        const t = Math.min(1, (wanted - below) / (widths[k] - below));
        if (!read[k]) {
          copies[k].soft.row(y, lines[k]);
          read[k] = true;
        }
        if (k > 0 && !read[k - 1]) {
          copies[k - 1].soft.row(y, lines[k - 1]);
          read[k - 1] = true;
        }
        const hi = lines[k];
        const p = x * 4;
        const lo = k > 0 ? lines[k - 1] : null;
        const alpha = data[i + 3];
        const f = alpha / 255;
        const outA = (lo ? lo[p + 3] : alpha) * (1 - t) + hi[p + 3] * t;
        for (let c = 0; c < 3; c++) {
          const v = (lo ? lo[p + c] : data[i + c] * f) * (1 - t) + hi[p + c] * t;
          if (outA > 0) data[i + c] = (v * 255) / outA;
        }
        data[i + 3] = outA;
      }
    }),
  );
}

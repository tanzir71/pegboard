// Reading a picture at places between its pixels, and effects that only move pixels about.
import { oncePass, rowsPass, stages, type Pass } from '../pass';

/** What lies outside the picture: its last pixels again, its mirror image, or nothing. */
export type Edge = 'clamp' | 'mirror' | 'clear';

const fold = (v: number, size: number): number => {
  const span = size * 2;
  const m = v % span;
  const p = m < 0 ? m + span : m;
  return p < size ? p : span - 1 - p;
};

/** Write to `out[o]` the colour of `src` at (x, y), in px from the top left corner. The middle of the first pixel is (0.5, 0.5). */
export function sampleTo(src: Uint8ClampedArray, width: number, height: number, x: number, y: number, edge: Edge, out: Uint8ClampedArray | Float32Array, o: number): void {
  const u = x - 0.5;
  const v = y - 0.5;
  let x0 = Math.floor(u);
  let y0 = Math.floor(v);
  const fx = u - x0;
  const fy = v - y0;
  let x1 = x0 + 1;
  let y1 = y0 + 1;
  if (x0 < 0 || y0 < 0 || x1 >= width || y1 >= height) {
    if (edge === 'clear' && (x < 0 || y < 0 || x > width || y > height)) {
      out[o] = out[o + 1] = out[o + 2] = out[o + 3] = 0;
      return;
    }
    if (edge === 'mirror') {
      x0 = fold(x0, width);
      x1 = fold(x1, width);
      y0 = fold(y0, height);
      y1 = fold(y1, height);
    } else {
      x0 = x0 < 0 ? 0 : x0 >= width ? width - 1 : x0;
      x1 = x1 < 0 ? 0 : x1 >= width ? width - 1 : x1;
      y0 = y0 < 0 ? 0 : y0 >= height ? height - 1 : y0;
      y1 = y1 < 0 ? 0 : y1 >= height ? height - 1 : y1;
    }
  }
  const a = (y0 * width + x0) * 4;
  const b = (y0 * width + x1) * 4;
  const c = (y1 * width + x0) * 4;
  const d = (y1 * width + x1) * 4;
  let wa = (1 - fx) * (1 - fy);
  let wb = fx * (1 - fy);
  let wc = (1 - fx) * fy;
  let wd = fx * fy;
  if (src[a + 3] + src[b + 3] + src[c + 3] + src[d + 3] === 1020) {
    out[o] = src[a] * wa + src[b] * wb + src[c] * wc + src[d] * wd;
    out[o + 1] = src[a + 1] * wa + src[b + 1] * wb + src[c + 1] * wc + src[d + 1] * wd;
    out[o + 2] = src[a + 2] * wa + src[b + 2] * wb + src[c + 2] * wc + src[d + 2] * wd;
    out[o + 3] = 255;
    return;
  }
  wa *= src[a + 3];
  wb *= src[b + 3];
  wc *= src[c + 3];
  wd *= src[d + 3];
  const alpha = wa + wb + wc + wd;
  if (alpha > 0) {
    out[o] = (src[a] * wa + src[b] * wb + src[c] * wc + src[d] * wd) / alpha;
    out[o + 1] = (src[a + 1] * wa + src[b + 1] * wb + src[c + 1] * wc + src[d + 1] * wd) / alpha;
    out[o + 2] = (src[a + 2] * wa + src[b + 2] * wb + src[c + 2] * wc + src[d + 2] * wd) / alpha;
  } else out[o] = out[o + 1] = out[o + 2] = 0;
  out[o + 3] = alpha;
}

/** The same for one channel, with the last pixels repeated outside the picture. For effects that move red, green and blue apart. */
export function sampleChannel(src: Uint8ClampedArray, width: number, height: number, x: number, y: number, channel: number): number {
  const u = Math.min(width - 1, Math.max(0, x - 0.5));
  const v = Math.min(height - 1, Math.max(0, y - 0.5));
  const x0 = Math.floor(u);
  const y0 = Math.floor(v);
  const fx = u - x0;
  const fy = v - y0;
  const a = (y0 * width + x0) * 4;
  const b = x0 + 1 < width ? a + 4 : a;
  const down = y0 + 1 < height ? width * 4 : 0;
  let wa = (1 - fx) * (1 - fy);
  let wb = fx * (1 - fy);
  let wc = (1 - fx) * fy;
  let wd = fx * fy;
  if (src[a + 3] + src[b + 3] + src[a + down + 3] + src[b + down + 3] !== 1020) {
    wa *= src[a + 3];
    wb *= src[b + 3];
    wc *= src[a + down + 3];
    wd *= src[b + down + 3];
    const alpha = wa + wb + wc + wd;
    if (alpha <= 0) return 0;
    wa /= alpha;
    wb /= alpha;
    wc /= alpha;
    wd /= alpha;
  }
  return src[a + channel] * wa + src[b + channel] * wb + src[a + down + channel] * wc + src[b + down + channel] * wd;
}

/**
 * Where the pixel at (x, y) takes its colour from: write that place to at[0] and at[1].
 * at[2] is added to the colour as light, and starts at 0. A row can be prepared once with `row`.
 */
export type Where = (x: number, y: number, at: Float64Array) => void;

/** Move pixels about. `finer` reads two places per pixel, for effects that shrink parts of the picture. */
export function warpPass(data: Uint8ClampedArray, width: number, height: number, where: Where, edge: Edge = 'mirror', finer = false): Pass {
  let src = data;
  const at = new Float64Array(3);
  const two = new Float32Array(8);
  return stages(
    oncePass(() => (src = data.slice())),
    rowsPass(height, (y) => {
      for (let x = 0, o = y * width * 4; x < width; x++, o += 4) {
        if (finer) {
          let light = 0;
          for (let k = 0; k < 2; k++) {
            at[2] = 0;
            where(x + (k ? 0.75 : 0.25), y + (((x + k) & 1) ? 0.75 : 0.25), at);
            light += at[2] / 2;
            sampleTo(src, width, height, at[0], at[1], edge, two, k * 4);
          }
          const alpha = two[3] + two[7];
          for (let c = 0; c < 3; c++) data[o + c] = alpha > 0 ? (two[c] * two[3] + two[4 + c] * two[7]) / alpha + light : 0;
          data[o + 3] = alpha / 2;
          continue;
        }
        at[2] = 0;
        where(x + 0.5, y + 0.5, at);
        sampleTo(src, width, height, at[0], at[1], edge, data, o);
        if (at[2] !== 0) {
          data[o] += at[2];
          data[o + 1] += at[2];
          data[o + 2] += at[2];
        }
      }
    }),
  );
}

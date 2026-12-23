// Smearing a picture along straight lines, circles or rays, in a time that does not grow with the length.
import { oncePass, rowsPass, stages, type Pass } from '../pass';

/** Reads a grid of numbers between its cells; the edge repeats. */
export function readGrid(grid: Float32Array, cols: number, rows: number, channels: number, x: number, y: number, out: Float32Array): void {
  const u = Math.min(cols - 1, Math.max(0, x - 0.5));
  const v = Math.min(rows - 1, Math.max(0, y - 0.5));
  const x0 = Math.floor(u);
  const y0 = Math.floor(v);
  const fx = u - x0;
  const fy = v - y0;
  const a = (y0 * cols + x0) * channels;
  const right = x0 + 1 < cols ? channels : 0;
  const down = y0 + 1 < rows ? cols * channels : 0;
  for (let c = 0; c < channels; c++) {
    const top = grid[a + c] + (grid[a + right + c] - grid[a + c]) * fx;
    const bottom = grid[a + down + c] + (grid[a + down + right + c] - grid[a + down + c]) * fx;
    out[c] = top + (bottom - top) * fy;
  }
}

/** Where a place on the path lies: x' = m[0]x + m[1]y + m[2], y' = m[3]x + m[4]y + m[5]. */
export type Move = [number, number, number, number, number, number];

/**
 * Averages a grid along a path by laying it over a moved copy of itself, then over a copy moved twice as far, and so on:
 * `rounds` rounds give 2 to the power of `rounds` samples. `move(t)` is the path: how the grid lies `t` samples along.
 * `begin` is where the path starts, so that it can be centred on the pixel.
 */
export function smearGrid(grid: () => Float32Array, cols: number, rows: number, channels: number, rounds: number, begin: number, move: (t: number) => Move): Pass {
  const list: Pass[] = [];
  let from = new Float32Array(0);
  /** One row of `from`, seen through a move, added at half strength. */
  const addRow = (g: Float32Array, y: number, m: Move) => {
    const right = cols - 1;
    const bottom = rows - 1;
    let sx = m[1] * (y + 0.5) + m[2] + m[0] * 0.5 - 0.5;
    let sy = m[4] * (y + 0.5) + m[5] + m[3] * 0.5 - 0.5;
    for (let x = 0, o = y * cols * channels; x < cols; x++, o += channels, sx += m[0], sy += m[3]) {
      const u = sx < 0 ? 0 : sx > right ? right : sx;
      const v = sy < 0 ? 0 : sy > bottom ? bottom : sy;
      const x0 = u | 0;
      const y0 = v | 0;
      const fx = u - x0;
      const fy = v - y0;
      const a = (y0 * cols + x0) * channels;
      const b = x0 < right ? a + channels : a;
      const down = y0 < bottom ? cols * channels : 0;
      const wa = (1 - fx) * (1 - fy) * 0.5;
      const wb = fx * (1 - fy) * 0.5;
      const wc = (1 - fx) * fy * 0.5;
      const wd = fx * fy * 0.5;
      for (let c = 0; c < channels; c++) g[o + c] += from[a + c] * wa + from[b + c] * wb + from[a + down + c] * wc + from[b + down + c] * wd;
    }
  };
  for (let round = 0; round < rounds; round++) {
    const step = Math.pow(2, round);
    const near = round === 0 ? move(begin) : null;
    const far = move(step + (round === 0 ? begin : 0));
    list.push(
      oncePass(() => (from = grid().slice())),
      rowsPass(rows, (y) => {
        const g = grid();
        const start = y * cols * channels;
        const end = start + cols * channels;
        if (near) {
          g.fill(0, start, end);
          addRow(g, y, near);
        } else for (let i = start; i < end; i++) g[i] *= 0.5;
        addRow(g, y, far);
      }),
    );
  }
  return stages(...list, oncePass(() => (from = new Float32Array(0))));
}

/** Turning by `angle` and growing by `size` around a point. */
export function moveAround(cx: number, cy: number, angle: number, size: number): Move {
  const cos = Math.cos(angle) * size;
  const sin = Math.sin(angle) * size;
  return [cos, -sin, cx - cx * cos + cy * sin, sin, cos, cy - cx * sin - cy * cos];
}

/** How many rounds keep the samples about a pixel apart over this many pixels. */
export const roundsFor = (length: number): number => Math.min(9, Math.max(1, Math.ceil(Math.log2(Math.max(2, length / 1.3)))));

/** Average along a straight line of `length` px, centred on each pixel, at `angle` radians. A running total makes long lines free. */
export function motionPass(data: Uint8ClampedArray, width: number, height: number, length: number, angle: number): Pass {
  if (length < 1) return { units: 0, step: () => undefined };
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  // Walk along the axis the line is closest to; the other axis slides along with it.
  const flat = Math.abs(cos) >= Math.abs(sin);
  const count = flat ? width : height;
  const across = flat ? height : width;
  const ahead = flat ? 4 : width * 4;
  const aside = flat ? width * 4 : 4;
  const slope = flat ? sin / cos : cos / sin;
  const half = Math.max(0.5, (length * Math.max(Math.abs(cos), Math.abs(sin)) - 1) / 2);
  const whole = Math.floor(half);
  const part = half - whole;
  const norm = 1 / (2 * half + 1);
  const pad = whole + 2;
  const first = Math.floor(Math.min(0, -slope * (count - 1))) - 1;
  const lines = Math.ceil(across - 1 + Math.max(0, -slope * (count - 1))) + 2 - first;
  const held = new Float32Array((count + pad * 2) * 4);
  let above = new Float32Array(count * 4);
  let current = new Float32Array(count * 4);
  let src = data;
  return stages(
    oncePass(() => (src = data.slice())),
    rowsPass(lines, (k) => {
      const j = first + k;
      // The stretch of this line that touches the picture, or lies within one line of it.
      let from = 0;
      let to = count - 1;
      if (slope !== 0) {
        const a = (-1 - j) / slope;
        const b = (across + 1 - j) / slope;
        from = Math.max(0, Math.floor(Math.min(a, b)));
        to = Math.min(count - 1, Math.ceil(Math.max(a, b)));
      }
      if (to >= from) {
        for (let i = from - pad; i <= to + pad; i++) {
          const m = i < 0 ? 0 : i >= count ? count - 1 : i;
          const n = Math.round(j + slope * m);
          const p = m * ahead + (n < 0 ? 0 : n >= across ? across - 1 : n) * aside;
          const o = (i + pad) * 4;
          const alpha = src[p + 3];
          const f = alpha === 255 ? 1 : alpha / 255;
          held[o] = src[p] * f;
          held[o + 1] = src[p + 1] * f;
          held[o + 2] = src[p + 2] * f;
          held[o + 3] = alpha;
        }
        for (let c = 0; c < 4; c++) {
          let sum = 0;
          for (let i = -whole; i <= whole; i++) sum += held[(from + i + pad) * 4 + c];
          for (let i = from; i <= to; i++) {
            const lead = held[(i + whole + 1 + pad) * 4 + c];
            const trail = held[(i - whole - 1 + pad) * 4 + c];
            current[i * 4 + c] = (sum + part * (lead + trail)) * norm;
            sum += lead - held[(i - whole + pad) * 4 + c];
          }
        }
        // Pixels lying between the line before and this one take from both.
        for (let i = from; i <= to; i++) {
          const n = Math.ceil(j - 1 + slope * i);
          if (n < 0 || n >= across) continue;
          const t = n - slope * i - (j - 1);
          const p = i * ahead + n * aside;
          const o = i * 4;
          const alpha = above[o + 3] + (current[o + 3] - above[o + 3]) * t;
          if (alpha > 0) {
            const f = 255 / alpha;
            data[p] = (above[o] + (current[o] - above[o]) * t) * f;
            data[p + 1] = (above[o + 1] + (current[o + 1] - above[o + 1]) * t) * f;
            data[p + 2] = (above[o + 2] + (current[o + 2] - above[o + 2]) * t) * f;
          }
          data[p + 3] = alpha;
        }
      }
      const swap = above;
      above = current;
      current = swap;
    }),
  );
}

// Quick randomness for textures: one table of numbers per seed, read in different ways.
import { createRandom } from '../random';

const SIDE = 256;
const SIZE = SIDE * SIDE;
const kept = new Map<number, Float32Array>();

/** 65,536 numbers from 0 to 1. The same seed gives the same table. */
export function noiseTable(seed: number): Float32Array {
  let table = kept.get(seed);
  if (!table) {
    const next = createRandom(seed * 7919 + 17);
    table = new Float32Array(SIZE);
    for (let i = 0; i < SIZE; i++) table[i] = next();
    if (kept.size > 12) kept.clear();
    kept.set(seed, table);
  }
  return table;
}

/** An unrelated number from 0 to 1 for every whole-numbered cell. */
export const speck = (t: Float32Array, x: number, y: number): number => t[(x + Math.imul(y, 40503)) & 65535];

/** Soft blobs one unit wide, 0 to 1. */
export function smoothNoise(t: Float32Array, x: number, y: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  let fx = x - x0;
  let fy = y - y0;
  fx = fx * fx * (3 - 2 * fx);
  fy = fy * fy * (3 - 2 * fy);
  const xa = x0 & 255;
  const xb = (x0 + 1) & 255;
  const ya = (y0 & 255) * SIDE;
  const yb = ((y0 + 1) & 255) * SIDE;
  const top = t[ya + xa] + (t[ya + xb] - t[ya + xa]) * fx;
  const bottom = t[yb + xa] + (t[yb + xb] - t[yb + xa]) * fx;
  return top + (bottom - top) * fy;
}

/** Blobs with smaller blobs on them, 0 to 1 and mostly around one half. */
export function layeredNoise(t: Float32Array, x: number, y: number, layers: number): number {
  let sum = 0;
  let weight = 0;
  let share = 1;
  for (let k = 0; k < layers; k++) {
    sum += smoothNoise(t, x + k * 37.3, y + k * 71.7) * share;
    weight += share;
    share *= 0.5;
    // Each layer is turned a little, so the grid behind the noise never lines up and shows.
    const turned = (x * 0.8 - y * 0.6) * 2.03;
    y = (x * 0.6 + y * 0.8) * 2.03;
    x = turned;
  }
  return sum / weight;
}

/** A value for every pixel of a row, set up one row at a time. */
export interface Field {
  row(y: number): void;
  at(x: number): number;
}

/**
 * A value that changes slowly across the picture: worked out every `step` px and filled in between, which is far quicker
 * than asking for it at every pixel. Rows may come in any order.
 */
export function slowField(width: number, step: number, value: (x: number, y: number) => number): Field {
  const size = Math.max(1, Math.floor(step));
  const count = Math.ceil(width / size) + 2;
  const held = [new Float32Array(count), new Float32Array(count)];
  const line = new Float32Array(count);
  const which = [-1, -1];
  /** The values of coarse row `k`. Even rows live in one half and odd ones in the other, so two neighbours are always at hand. */
  const coarse = (k: number): Float32Array => {
    const half = held[k & 1];
    if (which[k & 1] !== k) {
      for (let i = 0; i < count; i++) half[i] = value(i * size, k * size);
      which[k & 1] = k;
    }
    return half;
  };
  return {
    row(y) {
      const k = Math.floor(y / size);
      const f = y / size - k;
      const above = coarse(k);
      const below = coarse(k + 1);
      for (let i = 0; i < count; i++) line[i] = above[i] + (below[i] - above[i]) * f;
    },
    at(x) {
      const k = Math.floor(x / size);
      return line[k] + (line[k + 1] - line[k]) * (x / size - k);
    },
  };
}

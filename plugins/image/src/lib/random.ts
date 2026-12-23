// Seeded randomness. The same seed gives the same numbers on every machine, so a tile or a palette can be made again.

/** Scramble a 32-bit integer so that nearby inputs give unrelated outputs. Returns an unsigned 32-bit integer. */
export function hash32(n: number): number {
  let h = n | 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/** A fixed value from 0 (inclusive) to 1 (exclusive) for one lattice cell of one channel. */
export function cellValue(x: number, y: number, channel: number, seed: number): number {
  const a = hash32(x + Math.imul(seed | 0, 0x9e3779b1));
  const b = hash32(a ^ Math.imul(y + 0x632be5ab, 0x27d4eb2f));
  return hash32(b + Math.imul(channel + 1, 0x165667b1)) / 4294967296;
}

/** A stream of numbers from 0 (inclusive) to 1 (exclusive). */
export function createRandom(seed: number): () => number {
  let state = hash32(seed | 0);
  return () => {
    state = (state + 0x9e3779b9) | 0;
    return hash32(state) / 4294967296;
  };
}

/** Turn two uniform numbers into one normally distributed number (mean 0, standard deviation 1). */
export function toGaussian(u1: number, u2: number): number {
  return Math.sqrt(-2 * Math.log(Math.max(u1, 1e-12))) * Math.cos(2 * Math.PI * u2);
}

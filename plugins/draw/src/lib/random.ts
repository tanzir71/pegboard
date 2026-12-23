// Seeded randomness, so every generated shape can be made again from its seed.

/** A small seeded generator (mulberry32). The same seed always gives the same sequence of numbers from 0 up to 1. */
export function createRandom(seed: number): () => number {
  let state = Math.floor(seed) >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A whole seed from 1 to 99999, small enough to read out and type back in. */
export function clampSeed(value: number): number {
  if (!isFinite(value)) return 1;
  return Math.min(99999, Math.max(1, Math.round(Math.abs(value))));
}

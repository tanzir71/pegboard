import { describe, expect, it } from 'vitest';
import { clampSeed, createRandom } from './random';

describe('createRandom', () => {
  it('repeats the same sequence for the same seed', () => {
    const a = createRandom(42);
    const b = createRandom(42);
    const first = [a(), a(), a(), a()];
    expect([b(), b(), b(), b()]).toEqual(first);
  });

  it('gives a different sequence for a different seed', () => {
    expect(createRandom(1)()).not.toBe(createRandom(2)());
  });

  it('stays in the range 0 up to 1 and spreads evenly', () => {
    const rand = createRandom(7);
    let sum = 0;
    for (let i = 0; i < 5000; i++) {
      const v = rand();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
      sum += v;
    }
    expect(sum / 5000).toBeGreaterThan(0.47);
    expect(sum / 5000).toBeLessThan(0.53);
  });

  it('is pinned to known values, so saved seeds keep their shapes', () => {
    const rand = createRandom(1);
    expect(rand()).toBeCloseTo(0.6270739405881613, 12);
    expect(rand()).toBeCloseTo(0.002735721180215478, 12);
  });
});

describe('clampSeed', () => {
  it('keeps seeds whole and readable', () => {
    expect(clampSeed(12.7)).toBe(13);
    expect(clampSeed(-5)).toBe(5);
    expect(clampSeed(0)).toBe(1);
    expect(clampSeed(1e9)).toBe(99999);
    expect(clampSeed(NaN)).toBe(1);
  });
});

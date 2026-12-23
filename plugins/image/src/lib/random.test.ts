import { describe, expect, it } from 'vitest';
import { cellValue, createRandom, hash32, toGaussian } from './random';

describe('hash32', () => {
  it('is stable and stays an unsigned 32-bit integer', () => {
    expect(hash32(0)).toBe(0);
    expect(hash32(1)).toBe(hash32(1));
    expect(hash32(1)).not.toBe(hash32(2));
    for (const n of [1, 2, 12345, -7, 0x7fffffff]) {
      const h = hash32(n);
      expect(Number.isInteger(h)).toBe(true);
      expect(h).toBeGreaterThanOrEqual(0);
      expect(h).toBeLessThan(4294967296);
    }
  });
});

describe('createRandom', () => {
  it('repeats for the same seed and differs for another', () => {
    const a = createRandom(7);
    const b = createRandom(7);
    const c = createRandom(8);
    const seqA = [a(), a(), a(), a()];
    expect([b(), b(), b(), b()]).toEqual(seqA);
    expect([c(), c(), c(), c()]).not.toEqual(seqA);
  });
  it('stays in range and averages near one half', () => {
    const rand = createRandom(42);
    let sum = 0;
    for (let i = 0; i < 20000; i++) {
      const v = rand();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
      sum += v;
    }
    expect(sum / 20000).toBeGreaterThan(0.48);
    expect(sum / 20000).toBeLessThan(0.52);
  });
});

describe('cellValue', () => {
  it('depends on cell, channel and seed', () => {
    const base = cellValue(3, 4, 0, 9);
    expect(cellValue(3, 4, 0, 9)).toBe(base);
    expect(cellValue(4, 3, 0, 9)).not.toBe(base);
    expect(cellValue(3, 4, 1, 9)).not.toBe(base);
    expect(cellValue(3, 4, 0, 10)).not.toBe(base);
    expect(base).toBeGreaterThanOrEqual(0);
    expect(base).toBeLessThan(1);
  });
});

describe('toGaussian', () => {
  it('has mean near 0 and deviation near 1', () => {
    const rand = createRandom(3);
    let sum = 0;
    let squares = 0;
    const n = 20000;
    for (let i = 0; i < n; i++) {
      const g = toGaussian(rand(), rand());
      sum += g;
      squares += g * g;
    }
    const mean = sum / n;
    expect(Math.abs(mean)).toBeLessThan(0.05);
    expect(Math.sqrt(squares / n - mean * mean)).toBeGreaterThan(0.95);
    expect(Math.sqrt(squares / n - mean * mean)).toBeLessThan(1.05);
  });
  it('survives a zero input', () => {
    expect(Number.isFinite(toGaussian(0, 0.25))).toBe(true);
  });
});

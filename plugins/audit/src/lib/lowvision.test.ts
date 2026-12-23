import { describe, expect, it } from 'vitest';
import { blurSize, boxSizes, fieldLoss, simulateLow, smoothstep, type LowOptions } from './lowvision';
import type { LowSim } from './vision';

const W = 40;
const H = 30;
const OPTIONS: LowOptions = { strength: 0.6, scale: 1, gaze: { x: 0.5, y: 0.5 } };

/** White on the left, black on the right. */
function halves(): Uint8ClampedArray {
  const px = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) px.set(x < W / 2 ? [255, 255, 255, 255] : [0, 0, 0, 255], (y * W + x) * 4);
  return px;
}

function run(id: LowSim, options: Partial<LowOptions> = {}, src = halves()): Uint8ClampedArray {
  const out = new Uint8ClampedArray(src.length);
  let last = 0;
  for (const part of simulateLow(src, out, W, H, id, { ...OPTIONS, ...options })) {
    expect(part).toBeGreaterThanOrEqual(last);
    last = part;
  }
  expect(last).toBe(1);
  return out;
}
const at = (px: Uint8ClampedArray, x: number, y: number) => Array.from(px.slice((y * W + x) * 4, (y * W + x) * 4 + 4));

describe('blur', () => {
  it('softens an edge and leaves flat areas and the alpha alone', () => {
    const out = run('blur', { strength: 0.2 });
    expect(at(out, 0, 15)).toEqual([255, 255, 255, 255]);
    const edge = at(out, W / 2, 15)[0];
    expect(edge).toBeGreaterThan(100);
    expect(edge).toBeLessThan(230);
    expect(at(out, W - 1, 15)[0]).toBe(0);
  });

  it('does not pull black into see-through corners', () => {
    const src = halves();
    for (let i = 0; i < src.length; i += 4) if ((i / 4) % W >= W / 2) src.set([0, 0, 0, 0], i);
    const px = at(run('blur', { strength: 0.2 }, src), W / 2 - 1, 15);
    expect(px.slice(0, 3)).toEqual([255, 255, 255]);
    expect(px[3]).toBeLessThan(255);
  });

  it('grows with the strength', () => {
    expect(blurSize(0)).toBe(0.5);
    expect(blurSize(1)).toBe(8);
    expect(boxSizes(4).every((v) => v % 2 === 1)).toBe(true);
    // Variance of the three boxes comes back close to sigma squared.
    const variance = boxSizes(4).reduce((sum, v) => sum + (v * v - 1) / 12, 0);
    expect(Math.sqrt(variance)).toBeCloseTo(4, 0);
  });
});

describe('light and colour', () => {
  it('low contrast brings black and white together', () => {
    const out = run('lowcontrast');
    const gap = at(out, 0, 0)[0] - at(out, W - 1, 0)[0];
    expect(gap).toBeGreaterThan(20);
    expect(gap).toBeLessThan(120);
  });

  it('cataract turns white yellow', () => {
    const [r, g, b] = at(run('cataract'), 0, 15);
    expect(r).toBeGreaterThan(g);
    expect(g).toBeGreaterThan(b + 15);
  });

  it('glare lifts black beside white and not black far away', () => {
    const out = run('glare');
    expect(at(out, W / 2, 15)[0]).toBeGreaterThan(80);
    expect(at(out, W - 1, 15)[0]).toBeLessThan(at(out, W / 2, 15)[0]);
    expect(at(out, 0, 15)[0]).toBe(255);
  });
});

describe('lost field', () => {
  const gaze = { x: 0.5, y: 0.5 };
  it('tunnel vision keeps the middle, central loss takes it', () => {
    expect(fieldLoss('tunnel', 0.6, 50, 50, 100, 100, gaze)).toBe(0);
    expect(fieldLoss('tunnel', 0.6, 1, 1, 100, 100, gaze)).toBeGreaterThan(0.9);
    expect(fieldLoss('central', 0.6, 50, 50, 100, 100, gaze)).toBeGreaterThan(0.9);
    expect(fieldLoss('central', 0.6, 1, 1, 100, 100, gaze)).toBe(0);
  });

  it('follows the gaze', () => {
    const corner = { x: 0, y: 0 };
    expect(fieldLoss('tunnel', 0.6, 1, 1, 100, 100, corner)).toBe(0);
    expect(fieldLoss('halffield', 1, 20, 50, 100, 100, gaze)).toBe(0);
    expect(fieldLoss('halffield', 1, 80, 50, 100, 100, gaze)).toBeCloseTo(0.97, 5);
  });

  it('patches land in the same places every time and cover more when stronger', () => {
    const cover = (s: number) => {
      let sum = 0;
      for (let y = 0; y < 100; y += 4) for (let x = 0; x < 100; x += 4) sum += fieldLoss('patchy', s, x, y, 100, 100, gaze);
      return sum;
    };
    expect(cover(0.2)).toBeGreaterThan(0);
    expect(cover(1)).toBeGreaterThan(cover(0.2));
    expect(cover(0.5)).toBe(cover(0.5));
  });

  it('darkens the lost side of a white picture', () => {
    const white = new Uint8ClampedArray(W * H * 4).fill(255);
    const out = run('halffield', { strength: 1 }, white);
    expect(at(out, 0, 0)[0]).toBe(255);
    expect(at(out, W - 1, 0)[0]).toBeLessThan(60);
  });

  it('smoothstep is flat at both ends', () => {
    expect([smoothstep(0, 10, -1), smoothstep(0, 10, 5), smoothstep(0, 10, 11)]).toEqual([0, 0.5, 1]);
  });
});

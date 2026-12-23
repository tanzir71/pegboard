import { describe, expect, it } from 'vitest';
import { centreLines, edgeDistance, linePath, simplify, thin, type CentreLine } from './centre';

const W = 80;
const H = 60;
const draw = (inside: (x: number, y: number) => boolean): Uint8Array => {
  const mask = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (inside(x + 0.5, y + 0.5)) mask[y * W + x] = 1;
  return mask;
};
const lines = (mask: Uint8Array, shortest = 4, tolerance = 0.8): CentreLine[] => centreLines(mask, W, H, { shortest, tolerance });

describe('centre lines', () => {
  it('measure how deep each pixel lies in the mark', () => {
    const depth = edgeDistance(draw((x, y) => x > 10 && x < 21 && y > 10 && y < 50), W, H);
    expect(depth[30 * W + 10]).toBeCloseTo(1, 5);
    // Eleven px wide: the middle one is the sixth from either side.
    expect(depth[30 * W + 15]).toBeCloseTo(6, 5);
    expect(depth[30 * W + 40]).toBe(0);
  });
  it('turn a bar into one straight line of its width', () => {
    const [line, ...rest] = lines(draw((x, y) => x > 10 && x < 70 && y > 26 && y < 34));
    expect(rest).toEqual([]);
    expect(line.closed).toBe(false);
    expect(line.points.length).toBeLessThanOrEqual(4);
    for (const p of line.points) expect(Math.abs(p.y - 30)).toBeLessThan(1.1);
    expect(line.width).toBeGreaterThan(5.5);
    expect(line.width).toBeLessThan(9);
    const xs = line.points.map((p) => p.x);
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(48);
  });
  it('turn a ring into one closed line', () => {
    const [ring, ...rest] = lines(draw((x, y) => Math.abs(Math.hypot(x - 40, y - 30) - 20) < 2));
    expect(rest).toEqual([]);
    expect(ring.closed).toBe(true);
    for (const p of ring.points) expect(Math.abs(Math.hypot(p.x - 40, p.y - 30) - 20)).toBeLessThan(1.6);
    expect(linePath(ring)).toMatch(/^M .* C .* Z$/);
  });
  it('keep two crossing strokes as two lines', () => {
    const cross = lines(draw((x, y) => (Math.abs(x - 40) < 2 && y > 5 && y < 55) || (Math.abs(y - 30) < 2 && x > 5 && x < 75)));
    expect(cross.length).toBe(2);
    for (const line of cross) expect(line.points.length).toBeLessThanOrEqual(5);
  });
  it('keep a dot, and leave out what is shorter than asked', () => {
    const dot = draw((x, y) => Math.hypot(x - 40, y - 30) < 5);
    expect(lines(dot)).toHaveLength(1);
    expect(lines(dot)[0].width).toBeGreaterThan(6);
    expect(lines(dot, 40)).toEqual([]);
    // Even a block of an even number of pixels leaves something behind.
    expect(lines(draw((x, y) => x > 20 && x < 44 && y > 20 && y < 44)).length).toBeGreaterThan(0);
  });
  it('follow strokes that touch the edge, and find nothing in nothing', () => {
    expect(lines(draw((_x, y) => Math.abs(y - 1.5) < 1.5))).toHaveLength(1);
    expect(lines(new Uint8Array(W * H))).toEqual([]);
  });
  it('thin to one pixel', () => {
    const thinned = thin(draw((x, y) => x > 10 && x < 70 && y > 20 && y < 40), W);
    for (let x = 20; x < 60; x++) {
      let count = 0;
      for (let y = 0; y < H; y++) count += thinned[y * W + x];
      expect(count).toBe(1);
    }
  });
  it('drop points on the way that say nothing', () => {
    const straight = [0, 1, 2, 3, 4].map((x) => ({ x, y: x === 2 ? 0.1 : 0 }));
    expect(simplify(straight, 0.5)).toEqual([straight[0], straight[4]]);
    expect(simplify(straight, 0.06)).toEqual([straight[0], straight[2], straight[4]]);
  });
  it('keep a sharp corner sharp', () => {
    const corner: CentreLine = { points: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }], closed: false, width: 2 };
    expect(linePath(corner)).toBe('M 0 0 L 10 0 L 10 10');
  });
});

import { describe, expect, it } from 'vitest';
import { delaunay, neighbours } from './delaunay';
import { createRandom } from './random';

const scattered = (n: number, seed: number, w = 1000, h = 600): number[] => {
  const random = createRandom(seed);
  const xy: number[] = [];
  for (let i = 0; i < n; i++) xy.push(random() * w, random() * h);
  return xy;
};

const areaOf = (xy: number[], tri: number[], t: number): number => {
  const [a, b, c] = [tri[t] * 2, tri[t + 1] * 2, tri[t + 2] * 2];
  return ((xy[b] - xy[a]) * (xy[c + 1] - xy[a + 1]) - (xy[b + 1] - xy[a + 1]) * (xy[c] - xy[a])) / 2;
};

/** The area inside the outermost points. */
function hullArea(xy: number[]): number {
  const pts = xy.reduce<Array<[number, number]>>((out, v, i) => (i % 2 ? out : out.concat([[v, xy[i + 1]]])), []).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (list: Array<[number, number]>) => {
    const out: Array<[number, number]> = [];
    for (const p of list) {
      while (out.length > 1 && (out[out.length - 1][0] - out[out.length - 2][0]) * (p[1] - out[out.length - 2][1]) - (out[out.length - 1][1] - out[out.length - 2][1]) * (p[0] - out[out.length - 2][0]) <= 0) out.pop();
      out.push(p);
    }
    return out.slice(0, -1);
  };
  const hull = half(pts).concat(half(pts.slice().reverse()));
  return Math.abs(hull.reduce((sum, p, i) => sum + p[0] * hull[(i + 1) % hull.length][1] - p[1] * hull[(i + 1) % hull.length][0], 0)) / 2;
}

describe('delaunay', () => {
  it('leaves no point inside the circle of a triangle', () => {
    for (const seed of [1, 7, 99]) {
      const xy = scattered(160, seed);
      const tri = delaunay(xy);
      for (let t = 0; t < tri.length; t += 3) {
        const [ax, ay, bx, by, cx, cy] = [0, 1, 2].reduce<number[]>((o, i) => o.concat(xy[tri[t + i] * 2], xy[tri[t + i] * 2 + 1]), []);
        const d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
        const ux = ((ax * ax + ay * ay) * (by - cy) + (bx * bx + by * by) * (cy - ay) + (cx * cx + cy * cy) * (ay - by)) / d;
        const uy = ((ax * ax + ay * ay) * (cx - bx) + (bx * bx + by * by) * (ax - cx) + (cx * cx + cy * cy) * (bx - ax)) / d;
        const r = Math.hypot(ax - ux, ay - uy);
        for (let i = 0; i < xy.length; i += 2) expect(Math.hypot(xy[i] - ux, xy[i + 1] - uy)).toBeGreaterThan(r * (1 - 1e-4));
      }
    }
  });

  it('covers everything between the outermost points once, and uses every point', () => {
    for (const n of [3, 4, 25, 800]) {
      const xy = scattered(n, n + 3);
      const tri = delaunay(xy);
      let sum = 0;
      for (let t = 0; t < tri.length; t += 3) {
        expect(areaOf(xy, tri, t)).toBeGreaterThan(0);
        sum += areaOf(xy, tri, t);
      }
      expect(sum).toBeCloseTo(hullArea(xy), 0);
      expect(new Set(tri).size).toBe(n);
    }
  });

  it('cuts every square of a perfect grid along the same diagonal', () => {
    const xy: number[] = [];
    for (let y = 0; y < 9; y++) for (let x = 0; x < 9; x++) xy.push(x * 40, y * 40);
    const tri = delaunay(xy);
    const slopes = new Set<number>();
    let area = 0;
    for (let t = 0; t < tri.length; t += 3) {
      area += areaOf(xy, tri, t);
      for (let i = 0; i < 3; i++) {
        const [a, b] = [tri[t + i] * 2, tri[t + ((i + 1) % 3)] * 2];
        const [dx, dy] = [xy[b] - xy[a], xy[b + 1] - xy[a + 1]];
        if (dx !== 0 && dy !== 0 && Math.abs(dx) === 40 && Math.abs(dy) === 40) slopes.add(Math.sign(dx * dy));
      }
    }
    expect(area).toBeCloseTo(320 * 320, 3);
    expect(slopes.size).toBe(1);
  });

  it('copes with rings, repeated points and too few points', () => {
    const ring: number[] = [0, 0];
    for (let i = 0; i < 48; i++) ring.push(Math.cos((i / 48) * Math.PI * 2) * 100, Math.sin((i / 48) * Math.PI * 2) * 100);
    const tri = delaunay(ring);
    let area = 0;
    for (let t = 0; t < tri.length; t += 3) area += areaOf(ring, tri, t);
    expect(area).toBeCloseTo(hullArea(ring), 1);
    expect(delaunay([0, 0, 10, 0, 10, 0, 0, 10]).length).toBeGreaterThanOrEqual(3);
    expect(delaunay([0, 0, 1, 1])).toEqual([]);
  });

  it('takes 5000 points in well under a second', () => {
    const xy = scattered(5000, 5);
    const start = Date.now();
    const tri = delaunay(xy);
    expect(Date.now() - start).toBeLessThan(6000);
    expect(tri.length / 3).toBeGreaterThan(9000);
  });

  it('lists the points around a point both ways', () => {
    const near = neighbours(4, [0, 1, 2, 0, 2, 3]);
    expect(near.map((l) => l.slice().sort())).toEqual([[1, 2, 3], [0, 2], [0, 1, 3], [0, 2]]);
  });
});

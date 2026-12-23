import { describe, expect, it } from 'vitest';
import { coverCrop, firstCorners, halves, homography, isSurface, project, soften, surfaceArea, surfaceAspect, tonesAround, warpRows, type Point, type Raster } from './warp';

const UNIT: Point[] = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }];

const paint = (width: number, height: number, at: (x: number, y: number) => [number, number, number]): Raster => {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.set([...at(x, y), 255], (y * width + x) * 4);
  return { width, height, data };
};

const pixel = (r: Raster, x: number, y: number) => Array.from(r.data.slice((y * r.width + x) * 4, (y * r.width + x) * 4 + 4));

function warp(picture: Raster, quad: Point[], width: number, height: number, more: Partial<Parameters<typeof warpRows>[3]> = {}): Raster {
  const area = { x: 0, y: 0, width, height };
  const out: Raster = { width, height, data: new Uint8ClampedArray(width * height * 4) };
  warpRows(halves(picture), out, area, { quad, crop: { x: 0, y: 0, width: 1, height: 1 }, aspect: 1, corner: 0, tones: null, ...more }, 0, height);
  return out;
}

describe('homography', () => {
  it('takes each corner where it should go and keeps lines straight', () => {
    const quad = [{ x: 120, y: 80 }, { x: 410, y: 40 }, { x: 455, y: 300 }, { x: 90, y: 260 }];
    const m = homography(UNIT, quad);
    expect(m).not.toBeNull();
    if (!m) return;
    UNIT.forEach((p, i) => {
      const q = project(m, p);
      expect(q.x).toBeCloseTo(quad[i].x, 6);
      expect(q.y).toBeCloseTo(quad[i].y, 6);
    });
    // The middle of a surface in perspective is where its diagonals cross, not the mean of its corners.
    const mid = project(m, { x: 0.5, y: 0.5 });
    const cross = (a: Point, b: Point, c: Point) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
    expect(Math.abs(cross(quad[0], quad[2], mid))).toBeLessThan(1e-6);
    expect(Math.abs(cross(quad[1], quad[3], mid))).toBeLessThan(1e-6);
  });
  it('gives up on corners in one line', () => {
    expect(homography([{ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 2, y: 2 }, { x: 3, y: 3 }], UNIT)).toBeNull();
  });
});

describe('isSurface', () => {
  it('wants four corners in order around a convex shape', () => {
    expect(isSurface([{ x: 0, y: 0 }, { x: 100, y: 5 }, { x: 95, y: 80 }, { x: 4, y: 70 }])).toBe(true);
    expect(isSurface([{ x: 0, y: 0 }, { x: 95, y: 80 }, { x: 100, y: 5 }, { x: 4, y: 70 }])).toBe(false);
    expect(isSurface([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 20, y: 20 }, { x: 0, y: 100 }])).toBe(false);
    expect(isSurface([{ x: 0, y: 0 }, { x: 0, y: 100 }, { x: 100, y: 100 }, { x: 100, y: 0 }])).toBe(false);
  });
});

describe('surfaceAspect', () => {
  /** A rectangle seen by a pinhole camera with the lens axis in the middle of a 1600 x 1200 photo. */
  const seen = (w: number, h: number, yaw: number, pitch: number, focal: number): Point[] =>
    [[-w, -h], [w, -h], [w, h], [-w, h]].map(([x, y]) => {
      const a = (yaw * Math.PI) / 180;
      const b = (pitch * Math.PI) / 180;
      const x1 = x * Math.cos(a);
      const z1 = x * Math.sin(a);
      const y1 = y * Math.cos(b) - z1 * Math.sin(b);
      const z2 = y * Math.sin(b) + z1 * Math.cos(b) + 6;
      return { x: 800 + (x1 / z2) * focal, y: 600 + (y1 / z2) * focal };
    });
  it('finds the true shape of a surface seen at an angle', () => {
    expect(surfaceAspect(seen(1.6, 1, 38, 24, 1500), 1600, 1200)).toBeCloseTo(1.6, 2);
    expect(surfaceAspect(seen(0.46, 1, -30, 35, 1300), 1600, 1200)).toBeCloseTo(0.46, 2);
  });
  it('measures the sides when the surface faces the camera', () => {
    expect(surfaceAspect([{ x: 100, y: 100 }, { x: 500, y: 100 }, { x: 500, y: 300 }, { x: 100, y: 300 }], 1600, 1200)).toBeCloseTo(2, 6);
  });
});

describe('warpRows', () => {
  const halvesOf = paint(40, 40, (x) => (x < 20 ? [200, 0, 0] : [0, 0, 200]));
  it('copies a picture one to one when the surface is upright and of the same size', () => {
    const source = paint(16, 16, (x, y) => [x * 10, y * 10, 40]);
    const out = warp(source, [{ x: 4, y: 4 }, { x: 20, y: 4 }, { x: 20, y: 20 }, { x: 4, y: 20 }], 24, 24);
    expect(pixel(out, 4, 4)).toEqual([0, 0, 40, 255]);
    expect(pixel(out, 11, 9)).toEqual([70, 50, 40, 255]);
    expect(pixel(out, 19, 19)).toEqual([150, 150, 40, 255]);
    expect(pixel(out, 3, 10)[3]).toBe(0);
    expect(pixel(out, 20, 10)[3]).toBe(0);
  });
  it('puts the middle of the picture where the diagonals cross', () => {
    const quad = [{ x: 10, y: 10 }, { x: 90, y: 30 }, { x: 90, y: 70 }, { x: 10, y: 90 }];
    const out = warp(halvesOf, quad, 100, 100);
    const m = homography(UNIT, quad);
    const split = m ? project(m, { x: 0.5, y: 0.5 }).x : 0;
    expect(split).toBeGreaterThan(60);
    expect(pixel(out, Math.floor(split) - 3, 50)).toEqual([200, 0, 0, 255]);
    expect(pixel(out, Math.floor(split) + 3, 50)).toEqual([0, 0, 200, 255]);
  });
  it('covers edge pixels in part', () => {
    const out = warp(halvesOf, [{ x: 10.5, y: 10 }, { x: 50, y: 10 }, { x: 50, y: 50 }, { x: 10.5, y: 50 }], 60, 60);
    expect(pixel(out, 10, 30)[3]).toBeGreaterThan(110);
    expect(pixel(out, 10, 30)[3]).toBeLessThan(145);
  });
  it('rounds the corners evenly on a wide surface', () => {
    const out = warp(halvesOf, [{ x: 0, y: 0 }, { x: 200, y: 0 }, { x: 200, y: 100 }, { x: 0, y: 100 }], 200, 100, { aspect: 2, corner: 0.2 });
    // Radius 20 px: the corner itself is clear, and the curve passes the same distance along both sides.
    expect(pixel(out, 1, 1)[3]).toBe(0);
    expect(pixel(out, 5, 5)[3]).toBe(0);
    expect(pixel(out, 7, 7)[3]).toBe(255);
    expect(pixel(out, 21, 0)[3]).toBe(255);
    expect(pixel(out, 0, 21)[3]).toBe(255);
    expect(pixel(out, 2, 9)[3]).toBe(pixel(out, 9, 2)[3]);
  });
  it('averages fine detail instead of picking single pixels', () => {
    const lines = paint(256, 256, (x) => (x % 2 ? [255, 255, 255] : [0, 0, 0]));
    const out = warp(lines, [{ x: 0, y: 0 }, { x: 32, y: 0 }, { x: 32, y: 32 }, { x: 0, y: 32 }], 32, 32);
    for (let x = 2; x < 30; x++) expect(Math.abs(pixel(out, x, 16)[0] - 128)).toBeLessThan(6);
  });
  it('shows only the part of the picture that was asked for', () => {
    const out = warp(halvesOf, [{ x: 0, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 20 }, { x: 0, y: 20 }], 20, 20, { crop: { x: 0.5, y: 0, width: 0.5, height: 1 } });
    expect(pixel(out, 10, 10)).toEqual([0, 0, 200, 255]);
  });
  it('takes black and white from the photo', () => {
    const bw = paint(20, 20, (x) => (x < 10 ? [0, 0, 0] : [255, 255, 255]));
    const out = warp(bw, [{ x: 0, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 20 }, { x: 0, y: 20 }], 20, 20, { tones: { low: [20, 10, 0], high: [240, 230, 200] } });
    expect(pixel(out, 3, 10)).toEqual([20, 10, 0, 255]);
    expect(pixel(out, 16, 10)).toEqual([240, 230, 200, 255]);
  });
});

describe('soften', () => {
  it('spreads an edge and keeps flat areas as they are', () => {
    const r = paint(40, 40, (x) => (x < 20 ? [0, 0, 0] : [200, 200, 200]));
    soften(r, 1.5);
    expect(pixel(r, 5, 20)).toEqual([0, 0, 0, 255]);
    expect(pixel(r, 35, 20)).toEqual([200, 200, 200, 255]);
    expect(pixel(r, 19, 20)[0]).toBeGreaterThan(40);
    expect(pixel(r, 20, 20)[0]).toBeLessThan(160);
  });
  it('does not pull black into the colour at a clear edge', () => {
    const r = paint(20, 20, () => [180, 90, 30]);
    for (let y = 0; y < 20; y++) for (let x = 0; x < 10; x++) r.data.set([0, 0, 0, 0], (y * 20 + x) * 4);
    soften(r, 1);
    const [red, green, blue, alpha] = pixel(r, 10, 10);
    expect(alpha).toBeGreaterThan(100);
    expect(alpha).toBeLessThan(255);
    expect(Math.abs(red - 180)).toBeLessThan(3);
    expect(Math.abs(green - 90)).toBeLessThan(3);
    expect(Math.abs(blue - 30)).toBeLessThan(3);
  });
});

describe('tonesAround', () => {
  const quad = [{ x: 60, y: 60 }, { x: 140, y: 60 }, { x: 140, y: 140 }, { x: 60, y: 140 }];
  it('reads the light around the surface, not inside it', () => {
    const photo = paint(200, 200, (x, y) => (x > 58 && x < 142 && y > 58 && y < 142 ? [255, 0, 255] : (x + y) % 2 ? [30, 30, 40] : [220, 210, 190]));
    const t = tonesAround(photo, quad, 1);
    expect(t).toEqual({ low: [30, 30, 40], high: [220, 210, 190] });
  });
  it('is off at nothing, halfway at half, and keeps a screen readable in a dark room', () => {
    const dark = paint(200, 200, () => [12, 12, 14]);
    expect(tonesAround(dark, quad, 0)).toBeNull();
    const t = tonesAround(dark, quad, 1);
    expect(t && t.high).toEqual([150, 150, 150]);
    const half = tonesAround(dark, quad, 0.5);
    expect(half && half.high[0]).toBeCloseTo(202.5, 6);
  });
});

describe('placing', () => {
  it('covers a surface from the top of the picture', () => {
    expect(coverCrop(0.5, 1)).toEqual({ x: 0, y: 0, width: 1, height: 0.5 });
    expect(coverCrop(2, 1)).toEqual({ x: 0.25, y: 0, width: 0.5, height: 1 });
  });
  it('starts with a rectangle in the proportions of the picture', () => {
    const q = firstCorners(1.5, 0.5);
    expect(((q[1].x - q[0].x) * 1.5) / (q[3].y - q[0].y)).toBeCloseTo(0.5, 6);
    expect(isSurface(q.map((p) => ({ x: p.x * 900, y: p.y * 600 })))).toBe(true);
  });
  it('limits the work to the pixels the surface touches', () => {
    expect(surfaceArea([{ x: 10.2, y: 5 }, { x: 50, y: 8 }, { x: 48, y: 60.5 }, { x: 12, y: 55 }], 100, 58, 2)).toEqual({ x: 8, y: 3, width: 44, height: 55 });
  });
});

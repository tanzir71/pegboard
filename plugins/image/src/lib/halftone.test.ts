import { describe, expect, it } from 'vitest';
import { createHalftonePass, dotRadius, type HalftoneOptions } from './halftone';
import { runPass } from './pass';

function flat(size: number, value: number, alpha = 255): Uint8ClampedArray {
  const data = new Uint8ClampedArray(size * size * 4);
  for (let i = 0; i < data.length; i += 4) data.set([value, value, value, alpha], i);
  return data;
}

function halftone(data: Uint8ClampedArray, size: number, options: Partial<HalftoneOptions> = {}): Uint8ClampedArray {
  const out = data.slice();
  runPass(createHalftonePass(out, size, size, { cell: 8, angle: 0, shape: 'dot', inks: 'one', ink: [0, 0, 0], paper: [255, 255, 255], ...options }));
  return out;
}

const reds = (data: Uint8ClampedArray) => Array.from(data).filter((_v, i) => i % 4 === 0);
const inkShare = (data: Uint8ClampedArray) => reds(data).reduce((sum, v) => sum + (255 - v) / 255, 0) / (data.length / 4);

describe('dotRadius', () => {
  it('matches dot area to darkness until dots touch, then grows to the cell corner', () => {
    expect(dotRadius(0, 10)).toBe(0);
    expect(dotRadius(0.25, 10)).toBeCloseTo(10 * Math.sqrt(0.25 / Math.PI), 9);
    expect(Math.PI * dotRadius(0.5, 10) ** 2).toBeCloseTo(50, 6);
    expect(dotRadius(Math.PI / 4, 10)).toBeCloseTo(5, 9);
    expect(dotRadius(1, 10)).toBeCloseTo(10 * Math.SQRT1_2 + 0.5, 9);
    expect(dotRadius(0.9, 10)).toBeGreaterThan(dotRadius(0.8, 10));
  });
});

describe('halftone', () => {
  it('prints white as bare paper and black as solid ink', () => {
    expect(reds(halftone(flat(32, 255), 32)).every((v) => v === 255)).toBe(true);
    expect(reds(halftone(flat(32, 0), 32)).every((v) => v === 0)).toBe(true);
  });
  it('covers more of the paper as the image gets darker', () => {
    const light = inkShare(halftone(flat(64, 200), 64));
    const mid = inkShare(halftone(flat(64, 128), 64));
    const dark = inkShare(halftone(flat(64, 50), 64));
    expect(Math.abs(light - (1 - 200 / 255))).toBeLessThan(0.05);
    expect(Math.abs(mid - (1 - 128 / 255))).toBeLessThan(0.05);
    expect(dark).toBeGreaterThan(mid);
    expect(dark).toBeLessThan(1);
  });
  it('puts a dot at the centre of each cell and leaves the corners bare', () => {
    const out = reds(halftone(flat(32, 190), 32, { cell: 8 }));
    const at = (x: number, y: number) => out[y * 32 + x];
    expect(at(3, 3)).toBe(0);
    expect(at(12, 20)).toBe(0);
    expect(at(0, 0)).toBe(255);
    expect(at(8, 16)).toBe(255);
  });
  it('repeats every cell when the grid is not turned', () => {
    const out = reds(halftone(flat(32, 128), 32, { cell: 8 }));
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) expect(out[(y + 8) * 32 + x + 16]).toBe(out[y * 32 + x]);
  });
  it('moves the dots when the grid is turned but keeps about the same coverage', () => {
    const straight = halftone(flat(64, 128), 64, { angle: 0 });
    const turned = halftone(flat(64, 128), 64, { angle: 45 });
    expect(Array.from(turned)).not.toEqual(Array.from(straight));
    expect(Math.abs(inkShare(turned) - inkShare(straight))).toBeLessThan(0.08);
  });
  it('uses the chosen ink and paper and keeps alpha', () => {
    const out = halftone(flat(16, 0, 90), 16, { ink: [10, 20, 30], paper: [200, 210, 220] });
    expect(Array.from(out.slice(0, 4))).toEqual([200, 210, 220, 90]);
    const solid = halftone(flat(16, 0), 16, { ink: [10, 20, 30], paper: [200, 210, 220] });
    expect(Array.from(solid.slice(0, 4))).toEqual([10, 20, 30, 255]);
  });
});

import { describe, expect, it } from 'vitest';
import { DEFAULT_NOISE, baseCells, baseForBlend, cleanNoise, contrastGain, lattice, noiseField, renderNoise, sampleLattice, tileOptions, type NoiseOptions } from './noise';

const options = (o: Partial<NoiseOptions> = {}): NoiseOptions => ({ kind: 'uniform', size: 128, colour: false, intensity: 100, scale: 1, contrast: 0, octaves: 4, seed: 1, base: 'mid', ...o });
const mean = (values: ArrayLike<number>) => Array.from(values).reduce((a, b) => a + b, 0) / values.length;

describe('settings', () => {
  it('picks the neutral grey for each blend mode', () => {
    expect(baseForBlend('OVERLAY')).toBe('mid');
    expect(baseForBlend('SOFT_LIGHT')).toBe('mid');
    expect(baseForBlend('MULTIPLY')).toBe('light');
    expect(baseForBlend('SCREEN')).toBe('dark');
  });
  it('maps contrast to a gain', () => {
    expect(contrastGain(0)).toBeCloseTo(1, 9);
    expect(contrastGain(-100)).toBeCloseTo(0, 9);
    expect(contrastGain(50)).toBeCloseTo(2.41421356, 6);
    expect(Number.isFinite(contrastGain(100))).toBe(true);
  });
  it('sizes the grid from the scale', () => {
    expect(baseCells({ kind: 'uniform', size: 256, scale: 1 })).toBe(256);
    expect(baseCells({ kind: 'gaussian', size: 256, scale: 4 })).toBe(64);
    expect(baseCells({ kind: 'clouds', size: 256, scale: 4 })).toBe(4);
    expect(baseCells({ kind: 'clouds', size: 128, scale: 16 })).toBe(2);
    expect(baseCells({ kind: 'uniform', size: 128, scale: 16 })).toBe(8);
  });
});

describe('lattice', () => {
  it('is the same for the same seed and different for another', () => {
    expect(Array.from(lattice(8, 0, 5, false))).toEqual(Array.from(lattice(8, 0, 5, false)));
    expect(Array.from(lattice(8, 0, 5, false))).not.toEqual(Array.from(lattice(8, 0, 6, false)));
    expect(Array.from(lattice(8, 0, 5, false))).not.toEqual(Array.from(lattice(8, 1, 5, false)));
  });
  it('spreads uniform values evenly and crowds gaussian values around the middle', () => {
    const flat = lattice(64, 0, 3, false);
    const bell = lattice(64, 0, 3, true);
    expect(Math.abs(mean(flat) - 0.5)).toBeLessThan(0.02);
    expect(Math.abs(mean(bell) - 0.5)).toBeLessThan(0.02);
    const share = (values: Float32Array) => Array.from(values).filter((v) => v > 0.3 && v < 0.7).length / values.length;
    expect(share(flat)).toBeGreaterThan(0.35);
    expect(share(flat)).toBeLessThan(0.45);
    expect(share(bell)).toBeGreaterThan(0.62);
    expect(share(bell)).toBeLessThan(0.74);
  });
});

describe('sampleLattice', () => {
  const grid = Float32Array.from([0, 1, 0.5, 0.25]); // 2 by 2: top row 0, 1; bottom row 0.5, 0.25
  it('returns the cell value on a cell and blends in between', () => {
    expect(sampleLattice(grid, 2, 0, 0, false)).toBe(0);
    expect(sampleLattice(grid, 2, 1, 0, false)).toBe(1);
    expect(sampleLattice(grid, 2, 0.5, 0, false)).toBe(0.5);
    expect(sampleLattice(grid, 2, 0, 0.5, false)).toBe(0.25);
    expect(sampleLattice(grid, 2, 0.25, 0, true)).toBeCloseTo(0.15625, 9);
  });
  it('wraps around in both directions', () => {
    expect(sampleLattice(grid, 2, 1.5, 0, false)).toBe(0.5); // halfway from 1 back to 0
    for (const [u, v] of [[0.3, 0.7], [1.9, 0.1], [0, 1.99]]) {
      expect(sampleLattice(grid, 2, u + 2, v, true)).toBeCloseTo(sampleLattice(grid, 2, u, v, true), 9);
      expect(sampleLattice(grid, 2, u, v - 2, true)).toBeCloseTo(sampleLattice(grid, 2, u, v, true), 9);
    }
  });
});

describe('clouds', () => {
  const size = 128;
  const field = noiseField(options({ kind: 'clouds', scale: 2, octaves: 3 }), 0);
  const at = (x: number, y: number) => field[y * size + x];

  it('is smooth: neighbours differ by little', () => {
    let largest = 0;
    for (let y = 0; y < size; y++) for (let x = 1; x < size; x++) largest = Math.max(largest, Math.abs(at(x, y) - at(x - 1, y)));
    expect(largest).toBeLessThan(0.12);
    expect(largest).toBeGreaterThan(0);
  });
  it('continues from the last column into the first, and from the last row into the first', () => {
    let inside = 0;
    let acrossX = 0;
    let acrossY = 0;
    for (let y = 0; y < size; y++) {
      for (let x = 1; x < size; x++) inside = Math.max(inside, Math.abs(at(x, y) - at(x - 1, y)));
      acrossX = Math.max(acrossX, Math.abs(at(0, y) - at(size - 1, y)));
    }
    for (let x = 0; x < size; x++) acrossY = Math.max(acrossY, Math.abs(at(x, 0) - at(x, size - 1)));
    expect(acrossX).toBeLessThanOrEqual(inside);
    expect(acrossY).toBeLessThanOrEqual(inside * 1.25);
    expect(acrossX).toBeLessThan(0.12);
  });
  it('has large shapes: values a few pixels apart stay close, values far apart do not', () => {
    const smooth = noiseField(options({ kind: 'clouds', scale: 2, octaves: 1 }), 0);
    let near = 0;
    let far = 0;
    for (let i = 0; i < size * (size - 64); i++) {
      near += Math.abs(smooth[i] - smooth[i + 2]);
      far += Math.abs(smooth[i] - smooth[i + 64 * size]);
    }
    expect(near).toBeLessThan(far / 4);
  });
  it('adds finer detail with more octaves', () => {
    const rough = (octaves: number) => {
      const f = noiseField(options({ kind: 'clouds', scale: 4, octaves }), 0);
      let sum = 0;
      for (let i = 1; i < f.length; i++) sum += Math.abs(f[i] - f[i - 1]);
      return sum;
    };
    expect(rough(4)).toBeGreaterThan(rough(1) * 1.5);
  });
});

describe('renderNoise', () => {
  it('is opaque and the right size', () => {
    const tile = renderNoise(options({ size: 128 }));
    expect(tile.length).toBe(128 * 128 * 4);
    for (let i = 3; i < tile.length; i += 4) expect(tile[i]).toBe(255);
  });
  it('repeats for a seed and changes with it', () => {
    expect(Array.from(renderNoise(options({ seed: 9 })))).toEqual(Array.from(renderNoise(options({ seed: 9 }))));
    expect(Array.from(renderNoise(options({ seed: 9 })))).not.toEqual(Array.from(renderNoise(options({ seed: 10 }))));
  });
  it('is grey when mono and differs per channel in colour', () => {
    const mono = renderNoise(options());
    for (let i = 0; i < mono.length; i += 4) expect(mono[i] === mono[i + 1] && mono[i] === mono[i + 2]).toBe(true);
    const colour = renderNoise(options({ colour: true }));
    let different = 0;
    for (let i = 0; i < colour.length; i += 4) if (colour[i] !== colour[i + 1]) different++;
    expect(different).toBeGreaterThan(colour.length / 4 / 2);
  });
  it('centres on the grey that the blend mode ignores', () => {
    const reds = (tile: Uint8ClampedArray) => Array.from(tile).filter((_v, i) => i % 4 === 0);
    expect(reds(renderNoise(options({ intensity: 0, base: 'mid' }))).every((v) => v === 128)).toBe(true);
    expect(reds(renderNoise(options({ intensity: 0, base: 'light' }))).every((v) => v === 255)).toBe(true);
    expect(reds(renderNoise(options({ intensity: 0, base: 'dark' }))).every((v) => v === 0)).toBe(true);
    expect(Math.abs(mean(reds(renderNoise(options({ base: 'mid' })))) - 127.5)).toBeLessThan(3);
    const light = reds(renderNoise(options({ intensity: 40, base: 'light' })));
    expect(Math.min(...light)).toBeGreaterThanOrEqual(153);
    expect(Math.max(...light)).toBe(255);
    const dark = reds(renderNoise(options({ intensity: 40, base: 'dark' })));
    expect(Math.max(...dark)).toBeLessThanOrEqual(102);
    expect(Math.min(...dark)).toBe(0);
  });
  it('keeps within the intensity around mid grey', () => {
    const tile = renderNoise(options({ intensity: 20 }));
    const reds = Array.from(tile).filter((_v, i) => i % 4 === 0);
    expect(Math.min(...reds)).toBeGreaterThanOrEqual(102);
    expect(Math.max(...reds)).toBeLessThanOrEqual(153);
  });
  it('pushes values apart with contrast', () => {
    const spread = (contrast: number) => {
      const reds = Array.from(renderNoise(options({ kind: 'gaussian', contrast }))).filter((_v, i) => i % 4 === 0);
      const m = mean(reds);
      return Math.sqrt(mean(reds.map((v) => (v - m) * (v - m))));
    };
    expect(spread(60)).toBeGreaterThan(spread(0) * 1.3);
    expect(spread(-60)).toBeLessThan(spread(0) * 0.7);
  });
  it('makes grain coarser with scale and still wraps', () => {
    const size = 128;
    const tile = renderNoise(options({ scale: 8 }));
    const at = (x: number, y: number) => tile[(y * size + x) * 4];
    let inside = 0;
    let across = 0;
    for (let y = 0; y < size; y++) {
      for (let x = 1; x < size; x++) inside = Math.max(inside, Math.abs(at(x, y) - at(x - 1, y)));
      across = Math.max(across, Math.abs(at(0, y) - at(size - 1, y)));
    }
    expect(inside).toBeLessThan(40);
    expect(across).toBeLessThanOrEqual(inside);
  });
});

describe('panel settings', () => {
  it('falls back to the defaults', () => {
    expect(cleanNoise(null)).toEqual(DEFAULT_NOISE);
    expect(cleanNoise(DEFAULT_NOISE)).toEqual(DEFAULT_NOISE);
  });
  it('holds stored values inside their ranges', () => {
    expect(cleanNoise({ kind: 'perlin', size: 300, colour: 1, intensity: 140, scale: 0, contrast: -500, octaves: 9, seed: 12.6, blend: 'DARKEN', opacity: '5', mode: 'fill', density: 2 })).toEqual({
      kind: 'gaussian',
      size: 256,
      colour: false,
      intensity: 100,
      scale: 1,
      contrast: -100,
      octaves: 6,
      seed: 13,
      blend: 'OVERLAY',
      opacity: 40,
      mode: 'fill',
      density: 2,
    });
  });
  it('builds tile options with the grey the blend mode ignores', () => {
    expect(tileOptions({ ...DEFAULT_NOISE, blend: 'MULTIPLY', kind: 'clouds', size: 512, seed: 7 })).toEqual({ kind: 'clouds', size: 512, colour: false, intensity: 60, scale: 1, contrast: 0, octaves: 4, seed: 7, base: 'light' });
    expect(tileOptions({ ...DEFAULT_NOISE, blend: 'SCREEN' }).base).toBe('dark');
    expect(tileOptions(DEFAULT_NOISE).base).toBe('mid');
  });
});

import { describe, expect, it } from 'vitest';
import { bayerMatrix, createDitherPass, ditherColours, isRamp, nearestLevel, type DitherOptions } from './dither';
import { runPass } from './pass';

function flat(width: number, height: number, rgb: number[]): Uint8ClampedArray {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < data.length; i += 4) data.set([rgb[0], rgb[1], rgb[2], 255], i);
  return data;
}

function dither(data: Uint8ClampedArray, width: number, height: number, options: Partial<DitherOptions>): Uint8ClampedArray {
  const out = data.slice();
  runPass(createDitherPass(out, width, height, { method: 'floyd', mono: true, levels: 2, cell: 1, ...options }));
  return out;
}

const reds = (data: Uint8ClampedArray) => Array.from(data).filter((_v, i) => i % 4 === 0);
const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;

describe('bayerMatrix', () => {
  it('builds the standard maps', () => {
    expect(bayerMatrix(2)).toEqual([0, 2, 3, 1]);
    expect(bayerMatrix(4)).toEqual([0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5]);
  });
  it('uses every threshold once in the 8 by 8 map', () => {
    const m = bayerMatrix(8);
    expect(m.length).toBe(64);
    expect(m.slice().sort((a, b) => a - b)).toEqual(Array.from({ length: 64 }, (_v, i) => i));
    expect(m.slice(0, 4)).toEqual([0, 32, 8, 40]);
  });
});

describe('nearestLevel', () => {
  it('snaps to evenly spaced steps', () => {
    expect(nearestLevel(100, 2)).toBe(0);
    expect(nearestLevel(128, 2)).toBe(255);
    expect(nearestLevel(100, 4)).toBe(85);
    expect(nearestLevel(140, 3)).toBe(128);
    expect(nearestLevel(-40, 3)).toBe(0);
    expect(nearestLevel(999, 3)).toBe(255);
  });
  it('counts the colours a setting allows', () => {
    expect(ditherColours(true, 2)).toBe(2);
    expect(ditherColours(false, 2)).toBe(8);
    expect(ditherColours(false, 4)).toBe(64);
  });
});

describe('ordered dither', () => {
  it('turns mid grey into exactly half black and half white with the 4 by 4 map', () => {
    const out = reds(dither(flat(4, 4, [128, 128, 128]), 4, 4, { method: 'bayer4' }));
    expect(out.filter((v) => v === 255).length).toBe(8);
    expect(out.filter((v) => v === 0).length).toBe(8);
    expect(out.slice(0, 4)).toEqual([0, 255, 0, 255]);
  });
  it('gives a darker grey fewer white dots', () => {
    const out = reds(dither(flat(8, 8, [64, 64, 64]), 8, 8, { method: 'bayer8' }));
    expect(out.filter((v) => v === 255).length).toBe(16);
  });
  it('leaves black and white alone', () => {
    expect(reds(dither(flat(4, 4, [0, 0, 0]), 4, 4, { method: 'bayer4' })).every((v) => v === 0)).toBe(true);
    expect(reds(dither(flat(4, 4, [255, 255, 255]), 4, 4, { method: 'bayer4' })).every((v) => v === 255)).toBe(true);
  });
  it('repeats the pattern every map width', () => {
    const out = reds(dither(flat(8, 4, [90, 90, 90]), 8, 4, { method: 'bayer4' }));
    for (let y = 0; y < 4; y++) expect(out.slice(y * 8, y * 8 + 4)).toEqual(out.slice(y * 8 + 4, y * 8 + 8));
  });
});

describe('Floyd–Steinberg', () => {
  it('uses only the allowed levels and keeps the average tone', () => {
    const out = reds(dither(flat(16, 16, [128, 128, 128]), 16, 16, { method: 'floyd' }));
    expect(out.every((v) => v === 0 || v === 255)).toBe(true);
    expect(Math.abs(mean(out) - 128)).toBeLessThan(8);
    const light = reds(dither(flat(16, 16, [200, 200, 200]), 16, 16, { method: 'floyd' }));
    expect(Math.abs(mean(light) - 200)).toBeLessThan(8);
  });
  it('passes the error to the right: 100, 100 becomes 0 then 255', () => {
    // First pixel rounds down to 0 and hands 7/16 of its error (43.75) to the next, which then rounds up.
    expect(reds(dither(flat(2, 1, [100, 100, 100]), 2, 1, { method: 'floyd' }))).toEqual([0, 255]);
  });
  it('dithers each channel on its own in colour', () => {
    const out = dither(flat(8, 8, [255, 128, 0]), 8, 8, { method: 'floyd', mono: false });
    const values = Array.from(out);
    expect(values.filter((_v, i) => i % 4 === 0).every((v) => v === 255)).toBe(true);
    expect(values.filter((_v, i) => i % 4 === 2).every((v) => v === 0)).toBe(true);
    const greens = values.filter((_v, i) => i % 4 === 1);
    expect(greens.every((v) => v === 0 || v === 255)).toBe(true);
    expect(Math.abs(mean(greens) - 128)).toBeLessThan(12);
  });
  it('offers more tones with more levels', () => {
    const out = reds(dither(flat(16, 16, [100, 100, 100]), 16, 16, { method: 'floyd', levels: 4 }));
    expect(out.every((v) => v === 85 || v === 170)).toBe(true);
  });
});

describe('Atkinson', () => {
  it('leaves near-black and near-white clean where Floyd–Steinberg speckles them', () => {
    const tones = (value: number, method: 'floyd' | 'atkinson') => new Set(reds(dither(flat(32, 32, [value, value, value]), 32, 32, { method }))).size;
    expect([tones(20, 'floyd'), tones(20, 'atkinson')]).toEqual([2, 1]);
    expect([tones(236, 'floyd'), tones(236, 'atkinson')]).toEqual([2, 1]);
  });
  it('still draws middle greys as an even mix', () => {
    const out = reds(dither(flat(32, 32, [128, 128, 128]), 32, 32, { method: 'atkinson' }));
    expect(out.every((v) => v === 0 || v === 255)).toBe(true);
    expect(Math.abs(mean(out) - 128)).toBeLessThan(12);
  });
  it('reaches two rows down', () => {
    // One pixel wide, so error only travels straight down: 100 rounds to 0 and hands an eighth to each of the next two.
    // The third row then has 100 + 12.5 + 14.06 = 126.6, still black, and the fourth 100 + 14.06 + 15.82 = 129.9, white.
    expect(reds(dither(flat(1, 4, [100, 100, 100]), 1, 4, { method: 'atkinson' }))).toEqual([0, 0, 0, 255]);
  });
});

describe('dot size', () => {
  it('fills whole cells with one tone', () => {
    const out = reds(dither(flat(8, 8, [128, 128, 128]), 8, 8, { method: 'bayer4', cell: 2 }));
    for (let y = 0; y < 8; y += 2) {
      for (let x = 0; x < 8; x += 2) {
        const v = out[y * 8 + x];
        expect([out[y * 8 + x + 1], out[(y + 1) * 8 + x], out[(y + 1) * 8 + x + 1]]).toEqual([v, v, v]);
      }
    }
    expect(out.filter((v) => v === 255).length).toBe(32);
  });
  it('keeps alpha', () => {
    const data = flat(2, 2, [128, 128, 128]);
    data[3] = 10;
    expect(dither(data, 2, 2, {})[3]).toBe(10);
  });
});

describe('the other methods', () => {
  it.each(['stucki', 'jarvis', 'sierra', 'burkes', 'blue', 'cluster', 'bayer4', 'bayer8'] as const)('%s uses black and white only and keeps the tone', (method) => {
    for (const tone of [60, 128, 200]) {
      const out = reds(dither(flat(64, 64, [tone, tone, tone]), 64, 64, { method }));
      expect(out.every((v) => v === 0 || v === 255)).toBe(true);
      expect(Math.abs(mean(out) - tone), String(tone)).toBeLessThan(8);
    }
  });
  it('grows clustered dots from their middles: neighbours agree far more often than in blue noise', () => {
    const agree = (method: DitherOptions['method']) => {
      const out = reds(dither(flat(64, 64, [128, 128, 128]), 64, 64, { method }));
      return out.filter((v, i) => i % 64 < 63 && v === out[i + 1]).length / out.length;
    };
    expect(agree('cluster')).toBeGreaterThan(agree('blue') + 0.3);
  });
  it('uses only the colours of a palette, and mixes them to the tone in between', () => {
    const palette = [[20, 20, 40], [240, 200, 120], [200, 60, 40]];
    const allowed = palette.map((c) => c.join());
    for (const method of ['floyd', 'jarvis', 'blue', 'bayer8'] as const) {
      const out = dither(flat(48, 48, [130, 110, 80]), 48, 48, { method, palette });
      const used = new Set<string>();
      for (let i = 0; i < out.length; i += 4) used.add([out[i], out[i + 1], out[i + 2]].join());
      expect(used.size, method).toBeGreaterThan(1);
      for (const colour of used) expect(allowed).toContain(colour);
    }
  });
  it('lays tones along a palette of one hue, so white and black meet its ends and greys mix', () => {
    const greens = [[15, 56, 15], [48, 98, 48], [139, 172, 15], [155, 188, 15]];
    expect(isRamp(greens)).toBe(true);
    expect(isRamp([[20, 20, 40], [240, 200, 120]])).toBe(true);
    expect(isRamp([[0, 0, 0], [85, 255, 255], [255, 85, 255], [255, 255, 255]])).toBe(false);
    const used = (tone: number) => {
      const out = dither(flat(16, 16, [tone, tone, tone]), 16, 16, { method: 'bayer4', palette: greens });
      const found = new Set<string>();
      for (let i = 0; i < out.length; i += 4) found.add([out[i], out[i + 1], out[i + 2]].join());
      return Array.from(found).sort();
    };
    expect(used(0)).toEqual(['15,56,15']);
    expect(used(255)).toEqual(['155,188,15']);
    expect(used(212)).toEqual(['139,172,15', '155,188,15']);
    expect(used(128)).toEqual(['139,172,15', '48,98,48']);
  });
});

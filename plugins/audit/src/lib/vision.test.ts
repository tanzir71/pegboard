import { describe, expect, it } from 'vitest';
import { hexToRgb, simulateVision, type VisionType } from '@ofp/shared';
import { COLOUR_SIMS, LOW_SIMS, SIMULATIONS, captionSize, fitExport, freeSpotRight, placeGrid, simInfo, simLabel, simMatrix, simulateColor, simulatePixels, slices, strengthOf, visionMatrix, type ColourSim } from './vision';

const TYPES: VisionType[] = ['protanopia', 'deuteranopia', 'tritanopia', 'achromatopsia'];
const SAMPLES = ['#000000', '#FFFFFF', '#FF0000', '#00FF00', '#0000FF', '#6A4366', '#EBCE87', '#2E7A5A', '#B8434F', '#4A6290', '#0A0C10', '#F1F3F5', '#808080', '#FF00FF', '#12181F'];

describe('visionMatrix', () => {
  it('recovers the published matrices, negative terms included', () => {
    const expected: Record<string, number[]> = {
      protanopia: [0.11238, 0.88762, 0, 0.11238, 0.88762, 0, 0.00401, -0.00401, 1],
      deuteranopia: [0.29275, 0.70725, 0, 0.29275, 0.70725, 0, -0.02234, 0.02234, 1],
      tritanopia: [1.01277, 0.13548, -0.14826, -0.01243, 0.86812, 0.14431, 0.07589, 0.805, 0.11911],
      achromatopsia: [0.2126, 0.7152, 0.0722, 0.2126, 0.7152, 0.0722, 0.2126, 0.7152, 0.0722],
    };
    for (const type of TYPES) {
      const m = visionMatrix(type);
      expect(m).toHaveLength(9);
      m.forEach((v, i) => expect(v, `${type}[${i}]`).toBeCloseTo(expected[type][i], 6));
    }
  });
});

describe('simulatePixels', () => {
  it('matches simulateVision to within one 8-bit step', () => {
    // Tritanopia uses the full two-sided projection here, so only its red and yellow side is the shared one.
    for (const type of TYPES.filter((t) => t !== 'tritanopia')) {
      for (const hex of SAMPLES) {
        const c = hexToRgb(hex)!;
        const slow = simulateVision(c, type);
        const fast = simulateColor(c, type);
        for (const ch of ['r', 'g', 'b'] as const) {
          expect(Math.abs(Math.round(slow[ch] * 255) - Math.round(fast[ch] * 255)), `${type} ${hex} ${ch}`).toBeLessThanOrEqual(1);
        }
      }
    }
  });

  it('turns pure red dark and yellowish for protanopia', () => {
    const px = new Uint8ClampedArray([255, 0, 0, 255]);
    simulatePixels(px, px, 'protanopia', 0, 1);
    // Linear red 1 maps to (0.11238, 0.11238, 0.00401); back through the sRGB curve that is 94, 94, 13.
    expect(Array.from(px)).toEqual([94, 94, 13, 255]);
  });

  it('leaves greys alone and makes achromatopsia grey', () => {
    for (const type of TYPES) {
      const grey = new Uint8ClampedArray([128, 128, 128, 255]);
      simulatePixels(grey, grey, type, 0, 1);
      for (let i = 0; i < 3; i++) expect(Math.abs(grey[i] - 128), type).toBeLessThanOrEqual(1);
    }
    const px = new Uint8ClampedArray([106, 67, 102, 255]);
    simulatePixels(px, px, 'achromatopsia', 0, 1);
    expect(px[0]).toBe(px[1]);
    expect(px[1]).toBe(px[2]);
    expect(px[0]).toBe(80);
  });

  it('copies alpha and only touches the asked range', () => {
    const src = new Uint8ClampedArray([255, 0, 0, 10, 255, 0, 0, 20, 255, 0, 0, 30]);
    const out = new Uint8ClampedArray(12);
    simulatePixels(src, out, 'deuteranopia', 1, 2);
    expect(Array.from(out.slice(0, 4))).toEqual([0, 0, 0, 0]);
    expect(out[7]).toBe(20);
    expect(out[4]).toBeGreaterThan(0);
    expect(Array.from(out.slice(8))).toEqual([0, 0, 0, 0]);
    expect(Array.from(src)).toEqual([255, 0, 0, 10, 255, 0, 0, 20, 255, 0, 0, 30]);
  });

  it('stops at the end of the buffer', () => {
    const px = new Uint8ClampedArray([0, 0, 255, 255]);
    expect(() => simulatePixels(px, px, 'tritanopia', 0, 50)).not.toThrow();
    expect(px[3]).toBe(255);
  });
});

describe('tritanopia', () => {
  it('uses the shared matrix on one side of the greys and the second Brettel matrix on the other', () => {
    const near = (a: { r: number; g: number; b: number }, b: { r: number; g: number; b: number }) => Math.max(Math.abs(a.r - b.r), Math.abs(a.g - b.g), Math.abs(a.b - b.b)) * 255;
    const red = hexToRgb('#D92D20')!;
    expect(near(simulateColor(red, 'tritanopia'), simulateVision(red, 'tritanopia'))).toBeLessThanOrEqual(1);
    const blue = hexToRgb('#0000FF')!;
    expect(near(simulateColor(blue, 'tritanopia'), simulateVision(blue, 'tritanopia'))).toBeGreaterThan(20);
    // Linear blue 1 lands on (0, 0.1232, 0.24796): 0, 98, 136 through the sRGB curve.
    const px = new Uint8ClampedArray([0, 0, 255, 255]);
    simulatePixels(px, px, 'tritanopia', 0, 1);
    expect(Array.from(px)).toEqual([0, 98, 136, 255]);
  });
});

describe('partial forms', () => {
  const PARTIAL: ColourSim[] = ['protanomaly', 'deuteranomaly', 'tritanomaly', 'achromatomaly'];

  it('keeps greys grey at every strength: each row of each matrix adds up to 1', () => {
    for (const type of PARTIAL) {
      for (let s = 0; s <= 20; s++) {
        const m = simMatrix(type, s / 20);
        for (let row = 0; row < 3; row++) expect(m[row * 3] + m[row * 3 + 1] + m[row * 3 + 2], `${type} ${s}`).toBeCloseTo(1, 5);
      }
    }
  });

  it('uses the published table at its own steps and interpolates between them', () => {
    expect(simMatrix('deuteranomaly', 0.6)[0]).toBeCloseTo(0.498864, 6);
    expect(simMatrix('protanomaly', 1)).toEqual([0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998]);
    expect(simMatrix('tritanomaly', 0.55)[7]).toBeCloseTo((0.248708 + 0.317922) / 2, 6);
    expect(simMatrix('deuteranomaly', 0)).toEqual([1, 0, 0, 0, 1, 0, 0, 0, 1]);
    expect(simMatrix('deuteranomaly', 0.05)[0]).toBeCloseTo((1 + 0.866435) / 2, 6);
  });

  it('moves a colour further as the strength goes up', () => {
    const green = hexToRgb('#16A34A')!;
    const shift = (s: number) => {
      const c = simulateColor(green, 'deuteranomaly', s);
      return Math.abs(c.r - green.r) + Math.abs(c.g - green.g) + Math.abs(c.b - green.b);
    };
    expect(shift(0)).toBeLessThan(0.01);
    expect(shift(0.3)).toBeGreaterThan(shift(0.1));
    expect(shift(0.9)).toBeGreaterThan(shift(0.3));
  });

  it('fades achromatomaly halfway to grey', () => {
    const m = simMatrix('achromatomaly', 0.5);
    expect(m[0]).toBeCloseTo((1 + 0.2126) / 2, 4);
    expect(m[1]).toBeCloseTo(0.7152 / 2, 4);
  });
});

describe('slices', () => {
  it('covers every pixel once', () => {
    expect(slices(10, 4)).toEqual([
      [0, 4],
      [4, 8],
      [8, 10],
    ]);
    expect(slices(0, 4)).toEqual([]);
    expect(slices(3, 0)).toEqual([
      [0, 1],
      [1, 2],
      [2, 3],
    ]);
  });
});

describe('fitExport', () => {
  it('uses the base scale for small frames', () => {
    expect(fitExport(300, 200)).toEqual({ scale: 2, width: 600, height: 400 });
  });

  it('caps the longer side at 2048', () => {
    expect(fitExport(1440, 900)).toEqual({ scale: 2048 / 1440, width: 2048, height: 1280 });
    const tall = fitExport(100, 5000);
    expect(tall.width).toBe(40);
    expect(tall.height).toBe(2000);
    expect(tall.scale).toBeCloseTo(0.4, 5);
  });

  it('never passes the cap or drops to zero', () => {
    for (const [w, h] of [[4096, 4096], [1, 9000], [9000, 1], [2049, 2047], [0.2, 0.2], [375, 812]]) {
      const fit = fitExport(w, h);
      expect(fit.width).toBeLessThanOrEqual(2048);
      expect(fit.height).toBeLessThanOrEqual(2048);
      expect(fit.width).toBeGreaterThanOrEqual(1);
      expect(fit.height).toBeGreaterThanOrEqual(1);
    }
  });
});

describe('freeSpotRight', () => {
  const origin = { x: 0, y: 0, width: 400, height: 300 };
  const size = { width: 1000, height: 300 };

  it('sits one gap to the right when nothing is there', () => {
    expect(freeSpotRight(origin, size, [origin], 80)).toEqual({ x: 480, y: 0 });
  });

  it('hops past frames that are in the way', () => {
    const next = { x: 500, y: 0, width: 400, height: 300 };
    const after = { x: 1000, y: 100, width: 400, height: 300 };
    expect(freeSpotRight(origin, size, [origin, next, after], 80)).toEqual({ x: 1480, y: 0 });
  });

  it('ignores frames above or below the strip', () => {
    const below = { x: 500, y: 400, width: 400, height: 300 };
    expect(freeSpotRight(origin, size, [origin, below], 80)).toEqual({ x: 480, y: 0 });
  });
});

describe('placeGrid', () => {
  it('fills rows of four and leaves room for the captions', () => {
    const one = placeGrid(1, { width: 300, height: 200 }, 40, 20);
    expect(one).toEqual({ spots: [{ x: 0, y: 0 }], width: 300, height: 220 });
    const six = placeGrid(6, { width: 300, height: 200 }, 40, 20);
    expect(six.spots[3]).toEqual({ x: 1020, y: 0 });
    expect(six.spots[4]).toEqual({ x: 0, y: 260 });
    expect(six.width).toBe(1320);
    expect(six.height).toBe(480);
  });
});

describe('labels', () => {
  it('lists eight kinds of colour vision and eight of low vision, each with its own name', () => {
    expect(COLOUR_SIMS.map((v) => v.value)).toEqual(['protanopia', 'deuteranopia', 'tritanopia', 'achromatopsia', 'protanomaly', 'deuteranomaly', 'tritanomaly', 'achromatomaly']);
    expect(LOW_SIMS).toHaveLength(8);
    expect(simInfo('tritanopia').name).toBe('Tritanopia');
    expect(new Set(SIMULATIONS.map((v) => v.short)).size).toBe(16);
  });

  it('puts the strength in the caption only where there is one', () => {
    expect(simLabel('deuteranopia', 100)).toBe('Deuteranopia');
    expect(simLabel('deuteranomaly', 60)).toBe('Deuteranomaly, 60%');
  });

  it('keeps a saved strength and ignores one that makes no sense', () => {
    expect(strengthOf('protanomaly', { protanomaly: 35 })).toBe(35);
    expect(strengthOf('protanomaly', { protanomaly: 900 })).toBe(60);
    expect(strengthOf('blur', null)).toBe(40);
    expect(strengthOf('protanopia', { protanopia: 20 })).toBe(100);
  });

  it('scales the caption with the frame', () => {
    expect(captionSize(375)).toBe(12);
    expect(captionSize(1440)).toBe(32);
    expect(captionSize(800)).toBe(20);
  });
});

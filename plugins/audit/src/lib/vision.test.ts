import { describe, expect, it } from 'vitest';
import { hexToRgb, simulateVision, type VisionType } from '@ofp/shared';
import { VISION_TYPES, captionSize, fitExport, freeSpotRight, simulateColor, simulatePixels, slices, visionInfo, visionMatrix } from './vision';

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
    for (const type of TYPES) {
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

describe('labels', () => {
  it('describes the four simulations', () => {
    expect(VISION_TYPES.map((v) => v.value)).toEqual(TYPES);
    expect(visionInfo('tritanopia').name).toBe('Tritanopia');
    expect(new Set(VISION_TYPES.map((v) => v.short)).size).toBe(4);
  });

  it('scales the caption with the frame', () => {
    expect(captionSize(375)).toBe(12);
    expect(captionSize(1440)).toBe(32);
    expect(captionSize(800)).toBe(20);
  });
});

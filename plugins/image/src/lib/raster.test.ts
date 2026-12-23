import { describe, expect, it } from 'vitest';
import { asBytes, byteToLinear, centreCrop, fitWithin, hexToBytes, linearToByte, luma, rowsPerSlice, sniffMime } from './raster';

describe('sniffMime', () => {
  it('recognises the formats Figma stores', () => {
    expect(sniffMime(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe('image/png');
    expect(sniffMime(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg');
    expect(sniffMime(Uint8Array.from([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]))).toBe('image/gif');
    expect(sniffMime(Uint8Array.from([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]))).toBe('image/webp');
  });
  it('returns null for anything else', () => {
    expect(sniffMime(Uint8Array.from([1, 2, 3, 4, 5, 6, 7, 8]))).toBeNull();
    expect(sniffMime(new Uint8Array(0))).toBeNull();
  });
});

describe('asBytes', () => {
  it('passes a Uint8Array through untouched', () => {
    const bytes = Uint8Array.from([1, 2, 3]);
    expect(asBytes(bytes)).toBe(bytes);
  });
  it('reads a list of numbers and a JSON-shaped record', () => {
    expect(Array.from(asBytes([137, 80, 78]))).toEqual([137, 80, 78]);
    expect(Array.from(asBytes({ 0: 9, 1: 8, 2: 7 }))).toEqual([9, 8, 7]);
    expect(Array.from(asBytes(Uint8Array.from([4, 5]).buffer))).toEqual([4, 5]);
  });
  it('gives empty bytes for nothing', () => {
    expect(asBytes(null).length).toBe(0);
    expect(asBytes('x').length).toBe(0);
  });
});

describe('fitWithin', () => {
  it('shrinks the long side and keeps the proportions', () => {
    expect(fitWithin(3000, 2000, 1024)).toEqual({ width: 1024, height: 683, scale: 1024 / 3000 });
    expect(fitWithin(500, 4000, 1000)).toEqual({ width: 125, height: 1000, scale: 0.25 });
  });
  it('never enlarges', () => {
    expect(fitWithin(640, 480, 1024)).toEqual({ width: 640, height: 480, scale: 1 });
  });
  it('keeps at least one pixel', () => {
    expect(fitWithin(10000, 2, 100).height).toBe(1);
  });
});

describe('centreCrop', () => {
  it('centres the window', () => {
    expect(centreCrop(1000, 600, 400, 200)).toEqual({ x: 300, y: 200, width: 400, height: 200 });
  });
  it('uses the whole image when it is smaller than the window', () => {
    expect(centreCrop(100, 50, 400, 200)).toEqual({ x: 0, y: 0, width: 100, height: 50 });
  });
});

describe('colour helpers', () => {
  it('weighs green most in luma', () => {
    expect(luma(255, 255, 255)).toBeCloseTo(255, 5);
    expect(luma(0, 255, 0)).toBeCloseTo(182.376, 3);
    expect(luma(0, 0, 255)).toBeCloseTo(18.411, 3);
  });
  it('converts between sRGB bytes and linear light', () => {
    expect(byteToLinear(0)).toBe(0);
    expect(byteToLinear(255)).toBe(1);
    expect(byteToLinear(188)).toBeCloseTo(0.5029, 3);
    expect(Math.round(linearToByte(0.5))).toBe(188);
    expect(linearToByte(2)).toBe(255);
    expect(linearToByte(-1)).toBe(0);
    for (const v of [1, 17, 64, 128, 200, 254]) expect(Math.round(linearToByte(byteToLinear(v)))).toBe(v);
  });
  it('parses hex colours', () => {
    expect(hexToBytes('#6A4366')).toEqual([106, 67, 102]);
    expect(hexToBytes('fff')).toEqual([255, 255, 255]);
    expect(hexToBytes('nope')).toEqual([0, 0, 0]);
  });
});

describe('rowsPerSlice', () => {
  it('gives fewer rows for wider images and never zero', () => {
    expect(rowsPerSlice(1000, 100000)).toBe(100);
    expect(rowsPerSlice(4096, 100000)).toBe(24);
    expect(rowsPerSlice(500000, 100000)).toBe(1);
  });
});

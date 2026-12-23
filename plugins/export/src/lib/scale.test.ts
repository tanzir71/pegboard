import { describe, expect, it } from 'vitest';
import { EXPORT_LIMIT, MAX_SIDE, PLACE_LIMIT, capScale, containRect, exportSize, resolveScale, scaleLabel, scaleSuffix } from './scale';

describe('capScale', () => {
  it('leaves a scale alone when the export fits', () => {
    expect(capScale(1440, 900, 2)).toBe(2);
    expect(capScale(1024, 1024, 4)).toBe(4);
  });
  it('exports a long page at 3x without shrinking it', () => {
    expect(capScale(1440, 5000, 3)).toBe(3);
    expect(capScale(390, 8000, 2)).toBe(2);
  });
  it('lowers the scale when a side or the whole picture would be too large to open', () => {
    const tall = capScale(390, 12000, 2);
    expect(Math.round(12000 * tall)).toBeLessThanOrEqual(EXPORT_LIMIT.side);
    expect(12000 * tall).toBeGreaterThan(EXPORT_LIMIT.side - 2);
    const poster = capScale(6000, 8000, 2);
    expect(6000 * poster * 8000 * poster).toBeLessThanOrEqual(EXPORT_LIMIT.pixels);
    expect(poster).toBeGreaterThan(1.5);
  });
  it('keeps pictures that go back on the canvas within 4096 px', () => {
    const scale = capScale(1920, 1080, 4, PLACE_LIMIT);
    expect(scale).toBeCloseTo(2.1333, 4);
    expect(1920 * scale).toBeLessThanOrEqual(MAX_SIDE);
    expect(capScale(8192, 100, 1, PLACE_LIMIT)).toBe(0.5);
  });
  it('falls back to 1x for bad input', () => {
    expect(capScale(0, 0, 3)).toBe(1);
    expect(capScale(100, 100, 0)).toBe(1);
    expect(capScale(100, 100, -2)).toBe(1);
  });
  it('accepts another limit', () => {
    expect(capScale(1000, 500, 2, { side: 1000, pixels: Infinity })).toBe(1);
  });
});

describe('resolveScale', () => {
  it('applies a maximum width before the cap', () => {
    expect(resolveScale(1440, 900, 2, 1600)).toBeCloseTo(1600 / 1440, 6);
    expect(resolveScale(400, 300, 2, 1600)).toBe(2);
  });
  it('ignores a maximum width of zero', () => {
    expect(resolveScale(1440, 900, 2, 0)).toBe(2);
  });
  it('caps the height of a tall layer when it is given a limit', () => {
    expect(resolveScale(800, 10000, 2, 1600)).toBe(2);
    expect(10000 * resolveScale(800, 10000, 2, 1600, PLACE_LIMIT)).toBeLessThanOrEqual(MAX_SIDE);
  });
});

describe('sizes and labels', () => {
  it('rounds the export size and keeps at least one pixel', () => {
    expect(exportSize(1440, 900, 1.5)).toEqual({ width: 2160, height: 1350 });
    expect(exportSize(3, 0.2, 1)).toEqual({ width: 3, height: 1 });
  });
  it('writes scales the way file names use them', () => {
    expect(scaleLabel(2)).toBe('2x');
    expect(scaleLabel(1.5)).toBe('1.5x');
    expect(scaleLabel(0.6826)).toBe('0.68x');
    expect(scaleSuffix(1)).toBe('');
    expect(scaleSuffix(3)).toBe('@3x');
  });
});

describe('containRect', () => {
  it('centres a wide source in a square', () => {
    expect(containRect(200, 100, 512, 512)).toEqual({ x: 0, y: 128, width: 512, height: 256 });
  });
  it('centres a tall source in a wide box', () => {
    expect(containRect(100, 400, 800, 400)).toEqual({ x: 350, y: 0, width: 100, height: 400 });
  });
  it('fills the box when the source has no size', () => {
    expect(containRect(0, 0, 10, 20)).toEqual({ x: 0, y: 0, width: 10, height: 20 });
  });
});

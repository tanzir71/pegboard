import { describe, expect, it } from 'vitest';
import { MAX_SIDE, capScale, containRect, exportSize, resolveScale, scaleLabel, scaleSuffix } from './scale';

describe('capScale', () => {
  it('leaves a scale alone when the export fits', () => {
    expect(capScale(1440, 900, 2)).toBe(2);
    expect(capScale(1024, 1024, 4)).toBe(4);
  });
  it('lowers the scale so the long side stays within 4096 px', () => {
    const scale = capScale(1920, 1080, 4);
    expect(scale).toBeCloseTo(2.1333, 4);
    expect(1920 * scale).toBeLessThanOrEqual(MAX_SIDE);
    const tall = capScale(390, 6000, 2);
    expect(tall).toBeCloseTo(0.6826, 4);
    expect(Math.round(6000 * tall)).toBeLessThanOrEqual(MAX_SIDE);
  });
  it('goes below 1x for layers larger than the cap', () => {
    expect(capScale(8192, 100, 1)).toBe(0.5);
  });
  it('falls back to 1x for bad input', () => {
    expect(capScale(0, 0, 3)).toBe(1);
    expect(capScale(100, 100, 0)).toBe(1);
    expect(capScale(100, 100, -2)).toBe(1);
  });
  it('accepts another limit', () => {
    expect(capScale(1000, 500, 2, 1000)).toBe(1);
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
  it('still caps the height of a tall layer', () => {
    const scale = resolveScale(800, 10000, 2, 1600);
    expect(10000 * scale).toBeLessThanOrEqual(MAX_SIDE);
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

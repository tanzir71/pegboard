import { describe, expect, it } from 'vitest';
import { IDENTITY, applyToPoint, capSize, exportScale, invert, localTransform, multiply, translation, type Matrix } from './geometry';

const rotation = (degrees: number, tx = 0, ty = 0): Matrix => {
  const a = (degrees * Math.PI) / 180;
  return [
    [Math.cos(a), -Math.sin(a), tx],
    [Math.sin(a), Math.cos(a), ty],
  ];
};

const close = (a: Matrix, b: Matrix) => {
  for (let r = 0; r < 2; r++) for (let c = 0; c < 3; c++) expect(a[r][c]).toBeCloseTo(b[r][c], 9);
};

describe('multiply and invert', () => {
  it('applies the right-hand transform first', () => {
    const m = multiply(translation(10, 0), rotation(90));
    const p = applyToPoint(m, 1, 0);
    expect(p.x).toBeCloseTo(10, 9);
    expect(p.y).toBeCloseTo(1, 9);
  });
  it('undoes a transform', () => {
    const m = rotation(30, 120, -45);
    close(multiply(invert(m) as Matrix, m), IDENTITY);
    close(multiply(m, invert(m) as Matrix), IDENTITY);
  });
  it('refuses a flat transform', () => {
    expect(
      invert([
        [1, 2, 0],
        [2, 4, 0],
      ]),
    ).toBeNull();
  });
});

describe('localTransform', () => {
  it('is a plain offset inside an unrotated parent', () => {
    close(localTransform(translation(100, 50), translation(130, 90)), translation(30, 40));
  });
  it('lands on the wanted page position inside a rotated parent', () => {
    const container = rotation(45, 200, 100);
    const wanted = translation(260, 180);
    const local = localTransform(container, wanted);
    close(multiply(container, local), wanted);
    const origin = applyToPoint(multiply(container, local), 0, 0);
    expect(origin.x).toBeCloseTo(260, 9);
    expect(origin.y).toBeCloseTo(180, 9);
  });
});

describe('sizes', () => {
  it('caps the long side and keeps proportions', () => {
    expect(capSize(8192, 4096, 4096)).toEqual({ width: 4096, height: 2048 });
    expect(capSize(640, 400, 4096)).toEqual({ width: 640, height: 400 });
    expect(capSize(10000, 1, 100)).toEqual({ width: 100, height: 1 });
  });
  it('picks an export scale that keeps every side within the cap', () => {
    expect(exportScale(100, 50)).toBe(4);
    expect(exportScale(1024, 512)).toBe(2);
    expect(exportScale(4096, 1000)).toBe(0.5);
    expect(exportScale(0, 0)).toBe(1);
    expect(4096 * exportScale(4096, 1000)).toBeLessThanOrEqual(2048);
  });
});

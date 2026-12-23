import { describe, expect, it } from 'vitest';
import { MAX_TILT, applyMatrix, clampTilt, placeTilted, svgMatrix, tiltMatrix, tiltedBounds } from './tilt';

describe('tiltMatrix', () => {
  it('is the identity at zero', () => {
    expect(tiltMatrix(0)).toEqual([[1, 0, 0], [0, 1, 0]]);
  });
  it('turns the horizontal edges and keeps the vertical ones upright', () => {
    const m = tiltMatrix(30);
    expect(m[0][0]).toBeCloseTo(0.8660254, 6);
    expect(m[1][0]).toBeCloseTo(0.5, 6);
    expect(m[0][1]).toBe(0);
    expect(m[1][1]).toBe(1);
  });
  it('carries skew but no scale: both columns keep length 1', () => {
    for (const deg of [-30, -12.5, 7, 30]) {
      const m = tiltMatrix(deg);
      expect(Math.hypot(m[0][0], m[1][0])).toBeCloseTo(1, 10);
      expect(Math.hypot(m[0][1], m[1][1])).toBeCloseTo(1, 10);
      // Never mirrored or collapsed.
      expect(m[0][0] * m[1][1] - m[0][1] * m[1][0]).toBeGreaterThan(0.8);
    }
  });
  it('stays within the largest tilt', () => {
    expect(MAX_TILT).toBe(30);
    expect(clampTilt(90)).toBe(30);
    expect(clampTilt(-45)).toBe(-30);
    expect(clampTilt(NaN)).toBe(0);
    expect(tiltMatrix(90)).toEqual(tiltMatrix(30));
  });
});

describe('tiltedBounds', () => {
  it('narrows the box and makes it taller by the rise of the top edge', () => {
    const b = tiltedBounds(100, 200, 30);
    expect(b.width).toBeCloseTo(86.6025, 4);
    expect(b.height).toBeCloseTo(250, 6);
    expect(b.offsetY).toBe(0);
  });
  it('reports how far to move down when the right side rises', () => {
    const b = tiltedBounds(100, 200, -30);
    expect(b.height).toBeCloseTo(250, 6);
    expect(b.offsetY).toBeCloseTo(50, 6);
  });
  it('changes nothing at zero', () => {
    expect(tiltedBounds(388, 808, 0)).toEqual({ width: 388, height: 808, offsetY: 0 });
  });
});

describe('placeTilted', () => {
  it('lands every corner inside the tilted box at the asked position', () => {
    for (const deg of [-30, -10, 0, 15, 30]) {
      const m = placeTilted(100, 200, deg, 10, 20);
      const bounds = tiltedBounds(100, 200, deg);
      const corners = [applyMatrix(m, 0, 0), applyMatrix(m, 100, 0), applyMatrix(m, 0, 200), applyMatrix(m, 100, 200)];
      expect(Math.min(...corners.map((c) => c.x))).toBeCloseTo(10, 6);
      expect(Math.min(...corners.map((c) => c.y))).toBeCloseTo(20, 6);
      expect(Math.max(...corners.map((c) => c.x))).toBeCloseTo(10 + bounds.width, 6);
      expect(Math.max(...corners.map((c) => c.y))).toBeCloseTo(20 + bounds.height, 6);
    }
  });
  it('is a plain move when there is no tilt', () => {
    expect(placeTilted(100, 200, 0, 10, 20)).toEqual([[1, 0, 10], [0, 1, 20]]);
  });
});

describe('svgMatrix', () => {
  it('writes the matrix in SVG order', () => {
    expect(svgMatrix(tiltMatrix(30))).toBe('matrix(0.866 0.5 0 1 0 0)');
    expect(svgMatrix(placeTilted(100, 200, -30, 10, 20))).toBe('matrix(0.866 -0.5 0 1 10 70)');
    expect(svgMatrix(tiltMatrix(0))).toBe('matrix(1 0 0 1 0 0)');
  });
});

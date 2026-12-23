import { describe, expect, it } from 'vitest';
import { catmullRom, cleanHex, cubicPoint, distance, f, mapSpline, polylinePath, polylinePoint, splineBounds, splinePath } from './geometry';

const square = [
  { x: 0, y: 0 },
  { x: 10, y: 0 },
  { x: 10, y: 10 },
  { x: 0, y: 10 },
];

describe('catmullRom', () => {
  it('closes a loop with one curve per point', () => {
    const s = catmullRom(square, true);
    expect(s.start).toEqual({ x: 0, y: 0 });
    expect(s.curves).toHaveLength(4);
    expect(s.curves[3].to).toEqual({ x: 0, y: 0 });
  });

  it('places control points a sixth of the way along the neighbours', () => {
    const c = catmullRom(square, true).curves[0];
    expect(c.c1.x).toBeCloseTo(10 / 6, 6);
    expect(c.c1.y).toBeCloseTo(-10 / 6, 6);
    expect(c.c2.x).toBeCloseTo(10 - 10 / 6, 6);
    expect(c.c2.y).toBeCloseTo(-10 / 6, 6);
  });

  it('repeats the end points of an open spline', () => {
    const s = catmullRom([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 20, y: 0 }], false);
    expect(s.curves).toHaveLength(2);
    expect(s.curves[0].c1.x).toBeCloseTo(10 / 6, 10);
    expect(s.curves[0].c1.y).toBe(0);
    expect(s.curves[1].to).toEqual({ x: 20, y: 0 });
  });

  it('gives straight lines at zero tension', () => {
    const c = catmullRom(square, true, 0).curves[0];
    expect(c.c1).toEqual({ x: 0, y: 0 });
    expect(c.c2).toEqual({ x: 10, y: 0 });
  });

  it('returns nothing for no points', () => {
    expect(catmullRom([], true).curves).toEqual([]);
  });
});

describe('cubicPoint', () => {
  const from = { x: 0, y: 0 };
  const curve = { c1: { x: 0, y: 10 }, c2: { x: 10, y: 10 }, to: { x: 10, y: 0 } };
  it('starts and ends on the end points', () => {
    expect(cubicPoint(from, curve, 0)).toEqual({ x: 0, y: 0 });
    expect(cubicPoint(from, curve, 1)).toEqual({ x: 10, y: 0 });
  });
  it('finds the middle of the curve', () => {
    expect(cubicPoint(from, curve, 0.5)).toEqual({ x: 5, y: 7.5 });
  });
});

describe('paths', () => {
  it('writes spline paths with single spaces, as vectorPaths needs', () => {
    const d = splinePath(catmullRom(square, true), true);
    expect(d.startsWith('M 0 0 C 1.67 -1.67 8.33 -1.67 10 0 C')).toBe(true);
    expect(d.endsWith(' Z')).toBe(true);
    expect(/^[MCLZ0-9 .\-]+$/.test(d)).toBe(true);
    expect(d.includes('  ')).toBe(false);
  });

  it('writes polylines open or closed', () => {
    expect(polylinePath([0, 0, 10, 5], false)).toBe('M 0 0 L 10 5');
    expect(polylinePath([0, 0, 10, 5, 3.456, 7], true)).toBe('M 0 0 L 10 5 L 3.46 7 Z');
    expect(polylinePath([], true)).toBe('');
  });

  it('formats numbers without noise', () => {
    expect(f(1.005)).toBe('1');
    expect(f(-0.001)).toBe('0');
    expect(f(12.345)).toBe('12.35');
  });
});

describe('bounds and transforms', () => {
  it('boxes a curve that bulges past its end points', () => {
    const b = splineBounds({ start: { x: 0, y: 0 }, curves: [{ c1: { x: 0, y: 10 }, c2: { x: 10, y: 10 }, to: { x: 10, y: 0 } }] });
    expect(b.x).toBe(0);
    expect(b.w).toBe(10);
    expect(b.y).toBe(0);
    expect(b.h).toBeCloseTo(7.5, 2);
  });

  it('maps every point of a spline', () => {
    const s = mapSpline(catmullRom(square, true), (p) => ({ x: p.x * 2, y: p.y + 1 }));
    expect(s.start).toEqual({ x: 0, y: 1 });
    expect(s.curves[0].to).toEqual({ x: 20, y: 1 });
  });
});

describe('polylinePoint', () => {
  it('measures along the line, not across it', () => {
    expect(polylinePoint([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }])).toEqual({ x: 10, y: 0 });
    expect(polylinePoint([{ x: 100, y: 25 }, { x: 150, y: 25 }, { x: 150, y: 105 }, { x: 200, y: 105 }])).toEqual({ x: 150, y: 65 });
  });
  it('goes any part of the way', () => {
    expect(polylinePoint([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }], 0.75)).toEqual({ x: 10, y: 5 });
  });
  it('handles a single point', () => {
    expect(polylinePoint([{ x: 4, y: 5 }])).toEqual({ x: 4, y: 5 });
    expect(distance({ x: 0, y: 0 }, { x: 3, y: 4 })).toBe(5);
  });
});

describe('cleanHex', () => {
  it('normalises hex colours and falls back on anything else', () => {
    expect(cleanHex('6a4366', '#000000')).toBe('#6A4366');
    expect(cleanHex(' #abc ', '#000000')).toBe('#AABBCC');
    expect(cleanHex('red" onload="x', '#000000')).toBe('#000000');
  });
});

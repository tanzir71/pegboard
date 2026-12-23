import { describe, expect, it } from 'vitest';
import { DEFAULT_LONG, MAX_LENGTH, boundsOf, cleanLong, fadeLine, fall, outlines, sweep, toPath, type Point } from './long-shadow';

const SQUARE = 'M 0 0 L 10 0 L 10 10 L 0 10 Z';
/** How often the outlines go round a place, with their direction: what the nonzero rule looks at. */
const winding = (shapes: Point[][], x: number, y: number): number => {
  let turns = 0;
  for (const shape of shapes) {
    shape.forEach((a, i) => {
      const b = shape[(i + 1) % shape.length];
      if (a.y <= y === b.y <= y) return;
      const at = a.x + ((y - a.y) / (b.y - a.y)) * (b.x - a.x);
      if (at > x) turns += b.y > a.y ? 1 : -1;
    });
  }
  return turns;
};

describe('outlines', () => {
  it('reads closed shapes, without a doubled last point', () => {
    expect(outlines('M 0 0 L 10 0 L 10 10 L 0 10 L 0 0 Z')).toEqual([[{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }]]);
    expect(outlines(`${SQUARE} M 20 0 L 30 0 L 25 9 Z`)).toHaveLength(2);
    expect(outlines('M0-1.5L10-1.5 5e0 8.25Z')).toEqual([[{ x: 0, y: -1.5 }, { x: 10, y: -1.5 }, { x: 5, y: 8.25 }]]);
  });
  it('cuts curves into short sides that stay on the curve', () => {
    const k = 0.5522847;
    const circle = outlines(`M 10 0 C 10 ${10 * k} ${10 * k} 10 0 10 C ${-10 * k} 10 -10 ${10 * k} -10 0 C -10 ${-10 * k} ${-10 * k} -10 0 -10 C ${10 * k} -10 10 ${-10 * k} 10 0 Z`)[0];
    expect(circle.length).toBeGreaterThan(12);
    for (const p of circle) expect(Math.hypot(p.x, p.y)).toBeCloseTo(10, 1);
    expect(outlines('M 0 0 Q 5 10 10 0 Z')[0].some((p) => Math.abs(p.y - 5) < 0.3)).toBe(true);
  });
  it('makes nothing of what is not a shape', () => {
    for (const data of ['', 'Z', 'M 0 0 L 5 5', 'nonsense']) expect(outlines(data)).toEqual([]);
  });
});

describe('a long shadow', () => {
  it('falls away from the light', () => {
    const at = (angle: number) => {
      const { x, y } = fall({ length: 100, angle });
      return [Math.round(x), Math.round(y)];
    };
    expect(at(0)).toEqual([-0, 100]);
    expect(at(90)).toEqual([-100, 0]);
    expect(at(315)).toEqual([71, 71]);
  });
  it('covers all a square passes over and nothing else', () => {
    const swept = sweep(outlines(SQUARE), 20, 20);
    // On the way, at the far end, and just past the edge of the band.
    for (const [x, y] of [[12, 12], [20, 20], [29, 29], [25, 16], [16, 25]]) expect(winding(swept, x, y), `${x} ${y}`).toBeGreaterThan(0);
    for (const [x, y] of [[-1, 5], [25, 10], [10, 25], [31, 31]]) expect(winding(swept, x, y), `${x} ${y}`).toBe(0);
  });
  it('adds up the same whichever way round a shape is drawn', () => {
    const back = [outlines(SQUARE)[0].slice().reverse()];
    for (const [x, y] of [[15, 15], [24, 28]]) expect(winding(sweep(back, 20, 20), x, y)).toBeGreaterThan(0);
  });
  it('fills in the hole of a ring once it is long enough, and only as far as it goes', () => {
    const ring = outlines('M 0 0 L 30 0 L 30 30 L 0 30 Z M 10 10 L 10 20 L 20 20 L 20 10 Z');
    expect(winding(sweep(ring, 40, 0), 15, 15)).toBeGreaterThan(0);
    expect(winding(sweep(ring, 4, 0), 12, 15)).toBeGreaterThan(0);
    expect(winding(sweep(ring, 4, 0), 17, 15)).toBe(0);
  });
  it('needs a shape and a direction', () => {
    expect(sweep(outlines(SQUARE), 0, 0)).toEqual([]);
    expect(sweep([], 10, 10)).toEqual([]);
  });
  it('writes path data from its own corner', () => {
    const shape = [[{ x: 5, y: 5 }, { x: 8, y: 5.123 }, { x: 8, y: 9 }]];
    expect(boundsOf(shape)).toEqual({ left: 5, top: 5, width: 3, height: 4 });
    expect(toPath(shape, 5, 5)).toBe('M 0 0 L 3 0.12 L 3 4 Z');
    expect(boundsOf([])).toEqual({ left: 0, top: 0, width: 0, height: 0 });
  });
  it('fades from the middle of the shape to the far end', () => {
    const line = fadeLine(outlines(SQUARE), 0, 40);
    expect(line).toEqual({ from: { x: 5, y: 5 }, to: { x: 5, y: 50 } });
  });
  it('keeps stored settings in range', () => {
    expect(cleanLong(undefined)).toEqual(DEFAULT_LONG);
    expect(cleanLong({ length: 1e6, angle: -20, color: 'red', opacity: 0, fade: 'yes' })).toEqual({ length: MAX_LENGTH, angle: 0, color: DEFAULT_LONG.color, opacity: 1, fade: DEFAULT_LONG.fade });
  });
});

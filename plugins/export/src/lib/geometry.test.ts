import { describe, expect, it } from 'vitest';
import { outlineOf, scaleLine, shapeOf, type Line, type Shape } from './geometry';
import { parseXml } from './xml';

const made = (prst: string, w = 200, h = 100, guides: Record<string, number> = {}) =>
  shapeOf(parseXml(`<p:spPr><a:prstGeom prst="${prst}"><a:avLst>${Object.entries(guides).map(([name, val]) => `<a:gd name="${name}" fmla="val ${val}"/>`).join('')}</a:avLst></a:prstGeom></p:spPr>`), w, h);

/** Every point a path goes to, curve handles included. */
const points = (d: string): Array<[number, number]> => {
  const numbers = (d.match(/-?\d*\.?\d+/g) || []).map(Number);
  return numbers.flatMap((n, i) => (i % 2 === 0 ? [[n, numbers[i + 1]] as [number, number]] : []));
};

const CLOSED = ['triangle', 'rtTriangle', 'diamond', 'parallelogram', 'trapezoid', 'pentagon', 'hexagon', 'octagon', 'homePlate', 'chevron', 'plus', 'rightArrow', 'leftArrow', 'downArrow', 'upArrow', 'star4', 'star5', 'star6', 'star8', 'donut'];

describe('shapes of PowerPoint', () => {
  it.each(CLOSED)('%s fills its box, lying or standing, and stays inside', (name) => {
    for (const [w, h] of [[200, 100], [80, 240]]) {
      const { shape, known } = made(name, w, h);
      expect(known).toBe(true);
      const { d } = shape as Extract<Shape, { kind: 'path' }>;
      expect(d).toMatch(/^M [^a-z]*Z$/);
      const all = points(d);
      const [xs, ys] = [all.map((p) => p[0]), all.map((p) => p[1])];
      for (const [list, end] of [[xs, w], [ys, h]] as const) {
        expect(Math.min(...list)).toBeGreaterThanOrEqual(-0.01);
        expect(Math.max(...list)).toBeLessThanOrEqual(end + 0.01);
        expect(Math.max(...list) - Math.min(...list)).toBeGreaterThan(end * 0.99);
      }
    }
  });

  it('keep boxes and ellipses as what they are', () => {
    expect(made('rect').shape).toEqual({ kind: 'box', radius: [0, 0, 0, 0] });
    expect(made('roundRect', 200, 100, { adj: 50000 }).shape).toEqual({ kind: 'box', radius: [50, 50, 50, 50] });
    expect(made('round2SameRect', 200, 100, { adj1: 10000, adj2: 20000 }).shape).toEqual({ kind: 'box', radius: [10, 10, 20, 20] });
    expect(made('ellipse').shape).toEqual({ kind: 'ellipse' });
    expect(shapeOf(undefined, 10, 10)).toMatchObject({ shape: { kind: 'box' }, known: true });
  });

  it('say so when they are not known', () => {
    expect(made('cloud')).toMatchObject({ shape: { kind: 'box' }, known: false });
  });

  it('point the tail of a balloon where the file says', () => {
    const { d } = made('wedgeRectCallout', 200, 100, { adj1: -20833, adj2: 62500 }).shape as Extract<Shape, { kind: 'path' }>;
    expect(points(d).some(([x, y]) => Math.abs(x - 58.334) < 0.01 && Math.abs(y - 112.5) < 0.01)).toBe(true);
  });

  it('bend connectors half way, or where they were dragged to', () => {
    expect(made('bentConnector3').shape).toMatchObject({ kind: 'line', points: [[0, 0], [100, 0], [100, 100], [200, 100]] });
    expect(made('bentConnector3', 200, 100, { adj1: 25000 }).shape).toMatchObject({ points: [[0, 0], [50, 0], [50, 100], [200, 100]] });
  });

  it('bend twice or three times more', () => {
    expect(made('bentConnector4').shape).toMatchObject({ kind: 'line', points: [[0, 0], [100, 0], [100, 50], [200, 50], [200, 100]] });
    expect(made('bentConnector5', 200, 100, { adj1: 120000, adj2: 25000, adj3: -10000 }).shape).toMatchObject({ points: [[0, 0], [240, 0], [240, 25], [-20, 25], [-20, 100], [200, 100]] });
  });

  it.each([2, 3, 4, 5])('curvedConnector%i goes from corner to corner in one smooth line that can carry heads', (n) => {
    const { shape, known } = made(`curvedConnector${n}`, 200, 100, n === 5 ? { adj1: 120000, adj2: 40000, adj3: -20000 } : {});
    expect(known).toBe(true);
    const line = shape as Line;
    const curves = line.curves || [];
    expect(line.kind).toBe('line');
    expect(line.points).toHaveLength(n);
    expect(curves).toHaveLength(n - 1);
    expect([line.points[0], line.points[n - 1]]).toEqual([[0, 0], [200, 100]]);
    // It leaves flat, and where two pieces meet their handles lie on one line through the point.
    expect(curves[0][1]).toBe(0);
    for (let i = 1; i < n - 1; i++) {
      const [x, y] = line.points[i];
      const [, , ax, ay] = curves[i - 1];
      const [bx, by] = curves[i];
      expect((x - ax) * (by - y) - (y - ay) * (bx - x)).toBeCloseTo(0);
      expect((x - ax) * (bx - x) + (y - ay) * (by - y)).toBeGreaterThan(0);
    }
    expect(outlineOf(shape, 200, 100).match(/C/g)).toHaveLength(n - 1);
  });

  it('grow with their curves', () => {
    const line = made('curvedConnector3').shape as Line;
    const twice = scaleLine(line, 2, 3);
    expect(twice.points).toEqual([[0, 0], [200, 150], [400, 300]]);
    expect(twice.curves?.[0]).toEqual([100, 0, 200, 75]);
  });

  it('leave room for words where the outline leaves some', () => {
    expect(made('rect').room).toEqual([0, 0, 0, 0]);
    expect(made('triangle').room).toEqual([50, 50, 50, 0]);
    expect(made('diamond').room).toEqual([50, 25, 50, 25]);
  });

  it('have an outline as a path, whatever they are', () => {
    expect(outlineOf({ kind: 'box', radius: [0, 0, 0, 0] }, 10, 5)).toMatch(/^M/);
    expect(points(outlineOf({ kind: 'ellipse' }, 10, 5)).every(([x, y]) => x >= -0.01 && x <= 10.01 && y >= -0.01 && y <= 5.01)).toBe(true);
    expect(outlineOf({ kind: 'line', points: [[0, 0], [10, 5]], start: 'none', end: 'none' }, 10, 5)).toBe('M 0 0 L 10 5');
  });
});

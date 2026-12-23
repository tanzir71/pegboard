import { describe, expect, it } from 'vitest';
import type { Rect } from './geometry';
import { endDirections, facingSide, labelPoint, layoutLinks, pairs, rectChanged, route, routePath, sideMidpoint, touchShapes } from './routing';

const A: Rect = { x: 0, y: 0, w: 100, h: 50 };

describe('facingSide', () => {
  it('picks the side whose sector the point falls in', () => {
    expect(facingSide(A, { x: 300, y: 25 })).toBe('right');
    expect(facingSide(A, { x: -300, y: 25 })).toBe('left');
    expect(facingSide(A, { x: 50, y: 300 })).toBe('bottom');
    expect(facingSide(A, { x: 50, y: -300 })).toBe('top');
  });

  it('follows the shape, so a wide layer sends a diagonal out of its long side', () => {
    const wide: Rect = { x: 0, y: 0, w: 400, h: 40 };
    // 230 across and 60 down from the centre: beyond the corner direction of a 400 by 40 box.
    expect(facingSide(wide, { x: 430, y: 80 })).toBe('bottom');
    expect(facingSide({ x: 0, y: 0, w: 40, h: 400 }, { x: 80, y: 430 })).toBe('right');
  });

  it('gives the midpoint of each side', () => {
    expect(sideMidpoint(A, 'top')).toEqual({ x: 50, y: 0 });
    expect(sideMidpoint(A, 'right')).toEqual({ x: 100, y: 25 });
    expect(sideMidpoint(A, 'bottom')).toEqual({ x: 50, y: 50 });
    expect(sideMidpoint(A, 'left')).toEqual({ x: 0, y: 25 });
  });
});

describe('route', () => {
  const B: Rect = { x: 200, y: 80, w: 100, h: 50 };

  it('joins facing sides with a straight line', () => {
    const r = route(A, B, 'straight');
    expect(r.from).toBe('right');
    expect(r.to).toBe('left');
    expect(r.points).toEqual([{ x: 100, y: 25 }, { x: 200, y: 105 }]);
    expect(r.mid).toEqual({ x: 150, y: 65 });
    expect(routePath(r)).toBe('M 100 25 L 200 105');
  });

  it('routes an elbow with two bends between sides that face each other', () => {
    const r = route(A, B, 'elbow');
    expect(r.points).toEqual([{ x: 100, y: 25 }, { x: 150, y: 25 }, { x: 150, y: 105 }, { x: 200, y: 105 }]);
    expect(r.bends).toBe(2);
    expect(r.mid).toEqual({ x: 150, y: 65 });
    expect(routePath(r)).toBe('M 100 25 L 150 25 L 150 105 L 200 105');
  });

  it('routes an elbow with one bend between sides at a right angle', () => {
    const wide: Rect = { x: 0, y: 0, w: 400, h: 40 };
    const small: Rect = { x: 380, y: 60, w: 100, h: 40 };
    const r = route(wide, small, 'elbow');
    expect(r.from).toBe('bottom');
    expect(r.to).toBe('left');
    expect(r.points).toEqual([{ x: 200, y: 40 }, { x: 200, y: 80 }, { x: 380, y: 80 }]);
    expect(r.bends).toBe(1);
  });

  it('needs no bend when the two midpoints line up', () => {
    const r = route(A, { x: 200, y: 0, w: 100, h: 50 }, 'elbow');
    expect(r.points).toEqual([{ x: 100, y: 25 }, { x: 200, y: 25 }]);
    expect(r.bends).toBe(0);
  });

  it('routes stacked layers top to bottom', () => {
    const r = route(A, { x: 20, y: 150, w: 100, h: 50 }, 'elbow');
    expect(r.from).toBe('bottom');
    expect(r.to).toBe('top');
    expect(r.points).toEqual([{ x: 50, y: 50 }, { x: 50, y: 100 }, { x: 70, y: 100 }, { x: 70, y: 150 }]);
  });

  it('curves out of each side along its normal', () => {
    const r = route(A, { x: 200, y: 0, w: 100, h: 50 }, 'curved');
    expect(r.points).toEqual([{ x: 100, y: 25 }, { x: 200, y: 25 }]);
    expect(r.c1).toEqual({ x: 140, y: 25 });
    expect(r.c2).toEqual({ x: 160, y: 25 });
    expect(r.mid).toEqual({ x: 150, y: 25 });
    expect(routePath(r)).toBe('M 100 25 C 140 25 160 25 200 25');
  });

  it('reverses cleanly', () => {
    const r = route(B, A, 'elbow');
    expect(r.from).toBe('left');
    expect(r.to).toBe('right');
    expect(r.points[0]).toEqual({ x: 200, y: 105 });
    expect(r.points[r.points.length - 1]).toEqual({ x: 100, y: 25 });
  });

  it('keeps every elbow orthogonal and outside both layers, wherever the second layer sits', () => {
    const inside = (rect: Rect, x: number, y: number) => x > rect.x + 0.01 && x < rect.x + rect.w - 0.01 && y > rect.y + 0.01 && y < rect.y + rect.h - 0.01;
    const a: Rect = { x: 0, y: 0, w: 120, h: 60 };
    let checked = 0;
    for (const w of [40, 120, 300]) {
      for (const h of [30, 90]) {
        for (let x = -600; x <= 600; x += 75) {
          for (let y = -400; y <= 400; y += 50) {
            const b: Rect = { x, y, w, h };
            const apart = b.x >= a.x + a.w || b.x + b.w <= a.x || b.y >= a.y + a.h || b.y + b.h <= a.y;
            if (!apart) continue;
            const r = route(a, b, 'elbow');
            checked++;
            expect(r.bends).toBeLessThanOrEqual(2);
            for (let i = 1; i < r.points.length; i++) {
              const p = r.points[i - 1];
              const q = r.points[i];
              // Each segment runs along one axis only.
              expect(Math.abs(p.x - q.x) < 0.01 || Math.abs(p.y - q.y) < 0.01).toBe(true);
              // And its middle is inside neither layer.
              const mx = (p.x + q.x) / 2;
              const my = (p.y + q.y) / 2;
              expect(inside(a, mx, my)).toBe(false);
              expect(inside(b, mx, my)).toBe(false);
            }
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(1000);
  });
});

describe('two connectors between the same layers', () => {
  const B: Rect = { x: 200, y: 80, w: 100, h: 50 };
  const lowerLeft: Rect = { x: -250, y: 160, w: 100, h: 50 };
  const below: Rect = { x: 0, y: 200, w: 100, h: 50 };

  it('moves each one to its own side, all the way along', () => {
    const there = route(A, B, 'elbow', true);
    const back = route(B, A, 'elbow', true);
    expect(there.points).toEqual([{ x: 100, y: 13 }, { x: 162, y: 13 }, { x: 162, y: 93 }, { x: 200, y: 93 }]);
    expect(back.points).toEqual([{ x: 200, y: 117 }, { x: 138, y: 117 }, { x: 138, y: 37 }, { x: 100, y: 37 }]);
  });

  it('never lets the two lines share a stretch or cross', () => {
    const crosses = (p: { x: number; y: number }, q: { x: number; y: number }, r: { x: number; y: number }, s: { x: number; y: number }) =>
      Math.min(p.x, q.x) <= Math.max(r.x, s.x) && Math.min(r.x, s.x) <= Math.max(p.x, q.x) && Math.min(p.y, q.y) <= Math.max(r.y, s.y) && Math.min(r.y, s.y) <= Math.max(p.y, q.y);
    for (const other of [B, lowerLeft, below, { x: 200, y: 0, w: 100, h: 50 }, { x: 220, y: -160, w: 100, h: 50 }]) {
      const there = route(A, other, 'elbow', true).points;
      const back = route(other, A, 'elbow', true).points;
      for (let i = 1; i < there.length; i++) {
        for (let j = 1; j < back.length; j++) expect(crosses(there[i - 1], there[i], back[j - 1], back[j]), JSON.stringify({ other, i, j })).toBe(false);
      }
    }
  });

  it('puts the two labels in different places in every style', () => {
    for (const style of ['straight', 'elbow', 'curved'] as const) {
      const there = route(A, B, style, true).mid;
      const back = route(B, A, style, true).mid;
      expect(Math.hypot(there.x - back.x, there.y - back.y), style).toBeGreaterThan(30);
    }
  });

  it('keeps the bends between the shapes when they stand close together', () => {
    const near: Rect = { x: 110, y: 30, w: 100, h: 50 };
    for (const p of route(A, near, 'elbow', true).points.concat(route(near, A, 'elbow', true).points)) {
      expect(p.x).toBeGreaterThanOrEqual(100);
      expect(p.x).toBeLessThanOrEqual(110);
    }
  });

  it('stays on a short side', () => {
    const thin: Rect = { x: 0, y: 0, w: 100, h: 8 };
    expect(route(thin, { x: 200, y: 0, w: 100, h: 8 }, 'straight', true).points[0]).toEqual({ x: 100, y: 2 });
  });
});

describe('helpers', () => {
  it('reports the direction of travel at each end', () => {
    const d = endDirections(route(A, { x: 200, y: 80, w: 100, h: 50 }, 'elbow'));
    expect(d.start).toEqual({ x: 1, y: 0 });
    expect(d.end).toEqual({ x: 1, y: 0 });
    const c = endDirections(route(A, { x: 20, y: 150, w: 100, h: 50 }, 'curved'));
    expect(c.start).toEqual({ x: 0, y: 1 });
    expect(c.end).toEqual({ x: 0, y: 1 });
  });

  it('pairs layers in a chain or from a hub', () => {
    expect(pairs(4, 'chain')).toEqual([[0, 1], [1, 2], [2, 3]]);
    expect(pairs(4, 'hub')).toEqual([[0, 1], [0, 2], [0, 3]]);
    expect(pairs(1, 'chain')).toEqual([]);
  });

  it('notices when an end moved or changed size', () => {
    expect(rectChanged([0, 0, 100, 50], A)).toBe(false);
    expect(rectChanged([0, 0.004, 100, 50], A)).toBe(false);
    expect(rectChanged([0, 12, 100, 50], A)).toBe(true);
    expect(rectChanged([0, 0, 100, 80], A)).toBe(true);
  });
});

describe('labelPoint', () => {
  const a = { x: 0, y: 0, w: 80, h: 56 };
  const b = { x: 200, y: 110, w: 80, h: 56 };
  const size = { w: 60, h: 18 };
  const covers = (p: { x: number; y: number }, x: number, y: number) => Math.abs(p.x - x) < size.w / 2 && Math.abs(p.y - y) < size.h / 2;

  it('slides a label off the layer and the arrowhead it would cover, and no further', () => {
    for (const style of ['straight', 'curved', 'elbow'] as const) {
      const r = route(a, b, style);
      const start = labelPoint(r, 'start', size, [a, b], [4, 12]);
      const end = labelPoint(r, 'end', size, [a, b], [4, 12]);
      expect(start.x - size.w / 2 >= 80 || start.y - size.h / 2 >= 56, `${style} start`).toBe(true);
      expect(end.x + size.w / 2 <= 200 || end.y + size.h / 2 <= 110, `${style} end`).toBe(true);
      expect(covers(end, 200, 138), `${style} head`).toBe(false);
      // Still on its own half of the way.
      expect(start.x, style).toBeLessThanOrEqual(r.mid.x + 0.01);
      expect(end.x, style).toBeGreaterThanOrEqual(r.mid.x - 0.01);
    }
  });

  it('leaves a label alone where it has room, and takes the middle where it has none', () => {
    const far = { ...b, x: 900 };
    const r = route(a, far, 'straight');
    expect(labelPoint(r, 'start', size, [a, far], [4, 12]).x).toBeCloseTo(80 + 820 * 0.18, 6);
    expect(labelPoint(r, 'middle', size, [a, far], [4, 12])).toEqual(r.mid);
    const close = route(a, { ...a, x: 100 }, 'straight');
    expect(labelPoint(close, 'end', size, [a, { ...a, x: 100 }], [4, 12])).toEqual(close.mid);
  });
});

describe('touchShapes', () => {
  it('carries a line on to the edge of a turned layer', () => {
    // A square of 100 on its tip fills a box of 141.4.
    const half = 50 * Math.SQRT2;
    const box = { x: 300, y: 0, w: half * 2, h: half * 2 };
    const diamond = [{ x: 300 + half, y: 0 }, { x: 300 + half * 2, y: half }, { x: 300 + half, y: half * 2 }, { x: 300, y: half }];
    const links = [0, 1].map((i) => ({ from: `s${i}`, to: 'd', a: { x: 0, y: i * 120 - 20, w: 100, h: 40 }, b: box, style: 'elbow' as const, toSide: 'left' as const }));
    layoutLinks(links).forEach((r) => {
      const last = touchShapes(r, null, diamond).points.slice(-1)[0];
      expect(r.points.slice(-1)[0].x).toBe(300);
      expect(last.x).toBeGreaterThan(300);
      // On the edge of the diamond: its two distances from the middle add up to half its width.
      expect(Math.abs(last.x - 300 - half) + Math.abs(last.y - half)).toBeCloseTo(half, 6);
    });
  });
});

import { describe, expect, it } from 'vitest';
import { CLEARANCE, boxesBetween, clearances, crosses, findDetour, gapBetween } from './detour';
import { cubicPoint, type Point, type Rect } from './geometry';
import { layoutLinks, pairs, routePath, type Link } from './routing';

const A: Rect = { x: 0, y: 0, w: 100, h: 50 };
const B: Rect = { x: 400, y: 0, w: 100, h: 50 };
const WALL: Rect = { x: 200, y: -50, w: 100, h: 150 };

const link = (over: Partial<Link> = {}): Link => ({ from: 'a', to: 'b', a: A, b: B, style: 'elbow', ...over });
const hits = (points: ReadonlyArray<Point>, box: Rect) => points.some((p, i) => i > 0 && crosses(points[i - 1], p, box, 0));

describe('boxesBetween', () => {
  it('measures the gap between two boxes', () => {
    expect(gapBetween(A, B)).toBe(300);
    expect(gapBetween(A, { x: 90, y: 10, w: 100, h: 50 })).toBe(0);
    expect(gapBetween(A, { x: 0, y: 80, w: 100, h: 50 })).toBe(30);
  });

  it('leaves out what is far away and what an end sits on', () => {
    const backdrop: Rect = { x: -50, y: -50, w: 700, h: 300 };
    const far: Rect = { x: 0, y: 5000, w: 100, h: 100 };
    expect(boxesBetween(A, B, [WALL, backdrop, far])).toEqual([WALL]);
  });

  it('keeps the 40 nearest when there are many', () => {
    const many = Array.from({ length: 90 }, (_, i) => ({ x: 120 + (i % 10) * 25, y: 80 + Math.floor(i / 10) * 12, w: 10, h: 10 }));
    expect(boxesBetween(A, B, many)).toHaveLength(40);
  });

  it('gives a box half of the gap to its nearest neighbour, and no more than asked', () => {
    expect(clearances(A, B, [{ x: 110, y: 0, w: 50, h: 50 }, { x: 250, y: 0, w: 50, h: 50 }], 16)).toEqual([5, 16]);
  });
});

describe('going around', () => {
  it('goes over or under a box in between, whichever is shorter', () => {
    const [r] = layoutLinks([link({ avoid: [WALL] })]);
    expect(r.around).toBe(true);
    expect(hits(r.points, WALL)).toBe(false);
    // Up is 75 px away from the middle of the layers, down is 75 px as well; a box moved up makes down the short way.
    const [down] = layoutLinks([link({ avoid: [{ ...WALL, y: -80 }] })]);
    expect(Math.max(...down.points.map((p) => p.y))).toBe(70 + CLEARANCE);
    const [up] = layoutLinks([link({ avoid: [{ ...WALL, y: -20 }] })]);
    expect(Math.min(...up.points.map((p) => p.y))).toBe(-20 - CLEARANCE);
  });

  it('keeps the plain path when nothing is in the way of it', () => {
    const [plain] = layoutLinks([link()]);
    const [aside] = layoutLinks([link({ avoid: [{ x: 200, y: 100, w: 100, h: 50 }] })]);
    expect(routePath(aside)).toBe(routePath(plain));
    expect(aside.around).toBe(false);
  });

  it('leaves a straight line straight', () => {
    const [r] = layoutLinks([link({ style: 'straight', avoid: [WALL] })]);
    expect(r.points).toEqual([{ x: 100, y: 25 }, { x: 400, y: 25 }]);
  });

  it('swings a blocked curve past the box, or rounds the bends of a path where the sides are fixed', () => {
    const [swing] = layoutLinks([link({ style: 'curved', avoid: [WALL] })]);
    expect([swing.from, swing.to]).toEqual(['bottom', 'bottom']);
    for (let t = 0; t <= 1; t += 0.05) {
      const p = cubicPoint(swing.points[0], { c1: swing.c1!, c2: swing.c2!, to: swing.points[1] }, t);
      expect(crosses(p, p, WALL, 0)).toBe(false);
    }
    const [blocked] = layoutLinks([link({ style: 'curved', fromSide: 'right', toSide: 'left', avoid: [WALL] })]);
    expect(blocked.c1).toBeUndefined();
    expect(blocked.radius).toBe(40);
    expect(hits(blocked.points, WALL)).toBe(false);
    const [free] = layoutLinks([link({ style: 'curved', avoid: [{ x: 200, y: 200, w: 100, h: 50 }] })]);
    expect(free.c1).toBeDefined();
  });

  it('honours the chosen sides on the way around', () => {
    const [r] = layoutLinks([link({ fromSide: 'left', toSide: 'right', avoid: [WALL] })]);
    expect([r.from, r.to]).toEqual(['left', 'right']);
    expect(r.points[0]).toEqual({ x: 0, y: 25 });
    expect(r.points[1].x).toBeLessThan(0);
    expect(r.points[r.points.length - 1]).toEqual({ x: 500, y: 25 });
    expect(r.points[r.points.length - 2].x).toBeGreaterThan(500);
  });

  it('goes around its own two layers when the chosen sides face away, even with nothing else there', () => {
    const [r] = layoutLinks([link({ fromSide: 'left', toSide: 'right' })]);
    expect(hits(r.points, { x: A.x + 1, y: A.y + 1, w: A.w - 2, h: A.h - 2 })).toBe(false);
    expect(hits(r.points, { x: B.x + 1, y: B.y + 1, w: B.w - 2, h: B.h - 2 })).toBe(false);
  });

  it('finds no way when an end is walled in', () => {
    const ring: Rect[] = [{ x: -60, y: -60, w: 220, h: 40 }, { x: -60, y: 70, w: 220, h: 40 }, { x: -60, y: -30, w: 40, h: 110 }, { x: 120, y: -30, w: 40, h: 110 }];
    expect(findDetour(A, B, [{ point: { x: 100, y: 25 }, side: 'right' }], [{ point: { x: 400, y: 25 }, side: 'left' }], ring)).toBeNull();
    // The connector is still drawn, straight through, rather than left out.
    expect(layoutLinks([link({ avoid: ring })])[0].points.length).toBeGreaterThanOrEqual(2);
  });

  it('never cuts through a box in a field of scattered ones', () => {
    let seed = 7;
    const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    let around = 0;
    for (let round = 0; round < 60; round++) {
      const boxes: Rect[] = [];
      while (boxes.length < 12) {
        const box = { x: Math.round(next() * 700 - 100), y: Math.round(next() * 500 - 250), w: 40 + Math.round(next() * 60), h: 30 + Math.round(next() * 40) };
        // Boxes that keep 12 px apart always leave a lane between them.
        if ([A, B, ...boxes].every((other) => gapBetween(box, other) >= 12)) boxes.push(box);
      }
      const [r] = layoutLinks([link({ avoid: boxesBetween(A, B, boxes) })]);
      if (r.around) around++;
      for (const box of boxes) expect(hits(r.points, box), JSON.stringify({ round, box })).toBe(false);
      for (let i = 1; i < r.points.length; i++) expect(Math.min(Math.abs(r.points[i].x - r.points[i - 1].x), Math.abs(r.points[i].y - r.points[i - 1].y))).toBeLessThan(0.01);
    }
    expect(around).toBeGreaterThan(10);
  });

  it('lays out 300 connectors with boxes around them quickly', () => {
    const links: Link[] = [];
    for (let i = 0; i < 300; i++) {
      const a = { x: (i % 20) * 200, y: Math.floor(i / 20) * 160, w: 120, h: 80 };
      const b = { x: a.x + 400, y: a.y + 160, w: 120, h: 80 };
      const between = [{ x: a.x + 200, y: a.y, w: 120, h: 80 }, { x: a.x + 200, y: a.y + 160, w: 120, h: 80 }];
      links.push({ from: `a${i}`, to: `b${i}`, a, b, style: 'elbow', avoid: between });
    }
    const started = Date.now();
    const routes = layoutLinks(links);
    expect(Date.now() - started).toBeLessThan(10000);
    routes.forEach((r, i) => links[i].avoid!.forEach((box) => expect(hits(r.points, box)).toBe(false)));
  });
});

describe('automatic sides', () => {
  it('faces two layers that stand well apart toward each other, instead of turning into a side', () => {
    const home: Rect = { x: 0, y: 200, w: 160, h: 120 };
    const shop: Rect = { x: 420, y: 0, w: 160, h: 80 };
    const [r] = layoutLinks([{ from: 'h', to: 's', a: home, b: shop, style: 'elbow' }]);
    expect([r.from, r.to]).toEqual(['right', 'left']);
    const [down] = layoutLinks([{ from: 'h', to: 's', a: { x: 0, y: 0, w: 120, h: 160 }, b: { x: 200, y: 420, w: 80, h: 160 }, style: 'elbow' }]);
    expect([down.from, down.to]).toEqual(['bottom', 'top']);
  });
});

describe('several connectors on one side', () => {
  const hub: Rect = { x: 0, y: 200, w: 100, h: 120 };
  const spokes: Rect[] = [0, 1, 2, 3].map((i) => ({ x: 400, y: i * 150, w: 100, h: 60 }));
  const fan = (order: number[], style: Link['style'] = 'elbow', spread = true): Link[] => order.map((i) => ({ from: 'hub', to: `s${i}`, a: hub, b: spokes[i], style, spread }));

  it('spaces them evenly around the middle, in the order they fan out', () => {
    // Drawn in a jumbled order; the lines still leave top to bottom.
    const order = [2, 0, 3, 1];
    const routes = layoutLinks(fan(order));
    const starts = order.map((spoke, k) => [spoke, routes[k].points[0].y]).sort((p, q) => p[0] - q[0]);
    expect(starts.map((s) => s[1])).toEqual([224, 248, 272, 296]);
  });

  it('squeezes them on a short side instead of leaving it', () => {
    const small = { ...hub, h: 40 };
    const routes = layoutLinks(fan([0, 1, 2, 3]).map((l) => ({ ...l, a: small, b: { ...l.b, x: 2000 } })));
    expect(routes.map((r) => r.points[0].y)).toEqual([205, 215, 225, 235]);
  });

  it('draws them on top of each other when spacing is off', () => {
    expect(layoutLinks(fan([0, 1, 2, 3], 'elbow', false)).map((r) => r.points[0].y)).toEqual([260, 260, 260, 260]);
  });

  it('does not let the elbows of a fan cross or run along each other', () => {
    const routes = layoutLinks(fan([2, 0, 3, 1]));
    const meet = (p: Point, q: Point, r: Point, s: Point) =>
      Math.min(p.x, q.x) <= Math.max(r.x, s.x) && Math.min(r.x, s.x) <= Math.max(p.x, q.x) && Math.min(p.y, q.y) <= Math.max(r.y, s.y) && Math.min(r.y, s.y) <= Math.max(p.y, q.y);
    for (let i = 0; i < routes.length; i++) {
      for (let j = i + 1; j < routes.length; j++) {
        const p = routes[i].points;
        const q = routes[j].points;
        for (let m = 1; m < p.length; m++) for (let n = 1; n < q.length; n++) expect(meet(p[m - 1], p[m], q[n - 1], q[n]), `${i} and ${j}`).toBe(false);
      }
    }
  });
});

describe('labels, corners and modes', () => {
  it('puts the label near the start, half-way or near the end', () => {
    const at = (labelAt: Link['labelAt']) => layoutLinks([link({ labelAt })])[0].mid.x;
    expect([at('start'), at('middle'), at('end')]).toEqual([154, 250, 346]);
  });

  it('rounds the bends, by no more than half of the run beside them', () => {
    const b = { x: 200, y: 30, w: 100, h: 50 };
    const [r] = layoutLinks([link({ b, radius: 12 })]);
    expect(routePath(r)).toBe('M 100 25 L 138 25 C 144.63 25 150 30.37 150 37 L 150 43 C 150 49.63 155.37 55 162 55 L 200 55');
    const [large] = layoutLinks([link({ b, radius: 100 })]);
    // The upright run is 30 px long, so each of its two bends gets 15.
    expect(routePath(large)).toContain('L 135 25 C');
  });

  it('connects a chain, one to all, and all to one', () => {
    expect(pairs(4, 'chain')).toEqual([[0, 1], [1, 2], [2, 3]]);
    expect(pairs(4, 'hub')).toEqual([[0, 1], [0, 2], [0, 3]]);
    expect(pairs(4, 'converge')).toEqual([[0, 3], [1, 3], [2, 3]]);
  });
});

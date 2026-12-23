// Weaves and knots, isometric blocks, halftones and curves from mathematics.
import { around, snug, wave } from './basic';
import { C, type PatternDef } from './define';
import type { Point } from '../geometry';
import { SQRT3, TAU, disc, inset, line, ngon, outline, pen, poly, rect, ring, shape, trace, type Mark, type Pen, type Role } from './marks';
import { smooth } from './torus';

const ACROSS = { chain: [1, 0] } as const;
const DOWN = { chain: [0, 1] } as const;

/** A strand: an outline colour with a lighter body inside it. */
const strand = (p: Pen, width: number, edge: number, extra: Partial<Mark> = {}): Mark[] => [trace(p, width, 1, extra), trace(p, Math.max(0.1, width - edge * 2), 2, extra)];

type Curve = [Point, Point, Point, Point];
const mix = (a: Point, b: Point, t: number): Point => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
/** The part of a cubic curve between two of its times. */
function part(c: Curve, t0: number, t1: number): Curve {
  const cut = (k: Curve, t: number): [Curve, Curve] => {
    const a = mix(k[0], k[1], t);
    const b = mix(k[1], k[2], t);
    const d = mix(k[2], k[3], t);
    const e = mix(a, b, t);
    const g = mix(b, d, t);
    const m = mix(e, g, t);
    return [[k[0], a, e, m], [m, g, d, k[3]]];
  };
  const right = t0 <= 0 ? c : cut(c, t0)[1];
  return t1 >= 1 ? right : cut(right, (t1 - t0) / (1 - t0))[0];
}
const drawn = (c: Curve): Pen => curveOn(pen().m(c[0].x, c[0].y), c);
const curveOn = (p: Pen, c: Curve): Pen => p.c(c[1].x, c[1].y, c[2].x, c[2].y, c[3].x, c[3].y);

/**
 * Knotwork on a grid of n by m squares. Strands run between the middles of the sides. A side in `walls` turns its two
 * strands away from each other instead of crossing them, and that is what makes one knot differ from another.
 */
function knot(n: number, m: number, u: number, walls: ReadonlySet<string>, width: number, edge: number): Mark[] {
  const mod = (v: number, k: number) => ((v % k) + k) % k;
  // A side is named by its upper or left end: h for a level side, v for an upright one.
  const wall = (kind: string, i: number, j: number) => walls.has(`${kind}${mod(i, n)},${mod(j, m)}`);
  const base: Mark[] = [];
  const over: Mark[] = [];
  for (let j = 0; j < m; j++) {
    for (let i = 0; i < n; i++) {
      // Four strands cut the corners of each square: top to right, right to bottom, bottom to left, left to top.
      const sides = [
        { k: 'h', i, j, x: i + 0.5, y: j, nx: 0, ny: 1 },
        { k: 'v', i: i + 1, j, x: i + 1, y: j + 0.5, nx: -1, ny: 0 },
        { k: 'h', i, j: j + 1, x: i + 0.5, y: j + 1, nx: 0, ny: -1 },
        { k: 'v', i, j, x: i, y: j + 0.5, nx: 1, ny: 0 },
      ];
      for (let q = 0; q < 4; q++) {
        const a = sides[q];
        const b = sides[(q + 1) % 4];
        const dir = { x: Math.sign(b.x - a.x), y: Math.sign(b.y - a.y) };
        const wa = wall(a.k, a.i, a.j);
        const wb = wall(b.k, b.i, b.j);
        const off = 0.2;
        const from = { x: (a.x + (wa ? a.nx * off : 0)) * u, y: (a.y + (wa ? a.ny * off : 0)) * u };
        const to = { x: (b.x + (wb ? b.nx * off : 0)) * u, y: (b.y + (wb ? b.ny * off : 0)) * u };
        const reach = 0.27 * u;
        const ta = wa ? { x: a.nx === 0 ? dir.x * 1.25 : 0, y: a.nx === 0 ? 0 : dir.y * 1.25 } : dir;
        const tb = wb ? { x: b.nx === 0 ? dir.x * 1.25 : 0, y: b.nx === 0 ? 0 : dir.y * 1.25 } : dir;
        const curve: Curve = [from, { x: from.x + ta.x * reach, y: from.y + ta.y * reach }, { x: to.x - tb.x * reach, y: to.y - tb.y * reach }, to];
        base.push(...strand(drawn(curve), width, edge, { cap: 'round' }));
        const falls = dir.x * dir.y > 0;
        // Both halves of a crossing run a hair past its middle, and the body a little further than the edge at each end,
        // so no line shows where the pieces meet.
        const half = (c: Curve, dx: number, dy: number) => {
          const start = (hair: number) => pen().m(c[0].x - dx * hair, c[0].y - dy * hair).l(c[0].x, c[0].y);
          over.push(trace(curveOn(start(0.5), part(c, 0, 0.36)), width, 1), trace(curveOn(start(1.2), part(c, 0, 0.42)), Math.max(0.1, width - edge * 2), 2));
        };
        if (!wa && falls === (a.k === 'h')) half(curve, dir.x, dir.y);
        if (!wb && falls === (b.k === 'h')) half([curve[3], curve[2], curve[1], curve[0]], -dir.x, -dir.y);
      }
    }
  }
  // All bodies go over all edges, or the round ends of one piece would show on the next.
  const split = (list: Mark[]) => [...list.filter((k) => k.stroke === 1), ...list.filter((k) => k.stroke === 2)];
  return [...split(base), ...split(over)];
}

const weaves: PatternDef[] = [
  {
    id: 'basket-weave', loose: true, label: 'Basket weave', group: 'Weaves and knots', tags: 'plain over under strips', colors: [C.cocoa, C.sand, C.tan],
    uses: { tile: [56, 12, 200], gap: [4, 0, 24, 0.5] },
    cell: ({ tile: s, gap }) => {
      const m = s / 2;
      const g = gap / 2;
      const marks: Mark[] = [];
      for (const [x, y] of [[0, 0], [m, m]]) marks.push(rect(x - g, y + g, m + gap, m - gap, 1), rect(x + m + g, y - g, m - gap, m + gap, 2));
      return { w: s, h: s, marks };
    },
  },
  {
    id: 'twill-weave', loose: true, label: 'Twill weave', group: 'Weaves and knots', tags: 'denim carbon fibre diagonal', colors: [C.navy, C.denim, C.sky],
    uses: { tile: [56, 16, 200], gap: [2.5, 0, 12, 0.5] },
    cell: ({ tile: s, gap }) => {
      const u = s / 4;
      const marks: Mark[] = [];
      for (let k = 0; k < 4; k++) marks.push(rect(k * u + gap / 2, k * u + gap / 2, 2 * u - gap, u - gap, 1), rect(k * u + gap / 2, (k + 1) * u + gap / 2, u - gap, 2 * u - gap, 2));
      return { w: s, h: s, marks };
    },
  },
  {
    id: 'rattan', label: 'Rattan cane', group: 'Weaves and knots', tags: 'webbing vienna chair wicker', colors: [C.cocoa, C.tan, C.sand],
    uses: { tile: [48, 14, 160], stroke: [4, 0.5, 20, 0.5] },
    cell: ({ tile: s, stroke }) => {
      const marks: Mark[] = [];
      const cane = (pts: number[], chain: readonly [number, number], c: Role) => marks.push(line(pts, stroke * 1.55, 0, { chain }), line(pts, stroke, c, { chain }));
      cane([0, 0, s, s], [1, 1], 1);
      cane([0, s, s, 0], [1, -1], 1);
      for (const at of [-stroke * 0.8, stroke * 0.8]) cane([0, at, s, at], [1, 0], 2);
      for (const at of [-stroke * 0.8, stroke * 0.8]) cane([at, 0, at, s], [0, 1], 2);
      // Bring the level canes back over the upright ones at two of the four crossings.
      for (const [x, y] of [[-1, -1], [1, 1]]) marks.push(line([x * stroke * 0.8 - stroke * 0.85, y * stroke * 0.8, x * stroke * 0.8 + stroke * 0.85, y * stroke * 0.8], stroke * 1.55, 0), line([x * stroke * 0.8 - stroke * 0.87, y * stroke * 0.8, x * stroke * 0.8 + stroke * 0.87, y * stroke * 0.8], stroke, 2));
      return { w: s, h: s, marks };
    },
  },
  {
    id: 'knit', loose: true, label: 'Knitted stitches', group: 'Weaves and knots', tags: 'wool jumper sweater nordic', colors: [C.wine, C.brick, C.paper],
    uses: { tile: [18, 6, 60] },
    cell: ({ tile: u }) => {
      const h = u * 0.82;
      // A small Nordic motif: 1 is a stitch in the second colour.
      const chart = ['00000000', '00010000', '00111000', '01101100', '00111000', '00010000', '00000000', '10101010'];
      const marks: Mark[] = [];
      chart.forEach((row, j) => {
        for (let i = 0; i < 8; i++) {
          const c: Role = row[i] === '1' ? 2 : 1;
          const x = (i + 0.5) * u;
          const y = j * h;
          for (const side of [-1, 1]) {
            const a = side * u;
            marks.push(shape(pen().m(x + a * 0.03, y + h * 1.12).c(x + a * 0.02, y + h * 0.7, x + a * 0.16, y + h * 0.28, x + a * 0.42, y + h * 0.02).c(x + a * 0.5, y + h * 0.2, x + a * 0.5, y + h * 0.5, x + a * 0.42, y + h * 0.66).c(x + a * 0.3, y + h * 0.86, x + a * 0.14, y + h * 1.02, x + a * 0.03, y + h * 1.12).z(), c));
          }
        }
      });
      return { w: u * 8, h: h * 8, marks };
    },
  },
  {
    id: 'rings-linked', label: 'Interlocked rings', group: 'Weaves and knots', tags: 'chainmail chain links', colors: [C.mist, C.navy, C.mustard],
    uses: { tile: [56, 16, 200], stroke: [8, 2, 30, 0.5] },
    cell: ({ tile: s, stroke }) => {
      const r = s * 0.62;
      const edge = Math.min(1.5, stroke / 4);
      const marks: Mark[] = [ring(s / 2, s / 2, r, stroke, 1), ring(s / 2, s / 2, r, stroke - edge * 2, 2)];
      // Going around a ring, it passes over at one crossing and under at the next.
      const a = (Math.acos(s / (2 * r)) * 180) / Math.PI;
      const reach = ((stroke / r) * 180) / Math.PI;
      const arcs = (more: number, width: number, c: Role) => [0, 1, 2, 3].map((k) => trace(pen().arc(s / 2, s / 2, r, k * 90 - a - reach - more, k * 90 - a + reach + more), width, c));
      return { w: s, h: s, marks: [...marks, ...arcs(0, stroke, 1), ...arcs(1.5, stroke - edge * 2, 2)] };
    },
  },
  {
    id: 'celtic-knot', label: 'Celtic knot', group: 'Weaves and knots', tags: 'interlace irish knotwork', colors: [C.forest, C.ink, C.butter],
    uses: { tile: [132, 40, 400], stroke: [11, 2, 40, 0.5] },
    cell: ({ tile: s, stroke }) => {
      const u = s / 4;
      const walls = new Set(['h0,0', 'h1,0', 'v0,0', 'v0,1', 'h2,2', 'h3,2', 'v2,2', 'v2,3']);
      return { w: s, h: s, marks: knot(4, 4, u, walls, Math.min(stroke, u * 0.6), Math.min(1.75, stroke / 5)) };
    },
  },
  {
    id: 'plait', label: 'Plaited strands', group: 'Weaves and knots', tags: 'braid lattice basket', colors: [C.brick, C.wine, C.blush],
    uses: { tile: [44, 14, 160], stroke: [14, 2, 60, 0.5] },
    cell: ({ tile: s, stroke }) => ({ w: s, h: s, marks: knot(1, 1, s, new Set(), Math.min(stroke, s * 0.62), Math.min(2, stroke / 6)) }),
  },
  {
    id: 'ropes', loose: true, label: 'Ropes', group: 'Weaves and knots', tags: 'twisted cord nautical cable', colors: [C.navy, C.sand, C.tan],
    uses: { tile: [40, 12, 160], mark: [14, 3, 80], gap: [1.5, 0, 10, 0.5] },
    cell: ({ tile: w, mark: d, gap }) => {
      const h = d * 0.62;
      const x = w / 2;
      const r = d / 2;
      const lay = (y: number) => pen().m(x - r, y + h * 0.95).c(x - r * 0.9, y + h * 0.35, x - r * 0.2, y + h * 0.7, x + r * 0.55, y - h * 0.25).c(x + r * 0.95, y - h * 0.55, x + r * 1.02, y - h * 0.1, x + r, y + h * 0.05).c(x + r * 0.9, y + h * 0.65, x + r * 0.2, y + h * 0.3, x - r * 0.55, y + h * 1.25).c(x - r * 0.95, y + h * 1.55, x - r * 1.02, y + h * 1.1, x - r, y + h * 0.95).z();
      return { w, h: h * 3, marks: ([1, 1, 2] as Role[]).map((c, k) => shape(lay(k * h), c, gap > 0 ? { stroke: 0, sw: gap } : {})) };
    },
  },
];

const isometric: PatternDef[] = [
  {
    id: 'iso-cubes', loose: true, label: 'Cubes', group: 'Isometric', tags: 'tumbling blocks 3d rhombille', colors: [C.paper, C.sky, C.denim, C.navy],
    uses: { tile: [48, 10, 200], gap: [0, 0, 16, 0.5] },
    cell: ({ tile: a, gap }) => {
      const R = a / SQRT3;
      const marks: Mark[] = [];
      for (const [x, y] of [[a / 2, R], [0, R * 2.5]]) {
        const p = ngon(6, x, y, R);
        const at = (k: number) => [p[k * 2], p[k * 2 + 1]];
        const face = (list: number[][], c: Role) => {
          const pts = ([] as number[]).concat(...list);
          marks.push(gap > 0 ? poly(inset(pts, gap / 2), c) : snug(poly(pts, c)));
        };
        face([at(0), at(1), [x, y], at(5)], 1);
        face([at(5), [x, y], at(3), at(4)], 2);
        face([at(1), at(2), at(3), [x, y]], 3);
      }
      return { w: a, h: R * 3, marks };
    },
  },
  {
    id: 'iso-rooms', label: 'Open boxes', group: 'Isometric', tags: '3d hollow cubes inside', colors: [C.butter, C.mustard, C.orange, C.brick],
    uses: { tile: [64, 16, 240] },
    cell: ({ tile: a }) => {
      const R = a / SQRT3;
      const marks: Mark[] = [];
      for (const [x, y] of [[a / 2, R], [0, R * 2.5]]) {
        const p = ngon(6, x, y, R);
        const at = (k: number, by = 1) => [x + (p[k * 2] - x) * by, y + (p[k * 2 + 1] - y) * by];
        const face = (list: number[][], c: Role) => marks.push(snug(poly(([] as number[]).concat(...list), c)));
        face([at(0), at(1), [x, y], at(5)], 1);
        face([at(5), [x, y], at(3), at(4)], 2);
        face([at(1), at(2), at(3), [x, y]], 3);
        // A smaller box cut into the corner that faces the viewer, lit the other way round.
        const k = 0.5;
        face([at(0, k), at(1, k), [x, y], at(5, k)], 3);
        face([at(5, k), [x, y], at(3, k), at(4, k)], 1);
        face([at(1, k), at(2, k), at(3, k), [x, y]], 2);
      }
      return { w: a, h: R * 3, marks };
    },
  },
  {
    id: 'iso-city', label: 'City blocks', group: 'Isometric', tags: '3d towers columns buildings skyline', colors: [C.paper, C.mint, C.sea, C.forest], seeded: true,
    uses: { tile: [44, 12, 160], gap: [1, 0, 10, 0.5] },
    cell: ({ tile: a, gap, rand }) => {
      const n = 4;
      const rows = 8;
      const half = a / SQRT3 / 2;
      const marks: Mark[] = [];
      // Towers of four heights on a diamond grid. The nearer one is painted later and hides the foot of the one behind.
      for (let j = 0; j < rows; j++) {
        for (let i = 0; i < n; i++) {
          const x = (i + (j % 2) / 2) * a;
          const y = j * half;
          const top = y - a * (0.35 + Math.floor(rand() * 4) * 0.34);
          const face = (pts: number[], c: Role) => marks.push(gap > 0 ? poly(pts, c, { z: y, stroke: 0, sw: gap, join: 'round' }) : snug(poly(pts, c, { z: y })));
          face([x - a / 2, top, x, top + half, x, y + half, x - a / 2, y], 2);
          face([x, top + half, x + a / 2, top, x + a / 2, y, x, y + half], 3);
          face([x, top - half, x + a / 2, top, x, top + half, x - a / 2, top], 1);
        }
      }
      return { w: a * n, h: half * rows, marks, stacked: true };
    },
  },
  {
    id: 'iso-frames', label: 'Cube frames', group: 'Isometric', tags: '3d outline wireframe', colors: [C.navy, C.sky, C.denim],
    uses: { tile: [56, 14, 240], stroke: [2, 0.5, 14, 0.5] },
    cell: ({ tile: a, stroke }) => {
      const R = a / SQRT3;
      const marks: Mark[] = [];
      for (const [x, y] of [[a / 2, R], [0, R * 2.5]]) {
        const p = ngon(6, x, y, R * 0.84);
        const six = ngon(6, x, y, R * 0.84);
        const inner = pen();
        for (const k of [1, 3, 5]) inner.m(x, y).l(p[k * 2], p[k * 2 + 1]);
        const back = pen();
        for (const k of [0, 2, 4]) back.m(x, y).l(p[k * 2], p[k * 2 + 1]);
        marks.push(trace(back, stroke / 2, 2), trace(inner, stroke, 1, { cap: 'round' }), outline(six, stroke, 1, { join: 'round' }));
      }
      return { w: a, h: R * 3, marks };
    },
  },
  {
    id: 'iso-tribars', loose: true, label: 'Impossible triangles', group: 'Isometric', tags: '3d penrose tribar illusion', colors: [C.cream, C.coral, C.brick, C.wine],
    uses: { tile: [72, 20, 260] },
    cell: ({ tile: a }) => {
      const h = (a * SQRT3) / 2;
      const u = (a * 0.86) / 6.6;
      const hole = 2;
      // One face in steps along the two slanted axes. Turned twice by a third it gives the other two, and each one
      // runs in front of the next, so the triangle could not be built.
      const face = [0, 0, hole + 1, 0, -2, hole + 3, -1, hole + 3, hole + 3, -1, 0, -1];
      const bar = (x: number, y: number) =>
        ([1, 2, 3] as Role[]).map((c, k) => {
          const pts: number[] = [];
          for (let i = 0; i < face.length; i += 2) {
            let [p, q] = [face[i], face[i + 1]];
            for (let t = 0; t < k; t++) [p, q] = [hole - p - q, p];
            pts.push(x + (p - hole / 3 + (q - hole / 3) / 2) * u, y - (q - hole / 3) * (SQRT3 / 2) * u);
          }
          return snug(poly(pts, c));
        });
      return { w: a, h: h * 2, marks: [...bar(a / 2, h * 0.6), ...bar(0, h * 1.6)] };
    },
  },
];

const halftones: PatternDef[] = [
  {
    id: 'halftone-fade', label: 'Halftone fade', group: 'Halftone', tags: 'dots gradient comic', colors: [C.butter, C.brick],
    uses: { tile: [14, 4, 60], mark: [12.5, 2, 80, 0.5] },
    cell: ({ tile: s, mark }) => {
      const n = 14;
      const marks: Mark[] = [];
      for (let k = 0; k < n; k++) {
        const r = (mark / 2) * (0.08 + 0.92 * (0.5 - 0.5 * Math.cos((TAU * (k + 0.5)) / n)));
        marks.push(disc(k % 2 === 0 ? 0 : s / 2, ((k + 0.5) * s) / 2, r, 1));
      }
      return { w: s, h: (n * s) / 2, marks };
    },
  },
  {
    id: 'halftone-waves', label: 'Halftone clouds', group: 'Halftone', tags: 'dots soft blobs', colors: [C.paper, C.indigo],
    uses: { tile: [12, 4, 48], mark: [14, 2, 60, 0.5] },
    cell: ({ tile: s, mark }) => {
      const n = 14;
      const marks: Mark[] = [];
      for (let j = 0; j < n; j++) {
        for (let i = 0; i < n; i++) {
          const u = i / n;
          const v = j / n;
          const high = 0.5 + 0.27 * Math.sin(TAU * u + 1.2 * Math.sin(TAU * v)) + 0.23 * Math.cos(TAU * (v - u) + 0.6);
          const r = (mark / 2) * Math.max(0.06, Math.min(1, high));
          marks.push(disc((i + 0.5) * s, (j + 0.5) * s, r, 1));
        }
      }
      return { w: s * n, h: s * n, marks };
    },
  },
  {
    id: 'halftone-lines', label: 'Halftone lines', group: 'Halftone', tags: 'engraving swelling banknote', colors: [C.cream, C.navy],
    uses: { tile: [12, 4, 60], mark: [10, 1, 56, 0.5] },
    cell: ({ tile: s, mark }) => {
      const w = 160;
      const rows = 8;
      const marks: Mark[] = [];
      for (let k = 0; k < rows; k++) {
        const y = (k + 0.5) * s;
        const thick = (x: number) => (mark / 2) * (0.1 + 0.9 * (0.5 + 0.5 * Math.sin(TAU * (x / w) + 1.3 * Math.sin((TAU * k) / rows)))) ;
        const top: Point[] = [];
        for (let i = 0; i < 12; i++) top.push({ x: (i * w) / 12, y: y - thick((i * w) / 12) });
        const upper = smooth(top, false, { x: w, y: 0 });
        const p = pen().m(-0.4, upper.xy[1]).l(0, upper.xy[1]);
        p.ops += upper.ops.slice(1);
        p.xy = p.xy.concat(upper.xy.slice(2));
        const end = upper.xy.slice(-2);
        p.l(w + 0.4, end[1]).l(w + 0.4, 2 * y - end[1]).l(w, 2 * y - end[1]);
        for (let i = upper.xy.length - 2; i >= 6; i -= 6) p.c(upper.xy[i - 2], 2 * y - upper.xy[i - 1], upper.xy[i - 4], 2 * y - upper.xy[i - 3], upper.xy[i - 6], 2 * y - upper.xy[i - 5]);
        marks.push(shape(p.l(-0.4, 2 * y - upper.xy[1]).z(), 1));
      }
      return { w, h: rows * s, marks };
    },
  },
  {
    id: 'halftone-squares', loose: true, label: 'Square fade', group: 'Halftone', tags: 'pixels diamonds gradient', colors: [C.teal, C.paper, C.butter],
    uses: { tile: [18, 5, 60], mark: [17, 2, 60, 0.5] },
    cell: ({ tile: s, mark }) => {
      const n = 12;
      const marks: Mark[] = [];
      for (let k = 0; k < n; k++) {
        const t = 0.5 - 0.5 * Math.cos((TAU * (k + 0.5)) / n);
        const r = (Math.min(mark, s * 1.4) / 2) * (0.12 + 0.88 * t);
        const x = k % 2 === 0 ? 0 : s / 2;
        const y = ((k + 0.5) * s) / 2;
        marks.push(poly([x, y - r, x + r, y, x, y + r, x - r, y], k === 0 || k === n - 1 ? 2 : 1));
      }
      return { w: s, h: (n * s) / 2, marks };
    },
  },
  {
    id: 'stipple', label: 'Stipple fade', group: 'Halftone', tags: 'grain sand ink spray', colors: [C.cream, C.ink], seeded: true,
    uses: { tile: [160, 60, 400], mark: [2.5, 0.5, 12, 0.5] },
    cell: ({ tile: s, mark, rand }) => {
      const marks: Mark[] = [];
      const want = 420;
      for (let t = 0; t < want * 6 && marks.length < want; t++) {
        const y = rand();
        const dense = (0.5 - 0.5 * Math.cos(TAU * y)) ** 2;
        if (rand() > 0.03 + dense * 0.97) continue;
        marks.push(disc(rand() * s, y * s, (mark / 2) * (0.6 + rand() * 0.6), 1));
      }
      return { w: s, h: s, marks };
    },
  },
];

/** The rhombs of a five-direction tiling that repeats. */
export function penroseRhombs(p: number, q: number): { w: number; h: number; tiles: Array<{ pts: number[]; thick: boolean }> } {
  // Penrose's tiling is the picture of five sets of parallel lines whose slopes hold the golden ratio, so it never
  // repeats. Putting a fraction p/q in the place of that ratio gives a tiling of the same two rhombs that does.
  const across = [2 * q, p - q, -p, -p, p - q];
  const down = [0, p, q, -q, -p];
  // Shifts that add up to a whole number, as in the real tiling, and that keep three lines from meeting in one point.
  const shift = [0.2137, 0.3719, -0.1163, 0.4331, -0.9024];
  const dx = across.map((_, k) => Math.cos((TAU * k) / 5));
  const dy = across.map((_, k) => Math.sin((TAU * k) / 5));
  const sum = (a: number[], b: number[]) => a.reduce((t, v, k) => t + v * b[k], 0);
  const tiles: Array<{ pts: number[]; thick: boolean }> = [];
  for (let j = 0; j < 5; j++) {
    for (let k = j + 1; k < 5; k++) {
      const det = across[j] * down[k] - across[k] * down[j];
      if (det === 0) continue;
      const reach = (l: number) => Math.abs(across[l]) + Math.abs(down[l]) + 2;
      for (let nj = -reach(j); nj <= reach(j); nj++) {
        for (let nk = -reach(k); nk <= reach(k); nk++) {
          const a = nj - shift[j];
          const b = nk - shift[k];
          const u = (a * down[k] - b * down[j]) / det;
          const v = (across[j] * b - across[k] * a) / det;
          if (u < 0 || u >= 1 || v < 0 || v >= 1) continue;
          let x = 0;
          let y = 0;
          for (let l = 0; l < 5; l++) {
            const n = l === j ? nj : l === k ? nk : Math.ceil(u * across[l] + v * down[l] + shift[l]);
            x += n * dx[l];
            y += n * dy[l];
          }
          tiles.push({ pts: [x, y, x + dx[j], y + dy[j], x + dx[j] + dx[k], y + dy[j] + dy[k], x + dx[k], y + dy[k]], thick: k - j === 1 || k - j === 4 });
        }
      }
    }
  }
  return { w: sum(across, dx), h: sum(down, dy), tiles };
}

/** The curve of a function over one repeat. Its slope is right at every point, so few points are enough. */
function graph(fn: (t: number) => number, w: number, n: number): Pen {
  const slope = (t: number) => (fn(t + 1e-4) - fn(t - 1e-4)) / 2e-4;
  const p = pen().m(0, fn(0));
  for (let i = 0; i < n; i++) {
    const [a, b] = [i / n, (i + 1) / n];
    p.c(((a * 2 + b) / 3) * w, fn(a) + slope(a) / (3 * n), ((a + b * 2) / 3) * w, fn(b) - slope(b) / (3 * n), b * w, fn(b));
  }
  return p;
}

/** Straight steps of a Hilbert curve of the given order, as grid points. */
function hilbert(order: number): Point[] {
  const out: Point[] = [];
  // (ax, ay) and (bx, by) are the sides of the square to fill. The curve enters and leaves along the second one.
  const walk = (x: number, y: number, ax: number, ay: number, bx: number, by: number, n: number): void => {
    if (n === 0) {
      out.push({ x: x + (ax + bx) / 2, y: y + (ay + by) / 2 });
      return;
    }
    walk(x, y, bx / 2, by / 2, ax / 2, ay / 2, n - 1);
    walk(x + ax / 2, y + ay / 2, ax / 2, ay / 2, bx / 2, by / 2, n - 1);
    walk(x + ax / 2 + bx / 2, y + ay / 2 + by / 2, ax / 2, ay / 2, bx / 2, by / 2, n - 1);
    walk(x + ax / 2 + bx, y + ay / 2 + by, -bx / 2, -by / 2, -ax / 2, -ay / 2, n - 1);
  };
  const n = 2 ** order;
  walk(0, 0, 0, n, n, 0, order);
  return out;
}

const maths: PatternDef[] = [
  {
    id: 'truchet', label: 'Truchet arcs', group: 'Curves from maths', tags: 'random loops quarter circles', colors: [C.navy, C.sea], seeded: true,
    uses: { tile: [26, 8, 120], stroke: [6, 0.5, 40, 0.5] },
    cell: ({ tile: s, stroke, rand }) => {
      const n = 6;
      const marks: Mark[] = [];
      for (let j = 0; j < n; j++) {
        for (let i = 0; i < n; i++) {
          const [x, y] = [i * s, j * s];
          const p = pen();
          // Arcs run a hair past the square, so they meet the next arc without a gap.
          if (rand() < 0.5) p.arc(x, y, s / 2, -1, 91).arc(x + s, y + s, s / 2, 179, 271);
          else p.arc(x + s, y, s / 2, 89, 181).arc(x, y + s, s / 2, 269, 361);
          marks.push(trace(p, stroke, 1));
        }
      }
      return { w: s * n, h: s * n, marks };
    },
  },
  {
    id: 'truchet-rails', label: 'Truchet rails', group: 'Curves from maths', tags: 'random tracks parallel arcs', colors: [C.cream, C.brick, C.teal], seeded: true,
    uses: { tile: [48, 16, 160], stroke: [3, 0.5, 20, 0.5] },
    cell: ({ tile: s, stroke, rand }) => {
      const n = 4;
      const marks: Mark[] = [];
      for (let j = 0; j < n; j++) {
        for (let i = 0; i < n; i++) {
          const [x, y] = [i * s, j * s];
          const flip = rand() < 0.5;
          const corner = (cx: number, cy: number, from: number, clear: boolean) => {
            if (clear) marks.push(shape(pen().m(cx, cy).arc(cx, cy, (s * 5) / 6 + stroke / 2, from, from + 90, true).z(), 0));
            for (let k = 0; k < 3; k++) marks.push(trace(pen().arc(cx, cy, (s * (k * 2 + 1)) / 6, from - 0.6, from + 90.6), stroke, k === 1 ? 2 : 1));
          };
          // The first corner is drawn whole and the second one cleared out of it.
          if (flip) {
            corner(x, y, 0, false);
            corner(x + s, y + s, 180, true);
          } else {
            corner(x + s, y, 90, false);
            corner(x, y + s, 270, true);
          }
        }
      }
      return { w: s * n, h: s * n, marks };
    },
  },
  {
    id: 'truchet-triangles', label: 'Truchet triangles', group: 'Curves from maths', tags: 'random diagonal half squares', colors: [C.butter, C.ink], seeded: true,
    uses: { tile: [30, 8, 120] },
    cell: ({ tile: s, rand }) => {
      const n = 6;
      const marks: Mark[] = [];
      for (let j = 0; j < n; j++) {
        for (let i = 0; i < n; i++) {
          const [x, y] = [i * s, j * s];
          const corners = [[x, y], [x + s, y], [x + s, y + s], [x, y + s]];
          const from = Math.floor(rand() * 4);
          marks.push(poly(([] as number[]).concat(corners[from], corners[(from + 1) % 4], corners[(from + 2) % 4]), 1));
        }
      }
      return { w: s * n, h: s * n, marks };
    },
  },
  {
    id: 'guilloche', label: 'Guilloche', group: 'Curves from maths', tags: 'banknote security certificate engine turned', colors: [C.paper, C.teal, C.clay],
    uses: { tile: [88, 24, 300], stroke: [0.75, 0.25, 4, 0.25] },
    cell: ({ tile: h, stroke }) => {
      const w = h * 2;
      const marks: Mark[] = [];
      const strands = 8;
      const band = (mid: number, amp: number, c: Role, waves: number) => {
        for (let k = 0; k < strands; k++) marks.push(trace(graph((t) => mid + amp * (0.62 + 0.38 * Math.cos(2 * TAU * t)) * Math.sin(TAU * (waves * t + k / strands)), w, 20), stroke, c, ACROSS));
      };
      band(h / 2, h * 0.46, 1, 3);
      band(h, h * 0.3, 2, 4);
      return { w, h, marks };
    },
  },
  {
    id: 'rosettes', loose: true, label: 'Rosettes', group: 'Curves from maths', tags: 'spirograph rose circles', colors: [C.navy, C.butter, C.sky],
    uses: { tile: [96, 30, 300], stroke: [1, 0.25, 6, 0.25] },
    cell: ({ tile: s, stroke }) => {
      const marks: Mark[] = [];
      const rose = (x: number, y: number, r: number, n: number, c: Role) => marks.push(...around(n, x, y, () => ring(x, y - r / 2, r / 2, stroke, c)));
      rose(s / 2, s / 2, s * 0.5, 12, 1);
      rose(0, 0, s * 0.2, 8, 2);
      return { w: s, h: s, marks };
    },
  },
  {
    id: 'penrose', loose: true, label: 'Penrose-like rhombs', group: 'Curves from maths', tags: 'quasicrystal five fold thick thin repeating approximant', colors: [C.paper, C.teal, C.mustard],
    uses: { tile: [30, 10, 100], gap: [2, 0, 16, 0.5] },
    cell: ({ tile: a, gap }) => {
      const { w, h, tiles: rhombs } = penroseRhombs(3, 2);
      return { w: w * a, h: h * a, marks: rhombs.map((t) => (gap > 0 ? poly(inset(t.pts.map((v) => v * a), gap / 2), t.thick ? 1 : 2) : snug(poly(t.pts.map((v) => v * a), t.thick ? 1 : 2)))) };
    },
  },
  {
    id: 'hilbert', label: 'Hilbert curve', group: 'Curves from maths', tags: 'space filling fractal line maze', colors: [C.brick, C.cream],
    uses: { tile: [12, 4, 48], stroke: [4, 0.5, 24, 0.5] },
    cell: ({ tile: u, stroke }) => {
      const pts = hilbert(4);
      const n = 16;
      const xy: number[] = [];
      for (const p of pts) xy.push(p.x * u, p.y * u);
      // The curve ends one step short of the next copy of its start.
      return { w: n * u, h: n * u, marks: [line(xy.concat([(n + 0.5) * u, xy[1]]), stroke, 1, ACROSS)] };
    },
  },
  {
    id: 'sierpinski', loose: true, label: 'Sierpinski triangles', group: 'Curves from maths', tags: 'fractal', colors: [C.paper, C.indigo, C.coral],
    uses: { tile: [128, 32, 400] },
    cell: ({ tile: a }) => {
      const h = (a * SQRT3) / 2;
      const marks: Mark[] = [];
      const split = (x: number, y: number, size: number, depth: number, up: boolean, c: Role): void => {
        const t = (size * SQRT3) / 2;
        const s = up ? 1 : -1;
        if (depth === 0) {
          marks.push(poly([x, y, x + size / 2, y - t * s, x + size, y], c));
          return;
        }
        split(x, y, size / 2, depth - 1, up, c);
        split(x + size / 2, y, size / 2, depth - 1, up, c);
        split(x + size / 4, y - (t / 2) * s, size / 2, depth - 1, up, c);
      };
      split(0, h, a, 4, true, 1);
      split(a / 2, 0, a, 3, false, 2);
      split(a / 2, h * 2, a, 4, true, 1);
      split(0, h, a, 3, false, 2);
      return { w: a, h: h * 2, marks };
    },
  },
  {
    id: 'sine-lattice', label: 'Woven sines', group: 'Curves from maths', tags: 'moire interference ripple net', colors: [C.ink, C.sea, C.mustard],
    uses: { tile: [20, 6, 80], mark: [18, 1, 80], stroke: [1.25, 0.25, 8, 0.25] },
    cell: ({ tile: s, mark, stroke }) => {
      const n = 4;
      const w = s * n;
      const marks: Mark[] = [];
      for (let k = 0; k < n; k++) {
        marks.push(trace(wave(pen(), (k % 2) * (w / 2), (k + 0.5) * s, w, mark / 2), stroke, 1, ACROSS));
        const p = wave(pen(), (k % 2) * (w / 2), (k + 0.5) * s, w, mark / 2);
        marks.push(trace({ ...p, xy: p.xy.map((_, i) => p.xy[i % 2 === 0 ? i + 1 : i - 1]) } as Pen, stroke, 2, DOWN));
      }
      return { w, h: w, marks };
    },
  },
  {
    id: 'ripples', label: 'Meeting ripples', group: 'Curves from maths', tags: 'concentric circles moire interference rain', colors: [C.sky, C.navy],
    uses: { tile: [96, 30, 300], stroke: [1.25, 0.25, 8, 0.25], gap: [8, 2, 40, 0.5] },
    cell: ({ tile: s, stroke, gap }) => {
      const marks: Mark[] = [];
      for (let r = gap; r <= s * 0.72 && marks.length < 80; r += gap) marks.push(ring(s / 2, s / 2, r, stroke, 1));
      return { w: s, h: s, marks };
    },
  },
];

export const WOVEN: PatternDef[] = [...weaves, ...isometric, ...halftones, ...maths];

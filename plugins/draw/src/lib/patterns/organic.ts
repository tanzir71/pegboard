// Patterns that start from a seed: blobs, stone and skins, memphis shapes, contour lines and circuits.
import { snug } from './basic';
import { C, type PatternDef } from './define';
import type { Point } from '../geometry';
import { TAU, disc, line, ngon, pen, poly, rect, ring, shape, trace, turned, type Mark, type Pen, type Role } from './marks';
import { contours, field, flat, patchesFor, relaxed, rounded, smooth, spreadPoints, thinned, voronoi, wrapDistance } from './torus';

const ACROSS = { chain: [1, 0] } as const;
const DOWN = { chain: [0, 1] } as const;
const ROUND = { cap: 'round', join: 'round' } as const;

/** A lumpy closed shape around a point: a circle with a few slow waves in its edge. */
function lump(x: number, y: number, r: number, rand: () => number, corners = 10, wobble = 0.3): Pen {
  const waves = [2, 3, 4].map((n) => ({ n, phase: rand() * TAU, size: (wobble * (0.5 + rand())) / n }));
  const pts: Point[] = [];
  for (let k = 0; k < corners; k++) {
    const a = (k / corners) * TAU;
    const d = r * waves.reduce((t, w) => t + w.size * Math.cos(w.n * a + w.phase), 1);
    pts.push({ x: x + d * Math.cos(a), y: y + d * Math.sin(a) });
  }
  return smooth(pts, true);
}

const pick = <T,>(list: readonly T[], rand: () => number): T => list[Math.min(list.length - 1, Math.floor(rand() * list.length))];
const inks: readonly Role[] = [1, 2, 3];

const organic: PatternDef[] = [
  {
    id: 'terrazzo', loose: true, label: 'Terrazzo', group: 'Blobs and stone', tags: 'chips marble floor speckle', colors: [C.paper, C.clay, C.forest, C.mustard], seeded: true,
    uses: { tile: [220, 80, 500], mark: [26, 6, 90] },
    cell: ({ tile: s, mark, rand }) => {
      const marks: Mark[] = [];
      const laid: Array<Point & { r: number }> = [];
      // Large chips go down first and small ones fill the room between them.
      for (const [part, tries] of [[1, 160], [0.6, 260], [0.32, 420], [0.14, 420]] as const) {
        for (let t = 0; t < tries; t++) {
          const r = (mark / 2) * part * (0.8 + rand() * 0.4);
          const p = { x: rand() * s, y: rand() * s };
          if (laid.some((q) => wrapDistance(p, q, s, s) < q.r + r + mark * 0.05)) continue;
          laid.push({ ...p, r });
          const n = 4 + Math.floor(rand() * 3);
          const from = rand() * TAU;
          const pts: number[] = [];
          for (let k = 0; k < n; k++) {
            const a = from + ((k + (rand() - 0.5) * 0.7) / n) * TAU;
            const d = r * (0.72 + rand() * 0.28);
            pts.push(p.x + d * Math.cos(a), p.y + d * Math.sin(a));
          }
          marks.push(poly(pts, pick(inks, rand)));
        }
      }
      return { w: s, h: s, marks };
    },
  },
  {
    id: 'blobs', loose: true, label: 'Loose blobs', group: 'Blobs and stone', tags: 'organic matisse shapes', colors: [C.blush, C.coral, C.teal, C.butter], seeded: true,
    uses: { tile: [220, 80, 500], mark: [62, 10, 160] },
    cell: ({ tile: s, mark, rand }) => ({ w: s, h: s, marks: relaxed(spreadPoints(9, s, s, rand), s, s, 1).map((p, i) => shape(lump(p.x, p.y, (mark / 2) * (0.7 + rand() * 0.45), rand, 10, 0.55), inks[i % 3])) }),
  },
  {
    id: 'pebbles', loose: true, label: 'Pebbles', group: 'Blobs and stone', tags: 'cobbles stones river voronoi', colors: [C.cocoa, C.sand, C.stone, C.tan], seeded: true,
    uses: { tile: [220, 80, 500], gap: [6, 0, 30, 0.5] },
    cell: ({ tile: s, gap, rand }) => ({ w: s, h: s, marks: voronoi(relaxed(spreadPoints(26, s, s, rand, 6), s, s, 2), s, s, gap).filter((c) => c.length > 2).map((c) => shape(rounded(c, 0.9), pick(inks, rand))) }),
  },
  {
    id: 'camouflage', label: 'Camouflage', group: 'Blobs and stone', tags: 'army patches', colors: ['#B9B58D', C.olive, '#4E5A3C', '#2F3429'], seeded: true,
    uses: { tile: [220, 80, 500] },
    cell: ({ tile: s, rand }) => ({ w: s, h: s, marks: ([[1, 0.46, 3], [2, 0.32, 3], [3, 0.16, 4]] as const).map(([c, share, detail]) => patchesFor(share, detail, s, s, rand).map((p) => shape(p, c))).reduce<Mark[]>((a, b) => a.concat(b), []) }),
  },
  {
    id: 'cow', label: 'Cow patches', group: 'Blobs and stone', tags: 'dalmatian spots animal skin', colors: [C.white, C.ink], seeded: true,
    uses: { tile: [220, 80, 500] },
    cell: ({ tile: s, rand }) => ({ w: s, h: s, marks: patchesFor(0.42, 3, s, s, rand, 40).map((p) => shape(p, 1)) }),
  },
  {
    id: 'leopard', loose: true, label: 'Leopard', group: 'Blobs and stone', tags: 'animal skin rosettes', colors: ['#E3B878', '#3B2A20', '#B97B3C'], seeded: true,
    uses: { tile: [220, 80, 500], mark: [28, 8, 70] },
    cell: ({ tile: s, mark, rand }) => {
      const marks: Mark[] = [];
      const pts = relaxed(spreadPoints(34, s, s, rand, 6), s, s, 1);
      for (const p of pts) {
        const r = (mark / 2) * (0.75 + rand() * 0.4);
        marks.push(shape(lump(p.x, p.y, r * 0.72, rand, 7, 0.3), 2));
        // Two or three dark patches sit around each spot.
        const n = 2 + Math.floor(rand() * 2);
        const from = rand() * TAU;
        for (let k = 0; k < n; k++) {
          const a0 = from + (k * TAU) / n;
          const a1 = a0 + (TAU / n) * (0.62 + rand() * 0.16);
          const rim: Point[] = [];
          for (let i = 0; i <= 3; i++) {
            const a = a0 + ((a1 - a0) * i) / 3;
            const d = r * (0.98 + rand() * 0.16);
            rim.push({ x: p.x + d * Math.cos(a), y: p.y + d * Math.sin(a) });
          }
          for (let i = 3; i >= 0; i--) {
            const a = a0 + ((a1 - a0) * i) / 3;
            const d = r * (0.56 + rand() * 0.12);
            rim.push({ x: p.x + d * Math.cos(a), y: p.y + d * Math.sin(a) });
          }
          marks.push(shape(smooth(rim, true), 1));
        }
      }
      for (const q of spreadPoints(40, s, s, rand, 3)) if (!pts.some((p) => wrapDistance(p, q, s, s) < mark * 0.72)) marks.push(shape(lump(q.x, q.y, mark * 0.1, rand, 5), 1));
      return { w: s, h: s, marks };
    },
  },
  {
    id: 'giraffe', loose: true, label: 'Giraffe', group: 'Blobs and stone', tags: 'animal skin cracked patches', colors: ['#F3E2BF', '#A8652B', '#8A4F21'], seeded: true,
    uses: { tile: [220, 80, 500], gap: [9, 1, 40, 0.5] },
    cell: ({ tile: s, gap, rand }) => ({ w: s, h: s, marks: voronoi(relaxed(spreadPoints(18, s, s, rand, 4), s, s, 1), s, s, gap).filter((c) => c.length > 2).map((c) => shape(rounded(c, 0.42), rand() < 0.65 ? 1 : 2)) }),
  },
  {
    id: 'voronoi', label: 'Voronoi cells', group: 'Blobs and stone', tags: 'cracks network mosaic soap', colors: [C.mist, C.indigo], seeded: true,
    uses: { tile: [220, 80, 500], stroke: [2, 0.25, 16, 0.25] },
    cell: ({ tile: s, stroke, rand }) => {
      const marks: Mark[] = [];
      const seen = new Set<string>();
      const m = (v: number) => Math.round((((v % s) + s) % s) * 100) % Math.round(s * 100);
      for (const c of voronoi(spreadPoints(26, s, s, rand, 5), s, s)) {
        c.forEach((a, i) => {
          const b = c[(i + 1) % c.length];
          // Two cells share every side. Its middle, wrapped into the cell, says which side it is.
          const key = `${m((a.x + b.x) / 2)},${m((a.y + b.y) / 2)}`;
          if (seen.has(key)) return;
          seen.add(key);
          marks.push(line([a.x, a.y, b.x, b.y], stroke, 1, { cap: 'round' }));
        });
      }
      return { w: s, h: s, marks };
    },
  },
  {
    id: 'stained-glass', loose: true, label: 'Stained glass', group: 'Blobs and stone', tags: 'voronoi mosaic lead window', colors: [C.ink, C.mustard, C.teal, C.coral], seeded: true,
    uses: { tile: [220, 80, 500], gap: [5, 0, 24, 0.5] },
    cell: ({ tile: s, gap, rand }) => ({ w: s, h: s, marks: voronoi(spreadPoints(24, s, s, rand, 6), s, s, gap).filter((c) => c.length > 2).map((c) => poly(flat(c), pick(inks, rand))) }),
  },
];

/** A wavy line of n half waves around a point. */
const squiggle = (x: number, y: number, length: number, n: number, height: number): Pen => {
  const pts: Point[] = [];
  const p = pen().m(x - length / 2, y);
  const step = length / n;
  for (let k = 0; k < n; k++) {
    const x0 = x - length / 2 + k * step;
    const up = k % 2 === 0 ? -1 : 1;
    p.c(x0 + step * 0.36, y + up * height * 0.66, x0 + step * 0.64, y + up * height * 0.66, x0 + step, y);
    pts.push({ x: x0, y });
  }
  return p;
};

const memphis: PatternDef[] = [
  {
    id: 'memphis', loose: true, label: 'Memphis mix', group: 'Memphis shapes', tags: 'eighties party geometric', colors: [C.paper, C.coral, C.teal, C.mustard], seeded: true,
    uses: { tile: [260, 100, 600], mark: [30, 8, 90], stroke: [4, 1, 16, 0.5] },
    cell: ({ tile: s, mark, stroke, rand }) => {
      const marks: Mark[] = [];
      const pts = relaxed(spreadPoints(20, s, s, rand, 10), s, s, 2);
      pts.forEach((p, i) => {
        const c = inks[i % 3];
        const r = mark / 2;
        const angle = Math.floor(rand() * 8) * 45 + 15;
        const add = (...list: Mark[]) => marks.push(...list.map((k) => turned(k, angle, p.x, p.y)));
        switch (i % 8) {
          case 0: add(trace(squiggle(p.x, p.y, mark * 1.7, 4, mark * 0.3), stroke, c, ROUND)); break;
          case 1: add(ring(p.x, p.y, r * 0.72, stroke, c)); break;
          case 2: add(poly(ngon(3, p.x, p.y, r * 0.9), c)); break;
          case 3: add(line([p.x - r * 1.1, p.y, p.x - r * 0.55, p.y - r * 0.6, p.x, p.y, p.x + r * 0.55, p.y - r * 0.6, p.x + r * 1.1, p.y], stroke, c, ROUND)); break;
          case 4: add(shape(pen().arc(p.x, p.y, r * 0.95, 0, 180).z(), c)); break;
          case 5: add(...[-1, 0, 1].reduce<Mark[]>((a, x) => a.concat([-1, 0, 1].map((y) => disc(p.x + x * r * 0.6, p.y + y * r * 0.6, r * 0.13, c))), [])); break;
          case 6: add(trace(pen().m(p.x - r * 0.6, p.y).l(p.x + r * 0.6, p.y).m(p.x, p.y - r * 0.6).l(p.x, p.y + r * 0.6), stroke, c, ROUND)); break;
          default: add(...[-1, 0, 1].map((k) => line([p.x - r * 0.8, p.y + k * stroke * 2, p.x + r * 0.8, p.y + k * stroke * 2], stroke, c, { cap: 'round' })));
        }
      });
      return { w: s, h: s, marks };
    },
  },
  {
    id: 'squiggles', loose: true, label: 'Squiggles', group: 'Memphis shapes', tags: 'wavy lines doodle', colors: [C.butter, C.navy, C.coral, C.teal], seeded: true,
    uses: { tile: [220, 80, 500], mark: [48, 10, 120], stroke: [5, 1, 20, 0.5] },
    cell: ({ tile: s, mark, stroke, rand }) => ({ w: s, h: s, marks: relaxed(spreadPoints(18, s, s, rand, 10), s, s, 2).map((p, i) => turned(trace(squiggle(p.x, p.y, mark, 4, mark * 0.2), stroke, inks[i % 3], ROUND), rand() * 180, p.x, p.y)) }),
  },
  {
    id: 'sprinkles', loose: true, label: 'Sprinkles', group: 'Memphis shapes', tags: 'confetti cake short lines', colors: [C.blush, C.coral, C.teal, C.white], seeded: true,
    uses: { tile: [200, 80, 500], mark: [15, 4, 60], stroke: [4.5, 1, 20, 0.5] },
    cell: ({ tile: s, mark, stroke, rand }) => ({
      w: s, h: s,
      marks: relaxed(spreadPoints(60, s, s, rand, 5), s, s, 1).map((p, i) => {
        const a = rand() * Math.PI;
        const [x, y] = [(Math.cos(a) * mark) / 2, (Math.sin(a) * mark) / 2];
        return line([p.x - x, p.y - y, p.x + x, p.y + y], stroke, inks[i % 3], { cap: 'round' });
      }),
    }),
  },
  {
    id: 'confetti', loose: true, label: 'Paper confetti', group: 'Memphis shapes', tags: 'party triangles squares dots', colors: [C.navy, C.butter, C.coral, C.sea], seeded: true,
    uses: { tile: [220, 80, 500], mark: [11, 3, 40, 0.5] },
    cell: ({ tile: s, mark, rand }) => ({
      w: s, h: s,
      marks: spreadPoints(70, s, s, rand, 5).map((p, i) => {
        const c = inks[i % 3];
        const r = (mark / 2) * (0.65 + rand() * 0.6);
        const kind = i % 4;
        const flatMark = kind === 0 ? disc(p.x, p.y, r * 0.8, c) : kind === 1 ? poly(ngon(3, p.x, p.y, r * 1.1), c) : kind === 2 ? rect(p.x - r * 0.8, p.y - r * 0.8, r * 1.6, r * 1.6, c) : rect(p.x - r * 1.3, p.y - r * 0.4, r * 2.6, r * 0.8, c);
        return turned(flatMark, rand() * 360, p.x, p.y);
      }),
    }),
  },
  {
    id: 'bauhaus', label: 'Bauhaus blocks', group: 'Memphis shapes', tags: 'geometric quarter circles modern poster', colors: [C.cream, C.brick, C.navy, C.mustard], seeded: true,
    uses: { tile: [56, 16, 160] },
    cell: ({ tile: s, rand }) => {
      const n = 4;
      const marks: Mark[] = [];
      for (let j = 0; j < n; j++) {
        for (let i = 0; i < n; i++) {
          const [x, y] = [i * s, j * s];
          const m = s / 2;
          const turn = Math.floor(rand() * 4) * 90;
          const ground = Math.floor(rand() * 4) as Role;
          const c = ((ground + 1 + Math.floor(rand() * 3)) % 4) as Role;
          const list: Mark[] = [];
          if (ground !== 0) marks.push(snug(rect(x, y, s, s, ground)));
          const kind = Math.floor(rand() * 7);
          if (kind === 0) list.push(shape(pen().m(x, y).arc(x, y, s, 0, 90, true).z(), c));
          else if (kind === 1) list.push(disc(x + m, y + m, m * 0.99, c), disc(x + m, y + m, m * 0.45, ground));
          else if (kind === 2) list.push(shape(pen().arc(x + m, y, m, 0, 180).z(), c), shape(pen().arc(x + m, y + m, m, 0, 180).z(), c));
          else if (kind === 3) list.push(poly([x, y, x + s, y, x, y + s], c));
          else if (kind === 4) for (let k = 0; k < 3; k++) list.push(rect(x, y + (k * s) / 3, s, s / 6, c));
          else if (kind === 5) list.push(shape(pen().arc(x + m, y, m, 90, 180).l(x, y).z(), c), shape(pen().arc(x + m, y + s, m, 270, 360).l(x + s, y + s).z(), c));
          else list.push(...[1, 0.68, 0.36].map((k, q) => shape(pen().m(x, y).arc(x, y, s * k, 0, 90, true).z(), q % 2 === 0 ? c : ground)));
          marks.push(...list.map((k) => turned(k, turn, x + m, y + m)));
        }
      }
      return { w: s * n, h: s * n, marks };
    },
  },
  {
    id: 'cutouts', loose: true, label: 'Paper cut leaves', group: 'Memphis shapes', tags: 'matisse seaweed plants', colors: [C.cream, C.indigo, C.coral, C.sage], seeded: true,
    uses: { tile: [240, 80, 500], mark: [72, 16, 180] },
    cell: ({ tile: s, mark, rand }) => ({
      w: s, h: s,
      marks: relaxed(spreadPoints(8, s, s, rand, 10), s, s, 2).map((p, i) => {
        // A stem with pairs of round fingers, drawn as one outline.
        const fingers = 4;
        const r = mark / 2;
        const right: Point[] = [{ x: 0, y: r }];
        for (let k = 0; k < fingers; k++) {
          const y = r * (0.72 - (k * 1.45) / fingers);
          const out = r * (0.62 - k * 0.07);
          right.push({ x: r * 0.1, y: y + r * 0.02 }, { x: out * 0.75, y: y - r * 0.05 }, { x: out, y: y - r * 0.24 }, { x: out * 0.62, y: y - r * 0.27 }, { x: r * 0.12, y: y - r * 0.24 });
        }
        const top = { x: 0, y: -r };
        const left = right.slice(1).reverse().map((q) => ({ x: -q.x, y: q.y }));
        const pts = [...right, top, ...left].map((q) => ({ x: p.x + q.x, y: p.y + q.y }));
        return turned(shape(smooth(pts, true), inks[i % 3]), rand() * 360, p.x, p.y);
      }),
    }),
  },
];

/** Contour lines of a repeating field as strokes, joined around the cell where they run through it. */
function levelLines(fn: (u: number, v: number) => number, level: number, w: number, h: number, sw: number, c: Role, n: number): Mark[] {
  return contours(fn, level, n)
    .filter((k) => k.pts.length > 5)
    .map((k) => {
      const [i, j] = k.turn;
      const pts = thinned(k.pts, 3).map((p) => ({ x: p.x * w, y: p.y * h }));
      if (i === 0 && j === 0) return trace(smooth(pts, true), sw, c);
      const p = smooth(pts, false, { x: i * w, y: j * h });
      const flip = i < 0 || (i === 0 && j < 0);
      if (flip) p.xy = p.xy.map((_, q, all) => all[q % 2 === 0 ? all.length - 2 - q : all.length - q]);
      const di = Math.abs(i);
      const dj = flip ? -j : j;
      // A line that goes around the cell twice before it closes keeps round ends, which land on each other.
      if (di === 1 || (di === 0 && dj === 1)) return trace(p, sw, c, { chain: [di, dj], join: 'round' });
      return trace(p, sw, c, ROUND);
    });
}

const contourLines: PatternDef[] = [
  {
    id: 'topographic', label: 'Topographic lines', group: 'Contours and circuits', tags: 'map contour terrain height', colors: [C.mint, C.forest, C.sage], seeded: true,
    uses: { tile: [320, 120, 800], gap: [22, 8, 60], stroke: [1.25, 0.25, 6, 0.25] },
    cell: ({ tile: s, gap, stroke, rand }) => {
      const fn = field(rand, 2, 9);
      const step = gap / 130;
      const marks: Mark[] = [];
      for (let k = -12; k <= 12; k++) if (Math.abs(k * step) < 2.2) marks.push(...levelLines(fn, k * step + 0.013, s, s, k % 4 === 0 ? stroke * 1.7 : stroke, k % 4 === 0 ? 1 : 2, 44));
      return { w: s, h: s, marks };
    },
  },
  {
    id: 'wood-grain', label: 'Wood grain', group: 'Contours and circuits', tags: 'timber plywood knots', colors: [C.sand, C.tan, C.clay], seeded: true, turn: 90,
    uses: { tile: [320, 120, 800], gap: [11, 5, 40], stroke: [1.5, 0.25, 8, 0.25] },
    cell: ({ tile: s, gap, stroke, rand }) => {
      const h = s * 0.6;
      const rows = Math.max(4, Math.round(h / gap));
      const pitch = h / rows;
      const rough = field(rand, 2, 8);
      const near = (d: number, n: number) => ((((d + n / 2) % n) + n) % n) - n / 2;
      const knots = spreadPoints(2, s, h, rand, 8).map((p) => ({ ...p, r: pitch * (1.1 + rand() * 0.9), long: 2.2 + rand() }));
      // Every line is pushed away from the knots, most of all where it would run through one.
      const lift = (x: number, y: number) => {
        let dy = rough(x / s, y / h) * pitch * 0.9;
        for (const k of knots) {
          const away = near(y - k.y, h);
          dy += (away >= 0 ? 1 : -1) * k.r * Math.exp(-((near(x - k.x, s) / (k.r * k.long)) ** 2)) * Math.exp(-Math.abs(away) / (k.r * 2.2));
        }
        return dy;
      };
      const marks: Mark[] = [];
      const n = 28;
      for (let k = 0; k < rows; k++) {
        const pts: Point[] = [];
        for (let i = 0; i < n; i++) pts.push({ x: (i * s) / n, y: (k + 0.5) * pitch + lift((i * s) / n, (k + 0.5) * pitch) });
        marks.push(trace(smooth(pts, false, { x: s, y: 0 }), k % 3 === 0 ? stroke * 1.6 : stroke, k % 3 === 0 ? 2 : 1, { ...ACROSS, join: 'round' }));
      }
      for (const k of knots) {
        for (const by of [0.72, 0.42, 0.16]) {
          const eye: Point[] = [];
          for (let i = 0; i < 10; i++) eye.push({ x: k.x + Math.cos((i * TAU) / 10) * k.r * by * k.long * 0.75, y: k.y + rough(k.x / s, k.y / h) * pitch * 0.9 + Math.sin((i * TAU) / 10) * k.r * by });
          marks.push(by < 0.2 ? shape(smooth(eye, true), 2) : trace(smooth(eye, true), stroke, 2));
        }
      }
      return { w: s, h, marks };
    },
  },
  {
    id: 'circuit', loose: true, label: 'Circuit board', group: 'Contours and circuits', tags: 'pcb tech traces electronics', colors: ['#12433B', '#5FB79A', '#E9C46A'], seeded: true,
    uses: { tile: [18, 8, 50], stroke: [2.5, 0.5, 12, 0.5] },
    cell: ({ tile: u, stroke, rand }) => {
      const n = 18;
      const mod = (v: number) => ((v % n) + n) % n;
      const taken = new Set<number>();
      const key = (x: number, y: number) => mod(y) * n + mod(x);
      const dirs = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
      const marks: Mark[] = [];
      const pads: Mark[] = [];
      for (let t = 0; t < 400; t++) {
        let x = Math.floor(rand() * n);
        let y = Math.floor(rand() * n);
        if (taken.has(key(x, y))) continue;
        const main = Math.floor(rand() * 4) * 2;
        let d = main;
        const pts = [x, y];
        taken.add(key(x, y));
        const want = 3 + Math.floor(rand() * 9);
        for (let k = 0; k < want; k++) {
          // A track mostly keeps its way and now and then steps over by one diagonal.
          if (d !== main) d = main;
          else if (rand() < 0.3) d = (main + (rand() < 0.5 ? 1 : 7)) % 8;
          const [nx, ny] = [x + dirs[d][0], y + dirs[d][1]];
          // Two diagonals may not cross in the middle of a square.
          const crossing = dirs[d][0] !== 0 && dirs[d][1] !== 0 && taken.has(key(x + dirs[d][0], y)) && taken.has(key(x, y + dirs[d][1]));
          if (taken.has(key(nx, ny)) || crossing) break;
          x = nx;
          y = ny;
          taken.add(key(x, y));
          pts.push(x, y);
        }
        if (pts.length < 6) continue;
        const xy = pts.map((v) => (v + 0.5) * u);
        const r = Math.min(u * 0.34, stroke * 1.5);
        marks.push(line(xy, stroke, 1, { join: 'round' }));
        for (const [px, py] of [[xy[0], xy[1]], [xy[xy.length - 2], xy[xy.length - 1]]]) pads.push(disc(px, py, r, 2), disc(px, py, r * 0.42, 0));
      }
      return { w: u * n, h: u * n, marks: [...marks, ...pads] };
    },
  },
  {
    id: 'maze', label: 'Maze', group: 'Contours and circuits', tags: 'labyrinth walls puzzle', colors: [C.paper, C.navy], seeded: true,
    uses: { tile: [16, 6, 60], stroke: [3, 0.5, 24, 0.5] },
    cell: ({ tile: u, stroke, rand }) => {
      const n = 14;
      const mod = (v: number) => ((v % n) + n) % n;
      const open = new Set<string>();
      const seen = new Set<number>([0]);
      const trail: Array<[number, number]> = [[0, 0]];
      // Walk to unvisited squares and open the wall between, stepping back when stuck.
      while (trail.length > 0) {
        const [x, y] = trail[trail.length - 1];
        const free = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dy]) => !seen.has(mod(y + dy) * n + mod(x + dx)));
        if (free.length === 0) {
          trail.pop();
          continue;
        }
        const [dx, dy] = pick(free, rand);
        // v is the wall on the left of a square, h the wall on its top.
        open.add(dx !== 0 ? `v${dx > 0 ? mod(x + 1) : x},${y}` : `h${x},${dy > 0 ? mod(y + 1) : y}`);
        seen.add(mod(y + dy) * n + mod(x + dx));
        trail.push([mod(x + dx), mod(y + dy)]);
      }
      const marks: Mark[] = [];
      const runs = (closed: (k: number) => boolean, put: (from: number, to: number, whole: boolean) => void) => {
        let start = 0;
        while (start < n && closed(start)) start++;
        if (start === n) return put(0, n, true);
        for (let k = start; k < start + n; k++) {
          if (!closed(k % n)) continue;
          let end = k;
          while (closed(end % n)) end++;
          put(k, end, false);
          k = end;
        }
      };
      for (let row = 0; row < n; row++) {
        runs((k) => !open.has(`h${k},${row}`), (a, b, whole) => marks.push(line([a * u, row * u, b * u, row * u], stroke, 1, whole ? ACROSS : { cap: 'round' })));
        runs((k) => !open.has(`v${row},${k}`), (a, b, whole) => marks.push(line([row * u, a * u, row * u, b * u], stroke, 1, whole ? DOWN : { cap: 'round' })));
      }
      return { w: n * u, h: n * u, marks };
    },
  },
  {
    id: 'zebra', label: 'Zebra', group: 'Contours and circuits', tags: 'animal skin stripes', colors: [C.white, C.ink], seeded: true,
    uses: { tile: [260, 100, 600], gap: [26, 12, 60] },
    cell: ({ tile: s, gap, rand }) => {
      const h = s;
      const rows = Math.max(3, Math.round(h / gap));
      const rough = field(rand, 3, 10);
      const width = field(rand, 4, 12);
      const marks: Mark[] = [];
      const n = 26;
      for (let k = 0; k < rows; k++) {
        const pts = (edge: number): Point[] =>
          Array.from({ length: n }, (_, i) => {
            const u = i / n;
            const base = (k + 0.5) / rows + (rough(u, k / rows) * 0.42) / rows;
            const thick = (0.27 + 0.2 * width(u, k / rows)) / rows;
            return { x: u * s, y: (base + edge * Math.max(0.03 / rows, thick)) * h };
          });
        const top = smooth(pts(-1), false, { x: s, y: 0 });
        const low = smooth(pts(1), false, { x: s, y: 0 });
        const p = pen().m(-0.4, top.xy[1]).l(0, top.xy[1]);
        p.ops += top.ops.slice(1);
        p.xy = p.xy.concat(top.xy.slice(2));
        const end = low.xy.length;
        p.l(s + 0.4, top.xy[top.xy.length - 1]).l(s + 0.4, low.xy[end - 1]).l(s, low.xy[end - 1]);
        for (let i = end - 2; i >= 6; i -= 6) p.c(low.xy[i - 2], low.xy[i - 1], low.xy[i - 4], low.xy[i - 3], low.xy[i - 6], low.xy[i - 5]);
        marks.push(shape(p.l(-0.4, low.xy[1]).z(), 1));
      }
      return { w: s, h, marks };
    },
  },
];

export const ORGANIC: PatternDef[] = [...organic, ...memphis, ...contourLines];

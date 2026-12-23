// Crosses, stars, tiled floors and walls, Japanese patterns and brick bonds.
import { C, type PatternDef } from './define';
import { SQRT3, disc, inset, line, ngon, outline, pen, plusPoints, poly, rect, ring, shape, starPoints, trace, turned, type Mark, type Role } from './marks';

const ACROSS = { chain: [1, 0] } as const;
const DOWN = { chain: [0, 1] } as const;
const ROUND = { cap: 'round', join: 'round' } as const;

/** The same mark at the middle of the cell and at its corner, which staggers it. */
const staggered = (s: number, make: (x: number, y: number, second: boolean) => Mark[]): Mark[] => [...make(s / 4, s / 4, false), ...make(s * 0.75, s * 0.75, true)];

const crosses: PatternDef[] = [
  {
    id: 'crosses', label: 'Crosses', group: 'Crosses and stars', tags: 'x multiply', colors: [C.white, '#12181F'],
    uses: { tile: [24, 6, 128], mark: [12, 2, 100], stroke: [2, 0.5, 40, 0.5] },
    cell: ({ tile: s, mark, stroke }) => ({ w: s, h: s, marks: [turned(poly(plusPoints(s / 2, s / 2, mark, stroke), 1), 45, s / 2, s / 2)] }),
  },
  {
    id: 'plus', label: 'Plus signs', group: 'Crosses and stars', tags: 'swiss', colors: [C.brick, C.paper],
    uses: { tile: [40, 6, 160], mark: [13, 2, 120], stroke: [4, 0.5, 40, 0.5] },
    cell: ({ tile: s, mark, stroke }) => ({ w: s, h: s, marks: staggered(s, (x, y) => [poly(plusPoints(x, y, mark, stroke), 1)]) }),
  },
  {
    id: 'crosses-locked', loose: true, label: 'Interlocking crosses', group: 'Crosses and stars', tags: 'greek cross tessellation', colors: [C.paper, C.teal, C.mustard, C.brick],
    uses: { tile: [75, 20, 300], gap: [2, 0, 20, 0.5] },
    cell: ({ tile: s, gap }) => {
      const u = s / 5;
      const spots: Array<[number, number, Role]> = [[0, 0, 1], [2, 1, 2], [4, 2, 1], [1, 3, 3], [3, 4, 2]];
      return { w: s, h: s, marks: spots.map(([x, y, c]) => poly(inset(plusPoints((x + 0.5) * u, (y + 0.5) * u, u * 3, u), gap / 2), c)) };
    },
  },
  {
    id: 'stars', label: 'Stars', group: 'Crosses and stars', tags: 'five point night flag', colors: [C.navy, C.butter, C.paper],
    uses: { tile: [56, 12, 200], mark: [20, 2, 120] },
    cell: ({ tile: s, mark }) => ({ w: s, h: s, marks: staggered(s, (x, y, second) => (second ? [poly(starPoints(5, x, y, mark * 0.3, mark * 0.115), 2)] : [poly(starPoints(5, x, y, mark / 2, mark * 0.19), 1)])) }),
  },
  {
    id: 'sparkles', label: 'Sparkles', group: 'Crosses and stars', tags: 'twinkle shine four point', colors: [C.forest, C.butter, C.mint],
    uses: { tile: [64, 12, 200], mark: [30, 2, 140] },
    cell: ({ tile: s, mark }) => {
      const glint = (x: number, y: number, r: number, c: Role) => shape(pen().m(x, y - r).q(x + r * 0.12, y - r * 0.12, x + r, y).q(x + r * 0.12, y + r * 0.12, x, y + r).q(x - r * 0.12, y + r * 0.12, x - r, y).q(x - r * 0.12, y - r * 0.12, x, y - r).z(), c);
      return { w: s, h: s, marks: [...staggered(s, (x, y, second) => [glint(x, y, second ? mark * 0.3 : mark / 2, second ? 2 : 1)]), disc(s * 0.75, s * 0.25, mark * 0.05, 2), disc(s * 0.25, s * 0.75, mark * 0.05, 1)] };
    },
  },
  {
    id: 'asterisks', label: 'Asterisks', group: 'Crosses and stars', tags: 'snow six arms', colors: [C.sky, C.white, C.indigo],
    uses: { tile: [48, 10, 160], mark: [18, 2, 120], stroke: [3, 0.5, 20, 0.5] },
    cell: ({ tile: s, mark, stroke }) => ({
      w: s, h: s,
      marks: staggered(s, (x, y, second) => {
        const p = pen();
        for (let k = 0; k < 3; k++) {
          const a = (Math.PI * k) / 3 + Math.PI / 2;
          p.m(x - (Math.cos(a) * mark) / 2, y - (Math.sin(a) * mark) / 2).l(x + (Math.cos(a) * mark) / 2, y + (Math.sin(a) * mark) / 2);
        }
        return [trace(p, stroke, second ? 2 : 1, ROUND)];
      }),
    }),
  },
  {
    id: 'starbursts', loose: true, label: 'Atomic starbursts', group: 'Crosses and stars', tags: 'fifties mid century retro', colors: [C.cream, C.teal, C.orange, C.navy],
    uses: { tile: [96, 24, 300], mark: [40, 4, 200], stroke: [1.5, 0.5, 10, 0.5] },
    cell: ({ tile: s, mark, stroke }) => ({
      w: s, h: s,
      marks: staggered(s, (x, y, second) => {
        const rays = pen();
        const out: Mark[] = [];
        for (let k = 0; k < 12; k++) {
          const a = (Math.PI * k) / 6;
          const r = (mark / 2) * (k % 3 === 0 ? 1 : k % 3 === 1 ? 0.62 : 0.8);
          rays.m(x + Math.cos(a) * mark * 0.07, y + Math.sin(a) * mark * 0.07).l(x + Math.cos(a) * r, y + Math.sin(a) * r);
          if (k % 3 === 0) out.push(disc(x + Math.cos(a) * r, y + Math.sin(a) * r, stroke * 1.7, second ? 1 : 2));
        }
        return [trace(rays, stroke, 3, { cap: 'round' }), ...out, disc(x, y, stroke * 2, second ? 2 : 1)];
      }),
    }),
  },
  {
    id: 'compass', loose: true, label: 'Compass stars', group: 'Crosses and stars', tags: 'eight point quilt barn nautical', colors: [C.paper, C.indigo, C.sky, C.brick],
    uses: { tile: [72, 16, 240] },
    cell: ({ tile: s }) => {
      const r = s / 2;
      const marks: Mark[] = [];
      // Each point of the star is split down its middle into a light and a dark half.
      const point = (turn: number, long: number, a: Role, b: Role) => {
        const tip: [number, number] = [r + long * Math.cos(turn), r + long * Math.sin(turn)];
        const side = (d: number): number[] => [r, r, r + r * 0.27 * Math.cos(turn + d), r + r * 0.27 * Math.sin(turn + d), ...tip];
        marks.push(poly(side(-Math.PI / 4), a), poly(side(Math.PI / 4), b));
      };
      for (let k = 0; k < 4; k++) point((Math.PI / 2) * k + Math.PI / 4, r * 0.7, 3, 2);
      for (let k = 0; k < 4; k++) point((Math.PI / 2) * k, r * 0.98, 1, 2);
      return { w: s, h: s, marks };
    },
  },
];

const tiles: PatternDef[] = [
  {
    id: 'moroccan-star', label: 'Moroccan star and cross', group: 'Tiles', tags: 'zellige khatam eight point', colors: [C.cream, C.teal, C.navy, C.mustard],
    uses: { tile: [80, 20, 300], gap: [3, 0, 20, 0.5] },
    cell: ({ tile: s, gap }) => {
      const R = s / 2;
      // An eight-pointed star is two squares, one turned by 45 degrees.
      const r = (R * Math.cos(Math.PI / 4)) / Math.cos(Math.PI / 8);
      const star = (x: number, y: number, by: number, less: number) => inset(starPoints(8, x, y, R * by, r * by, 0), less);
      // The cross between four stars has the same eight corners facing it as the stars have.
      const cross: number[] = [];
      const near = (cx: number, cy: number, from: number) => {
        for (let k = 0; k <= 4; k++) {
          const a = ((from - k * 22.5) * Math.PI) / 180;
          const d = k % 2 === 0 ? R : r;
          if (k < 4) cross.push(cx + d * Math.cos(a), cy + d * Math.sin(a));
        }
      };
      near(R, R, 90);
      near(R + s, R, 180);
      near(R + s, R + s, 270);
      near(R, R + s, 360);
      return { w: s, h: s, marks: [poly(star(R, R, 1, gap / 2), 1), poly(star(R, R, 0.6, 0), 0), poly(star(R, R, 0.46, 0), 3), poly(inset(cross, gap / 2), 2)] };
    },
  },
  {
    id: 'moroccan-trellis', label: 'Moroccan trellis', group: 'Tiles', tags: 'quatrefoil lattice arabesque', colors: [C.indigo, C.paper],
    uses: { tile: [64, 16, 240], stroke: [5, 0.5, 30, 0.5] },
    cell: ({ tile: w, stroke }) => {
      const h = w * 1.3;
      // From the pointed top of a lantern to its shoulder, down its flank, and on to the point it shares with its
      // neighbours. The second half is the first one turned around, which is why the lanterns lock together.
      const side = (dir: 1 | -1, y0: number, up: 1 | -1) => {
        const at = (x: number, y: number): [number, number] => [w / 2 + dir * x * w, y0 + up * y * h];
        const p = pen().m(...at(0, 0));
        const to = (a: [number, number], b: [number, number], c: [number, number]) => p.c(...at(...a), ...at(...b), ...at(...c));
        to([0, 0.09], [0.05, 0.14], [0.17, 0.14]);
        to([0.17, 0.27], [0.33, 0.23], [0.33, 0.36]);
        to([0.45, 0.36], [0.5, 0.41], [0.5, 0.5]);
        return trace(p, stroke, 1, { cap: 'round', join: 'round' });
      };
      return { w, h, marks: [side(1, 0, 1), side(-1, 0, 1), side(1, h, -1), side(-1, h, -1)] };
    },
  },
  {
    id: 'quatrefoil', label: 'Quatrefoils', group: 'Tiles', tags: 'gothic clover four', colors: [C.wine, C.blush, C.mustard],
    uses: { tile: [56, 16, 200], stroke: [2.5, 0.5, 16, 0.5] },
    cell: ({ tile: s, stroke }) => {
      const r = s * 0.17;
      const four = (x: number, y: number) => {
        const p = pen();
        p.arc(x, y - r, r, 180, 360).arc(x + r, y, r, 270, 450, true).arc(x, y + r, r, 0, 180, true).arc(x - r, y, r, 90, 270, true).z();
        return trace(p, stroke, 1);
      };
      const lozenge = (x: number, y: number) => poly([x, y - r * 0.62, x + r * 0.62, y, x, y + r * 0.62, x - r * 0.62, y], 2);
      return { w: s, h: s, marks: [four(s / 2, s / 2), four(0, 0), lozenge(s / 2, s / 2), lozenge(0, 0), disc(s / 2, 0, stroke, 1), disc(0, s / 2, stroke, 1)] };
    },
  },
  {
    id: 'cement', label: 'Cement tile petals', group: 'Tiles', tags: 'encaustic floor spanish', colors: [C.mist, C.navy, C.denim, C.mustard],
    uses: { tile: [80, 24, 300], stroke: [2, 0, 12, 0.5] },
    cell: ({ tile: s, stroke }) => {
      const m = s / 2;
      const marks: Mark[] = [];
      for (let k = 0; k < 4; k++) {
        const leaf = pen().m(m, m).c(m + s * 0.03, m - s * 0.2, m + s * 0.2, m - s * 0.34, s * 0.86, s * 0.14).c(m + s * 0.34, m - s * 0.2, m + s * 0.2, m - s * 0.03, m, m).z();
        marks.push(turned(shape(leaf, 1), k * 90, m, m));
        marks.push(turned(line([m + s * 0.09, m - s * 0.09, m + s * 0.27, m - s * 0.27], s * 0.018, 0, { cap: 'round' }), k * 90, m, m));
      }
      marks.push(disc(m, m, s * 0.055, 3), ring(0, 0, s * 0.13, s * 0.055, 2), disc(0, 0, s * 0.05, 3));
      for (const [x, y] of [[m, 0], [0, m]]) marks.push(poly([x, y - s * 0.17, x + s * 0.17, y, x, y + s * 0.17, x - s * 0.17, y], 2), poly([x, y - s * 0.08, x + s * 0.08, y, x, y + s * 0.08, x - s * 0.08, y], 0));
      if (stroke > 0) marks.push(line([0, 0, s, 0], stroke / 2, 0, ACROSS), line([0, 0, 0, s], stroke / 2, 0, DOWN));
      return { w: s, h: s, marks };
    },
  },
  {
    id: 'octagons', label: 'Octagons and squares', group: 'Tiles', tags: 'floor bathroom victorian', colors: [C.grey, C.white, C.ink],
    uses: { tile: [48, 12, 200], gap: [2, 0, 20, 0.5] },
    cell: ({ tile: s, gap }) => {
      const cut = s / (2 + Math.SQRT2);
      const eight = [cut, 0, s - cut, 0, s, cut, s, s - cut, s - cut, s, cut, s, 0, s - cut, 0, cut];
      return { w: s, h: s, marks: [poly(inset(eight, gap / 2), 1), poly(inset([0, -cut, cut, 0, 0, cut, -cut, 0], gap / 2), 2)] };
    },
  },
  {
    id: 'deco-fans', label: 'Art deco fans', group: 'Tiles', tags: 'gatsby twenties sunrise', colors: [C.ink, C.mustard, C.butter],
    uses: { tile: [72, 20, 260], stroke: [1.5, 0.5, 10, 0.5] },
    cell: ({ tile: s, stroke }) => {
      const r = s / 2;
      const marks: Mark[] = [];
      for (let k = 0; k < 2; k++) {
        const x = k * r;
        const y = r + k * r;
        const z = y;
        marks.push(shape(pen().arc(x, y, r, 180, 360).z(), 0, { z }));
        marks.push(trace(pen().arc(x, y, r - stroke / 2, 180, 360), stroke, 1, { z }));
        marks.push(trace(pen().arc(x, y, r - stroke * 2.5, 180, 360), stroke * 0.7, 1, { z }));
        const rays = pen();
        for (let i = 0; i <= 8; i++) {
          const a = Math.PI + (Math.PI * i) / 8;
          rays.m(x + r * 0.3 * Math.cos(a), y + r * 0.3 * Math.sin(a)).l(x + (r - stroke * 3) * Math.cos(a), y + (r - stroke * 3) * Math.sin(a));
        }
        marks.push(trace(rays, stroke * 0.8, 1, { z }), shape(pen().arc(x, y, r * 0.3, 180, 360).z(), 2, { z }));
      }
      return { w: s, h: s, marks, stacked: true };
    },
  },
  {
    id: 'greek-key', label: 'Greek key', group: 'Tiles', tags: 'meander fret border', colors: [C.paper, C.indigo],
    uses: { tile: [60, 20, 240], stroke: [4.5, 0.5, 20, 0.5] },
    cell: ({ tile: s, stroke }) => {
      const u = s / 12;
      const sw = Math.min(stroke, u * 1.6);
      // The line runs in to the middle of the coil and comes back out beside itself, so it never ends.
      const key = [0, 11, 0, 1, 10, 1, 10, 9, 4, 9, 4, 5, 6, 5, 6, 7, 8, 7, 8, 3, 2, 3, 2, 11, 12, 11].map((v) => v * u);
      return { w: s, h: s * 1.35, marks: [line(key, sw, 1, ACROSS), line([0, u * 13.7, s, u * 13.7], sw / 2, 1, ACROSS)] };
    },
  },
  {
    id: 'folk-tiles', loose: true, label: 'Folk flower tiles', group: 'Tiles', tags: 'azulejo portuguese delft blue', colors: [C.white, C.indigo, C.denim, C.butter],
    uses: { tile: [72, 24, 260] },
    cell: ({ tile: s }) => {
      const m = s / 2;
      const marks: Mark[] = [];
      for (let k = 0; k < 8; k++) {
        const petal = pen().m(m, m - s * 0.07).c(m + s * 0.09, m - s * 0.13, m + s * 0.075, m - s * 0.27, m, m - s * 0.3).c(m - s * 0.075, m - s * 0.27, m - s * 0.09, m - s * 0.13, m, m - s * 0.07).z();
        marks.push(turned(shape(petal, k % 2 === 0 ? 1 : 2), k * 45, m, m));
      }
      marks.push(disc(m, m, s * 0.055, 3));
      for (let k = 0; k < 4; k++) {
        marks.push(turned(trace(pen().arc(0, 0, s * 0.3, 8, 82), s * 0.022, 1, { cap: 'round' }), k * 90, m, m));
        marks.push(turned(trace(pen().arc(0, 0, s * 0.22, 0, 90), s * 0.045, 2), k * 90, m, m));
        marks.push(turned(shape(pen().m(0, 0).l(s * 0.14, 0).arc(0, 0, s * 0.14, 0, 90, true).z(), 1), k * 90, m, m));
      }
      marks.push(line([0, 0, s, 0], s * 0.012, 2, ACROSS), line([0, 0, 0, s], s * 0.012, 2, DOWN));
      return { w: s, h: s, marks };
    },
  },
];

/** Middles and corners of the triangles of a triangle grid with side a, one repeat: a by a√3. */
function triangleGrid(a: number): Array<{ x: number; y: number; pts: number[]; up: boolean }> {
  const h = (a * SQRT3) / 2;
  const out: Array<{ x: number; y: number; pts: number[]; up: boolean }> = [];
  for (let row = 0; row < 2; row++) {
    const x = (row % 2) * (a / 2);
    const top = row * h;
    // Row 0 has its lower corners at whole steps, row 1 at half steps.
    out.push({ x: x + a / 2, y: top + (h * 2) / 3, pts: [x, top + h, x + a / 2, top, x + a, top + h], up: true });
    out.push({ x: x + a, y: top + h / 3, pts: [x + a / 2, top, x + a * 1.5, top, x + a, top + h], up: false });
  }
  return out;
}

const japanese: PatternDef[] = [
  {
    id: 'seigaiha', label: 'Seigaiha (waves)', group: 'Japanese', tags: 'blue ocean sea circles', colors: [C.paper, C.indigo],
    uses: { tile: [48, 12, 200], stroke: [2.5, 0.5, 16, 0.5] },
    cell: ({ tile: s, stroke }) => {
      const r = s / 2;
      const marks: Mark[] = [];
      for (let k = 0; k < 2; k++) {
        const x = k * r;
        const y = (k * r) / 2 + r;
        // Each row covers the lower half of the row above it, which leaves the fans.
        marks.push(disc(x, y, r, 0, { z: y }));
        for (const part of [1, 0.75, 0.5, 0.25]) marks.push(ring(x, y, Math.max(0.1, r * part - stroke / 2), stroke, 1, { z: y }));
      }
      return { w: s, h: r, marks, stacked: true };
    },
  },
  {
    id: 'asanoha', label: 'Asanoha (hemp leaf)', group: 'Japanese', tags: 'star hexagon', colors: [C.brick, C.paper],
    uses: { tile: [64, 16, 240], stroke: [2, 0.25, 16, 0.25] },
    cell: ({ tile: a, stroke }) => {
      const h = a * SQRT3;
      const spokes = triangleGrid(a).map(({ x, y, pts }) => trace(pen().m(x, y).l(pts[0], pts[1]).m(x, y).l(pts[2], pts[3]).m(x, y).l(pts[4], pts[5]), stroke, 1, ROUND));
      return { w: a, h, marks: [line([0, 0, a, 0], stroke, 1, ACROSS), line([0, h / 2, a, h / 2], stroke, 1, ACROSS), line([-a / 2, 0, a / 2, h], stroke, 1, { chain: [1, 1] }), line([-a / 2, h, a / 2, 0], stroke, 1, { chain: [1, -1] }), ...spokes] };
    },
  },
  {
    id: 'shippo', label: 'Shippo (seven treasures)', group: 'Japanese', tags: 'overlapping circles petals cathedral window', colors: [C.paper, C.teal, C.mustard],
    uses: { tile: [56, 12, 200], mark: [7, 0, 60, 0.5] },
    cell: ({ tile: s, mark }) => {
      const r = s / 2;
      // Two neighbouring circles share a petal. Four petals stand around every middle.
      const petal = (x: number, y: number, k: number) => turned(shape(pen().arc(x, y, r, 0, 90).arc(x + r, y + r, r, 180, 270, true).z(), 1), k * 90, x, y);
      const marks = [0, 1, 2, 3].map((k) => petal(0, 0, k));
      if (mark > 0) for (const [x, y] of [[0, 0], [r, r]]) marks.push(poly([x, y - mark / 2, x + mark / 2, y, x, y + mark / 2, x - mark / 2, y], 2));
      return { w: s, h: s, marks };
    },
  },
  {
    id: 'yagasuri', label: 'Yagasuri (arrow feathers)', group: 'Japanese', tags: 'fletching kimono arrows', colors: [C.paper, C.wine],
    uses: { tile: [36, 10, 160], gap: [2, 0, 12, 0.5] },
    cell: ({ tile: w, gap }) => {
      const h = w * 2.6;
      const half = w / 2;
      const rise = half * 0.95;
      const marks: Mark[] = [];
      // A feather is two slanted vanes with the shaft left open between them. The next column points the other way.
      const vane = (x0: number, x1: number, y0: number, y1: number, y: number) => poly([x0, y + y0, x1, y + y1, x1, y + y1 + h / 2, x0, y + y0 + h / 2], 1);
      const g = gap / 2;
      marks.push(vane(g, half - g, 0, rise, 0), vane(half + g, w - g, rise, 0, 0));
      marks.push(vane(w + g, w + half - g, rise, 0, h / 2), vane(w + half + g, w * 2 - g, 0, rise, h / 2));
      return { w: w * 2, h, marks };
    },
  },
  {
    id: 'uroko', label: 'Uroko (dragon scales)', group: 'Japanese', tags: 'triangles serpent', colors: [C.paper, C.ink],
    uses: { tile: [36, 6, 200] },
    cell: ({ tile: s }) => {
      const h = s * 0.8;
      return { w: s, h: h * 2, marks: [poly([s / 2, 0, s, h, 0, h], 1), poly([0, h, s / 2, h * 2, -s / 2, h * 2], 1)] };
    },
  },
  {
    id: 'kikko', label: 'Kikko (tortoise shell)', group: 'Japanese', tags: 'hexagon flower', colors: [C.forest, C.butter, C.sage],
    uses: { tile: [56, 16, 200], stroke: [3, 0.5, 16, 0.5] },
    cell: ({ tile: a, stroke }) => {
      const R = a / SQRT3;
      const marks: Mark[] = [];
      for (const [x, y] of [[a / 2, R], [0, R * 2.5]]) {
        const six = ngon(6, x, y, R);
        marks.push(line(six.slice(6).concat(six.slice(0, 2)), stroke, 1, ROUND), outline(ngon(6, x, y, R * 0.74), stroke / 2, 1));
        // The flower in the shell: six petals around a middle.
        for (let k = 0; k < 6; k++) {
          const p = pen().m(x, y - R * 0.08).c(x + R * 0.17, y - R * 0.16, x + R * 0.15, y - R * 0.4, x, y - R * 0.47).c(x - R * 0.15, y - R * 0.4, x - R * 0.17, y - R * 0.16, x, y - R * 0.08).z();
          marks.push(turned(shape(p, 2), k * 60, x, y));
        }
        marks.push(disc(x, y, R * 0.09, 1));
      }
      return { w: a, h: R * 3, marks };
    },
  },
  {
    id: 'bishamon', loose: true, label: 'Bishamon kikko (tortoise shells)', group: 'Japanese', tags: 'armour three hexagons', colors: [C.cream, C.navy, C.clay],
    uses: { tile: [26, 8, 100], stroke: [3, 0.5, 16, 0.5] },
    cell: ({ tile: a, stroke }) => {
      const R = a / SQRT3;
      const marks: Mark[] = [];
      // Three hexagons share a corner. Their outer edge has twelve corners; the three edges between them are left out.
      const shell = (x: number, y: number) => {
        const top = ngon(6, x, y - R, R);
        const left = ngon(6, x - a / 2, y + R / 2, R);
        const right = ngon(6, x + a / 2, y + R / 2, R);
        const at = (p: number[], k: number) => [p[k * 2], p[k * 2 + 1]];
        const edge = [...at(top, 5), ...at(top, 0), ...at(top, 1), ...at(top, 2), ...at(right, 1), ...at(right, 2), ...at(right, 3), ...at(right, 4), ...at(left, 3), ...at(left, 4), ...at(left, 5), ...at(left, 0)];
        marks.push(outline(edge, stroke, 1, { join: 'round' }), outline(inset(edge, a * 0.2), stroke / 2, 2));
        marks.push(trace(pen().m(x, y).l(x, y - R * 0.6).m(x, y).l(x + (R * 0.6 * SQRT3) / 2, y + R * 0.3).m(x, y).l(x - (R * 0.6 * SQRT3) / 2, y + R * 0.3), stroke / 2, 2, { cap: 'round' }));
      };
      for (let k = 0; k < 2; k++) shell((k * 3 * a) / 2, k * 1.5 * R + R);
      return { w: a * 3, h: R * 3, marks };
    },
  },
  {
    id: 'kagome', label: 'Kagome (woven bamboo)', group: 'Japanese', tags: 'basket hexagram', colors: [C.paper, C.olive],
    uses: { tile: [48, 14, 200], stroke: [6, 1, 30, 0.5] },
    cell: ({ tile: a, stroke }) => {
      const h = a * SQRT3;
      const marks: Mark[] = [];
      // Each strip has a clear margin, which cuts the strip below it. Falling goes under level, level under rising.
      const strip = (pts: number[], chain: readonly [number, number]) => marks.push(line(pts, stroke * 1.7, 0, { chain }), line(pts, stroke, 1, { chain }));
      strip([0, 0, a, h], [1, 1]);
      strip([0, h / 4, a, h / 4], [1, 0]);
      strip([0, (h * 3) / 4, a, (h * 3) / 4], [1, 0]);
      strip([0, h, a, 0], [1, -1]);
      // To close the ring of overs and unders, falling comes back over rising where those two meet.
      const back = (x: number, y: number, reach: number) => [x - reach / 2, y - (reach * SQRT3) / 2, x + reach / 2, y + (reach * SQRT3) / 2];
      for (const [x, y] of [[0, 0], [a / 2, h / 2]]) marks.push(line(back(x, y, stroke * 1.15), stroke * 1.7, 0), line(back(x, y, stroke * 1.15 + 0.8), stroke, 1));
      return { w: a, h, marks };
    },
  },
  {
    id: 'tatewaku', label: 'Tatewaku (rising steam)', group: 'Japanese', tags: 'vertical waves', colors: [C.sky, C.white, C.denim],
    uses: { tile: [48, 12, 200], stroke: [3, 0.5, 20, 0.5] },
    cell: ({ tile: w, stroke }) => {
      const h = w * 1.7;
      const one = (x: number, bow: number, sw: number, c: Role) => trace(pen().m(x - bow, 0).c(x - bow, h * 0.18, x + bow, h * 0.32, x + bow, h / 2).c(x + bow, h * 0.68, x - bow, h * 0.82, x - bow, h), sw, c, DOWN);
      return { w, h, marks: [one(w * 0.25, w * 0.17, stroke, 1), one(w * 0.75, -w * 0.17, stroke, 1), one(w * 0.25 - w * 0.09, w * 0.17, stroke / 3, 2), one(w * 0.75 + w * 0.09, -w * 0.17, stroke / 3, 2)] };
    },
  },
  {
    id: 'matsukawa', label: 'Matsukawabishi (pine bark)', group: 'Japanese', tags: 'stepped diamond', colors: [C.cream, C.brick, C.cocoa],
    uses: { tile: [64, 16, 240], stroke: [2, 0.5, 12, 0.5] },
    cell: ({ tile: w, stroke }) => {
      const h = w * 0.62;
      // One large diamond with a smaller one set over its top and bottom corners.
      const bark = (x: number, y: number, by: number) => {
        const a = (w / 2) * by;
        const b = (h / 2) * by;
        const k = 0.36;
        const right = [0, -b * (1 + k * 0.6), a * k * 0.95, -b * (1 - k * 0.42), a * k * 0.62, -b * (1 - k * 0.8), a, 0, a * k * 0.62, b * (1 - k * 0.8), a * k * 0.95, b * (1 - k * 0.42), 0, b * (1 + k * 0.6)];
        const left: number[] = [];
        for (let i = right.length - 4; i >= 2; i -= 2) left.push(-right[i], right[i + 1]);
        return right.concat(left).map((v, i) => v + (i % 2 === 0 ? x : y));
      };
      const marks: Mark[] = [];
      for (const [x, y, c] of [[w / 2, h * 0.65, 1], [0, h * 1.3, 2]] as Array<[number, number, Role]>) marks.push(outline(bark(x, y, 0.94), stroke, c), poly(bark(x, y, 0.62), c), poly(bark(x, y, 0.2), 0));
      return { w, h: h * 1.3, marks };
    },
  },
  {
    id: 'kanoko', label: 'Kanoko (fawn spots)', group: 'Japanese', tags: 'shibori tie dye dots', colors: [C.brick, C.paper],
    uses: { tile: [24, 8, 100], mark: [10, 2, 60] },
    cell: ({ tile: s, mark }) => {
      const spot = (x: number, y: number): Mark[] => {
        const r = mark / 2;
        // A soft square with a dyed point in its middle, as the tied cloth leaves it.
        const p = pen().m(x, y - r).c(x + r * 0.8, y - r, x + r, y - r * 0.8, x + r, y).c(x + r, y + r * 0.8, x + r * 0.8, y + r, x, y + r).c(x - r * 0.8, y + r, x - r, y + r * 0.8, x - r, y).c(x - r, y - r * 0.8, x - r * 0.8, y - r, x, y - r).z();
        return [turned(shape(p, 1), 45, x, y), disc(x, y, r * 0.3, 0)];
      };
      return { w: s, h: s, marks: [...spot(s / 4, s / 4), ...spot(s * 0.75, s * 0.75)] };
    },
  },
  {
    id: 'sankuzushi', label: 'Sankuzushi (three lines)', group: 'Japanese', tags: 'basket sticks counting rods', colors: [C.navy, C.sky],
    uses: { tile: [56, 12, 200], stroke: [4, 0.5, 30, 0.5] },
    cell: ({ tile: s, stroke }) => {
      const m = s / 2;
      const marks: Mark[] = [];
      for (let k = 0; k < 3; k++) {
        const at = ((k + 0.5) * m) / 3;
        const a = m * 0.06;
        marks.push(line([a, at, m - a, at], stroke, 1), line([m + a, m + at, s - a, m + at], stroke, 1), line([m + at, a, m + at, m - a], stroke, 1), line([at, m + a, at, s - a], stroke, 1));
      }
      return { w: s, h: s, marks };
    },
  },
  {
    id: 'yotsubishi', loose: true, label: 'Yotsubishi (four diamonds)', group: 'Japanese', tags: 'crest lozenge', colors: [C.ink, C.brick, C.stone],
    uses: { tile: [64, 16, 200], gap: [4, 0, 24, 0.5], stroke: [1.5, 0.5, 10, 0.5] },
    cell: ({ tile: w, gap, stroke }) => {
      const h = w * 0.62;
      const marks: Mark[] = [];
      const diamond = (x: number, y: number, by: number) => [x, y - (h / 2) * by, x + (w / 2) * by, y, x, y + (h / 2) * by, x - (w / 2) * by, y];
      for (const [x, y] of [[w / 2, h / 2], [0, 0]]) for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) marks.push(poly(inset(diamond(x + (dx * w * 0.72) / 4, y + (dy * h * 0.72) / 4, 0.36), gap / 4), 1));
      marks.push(line([-w / 2, 0, w / 2, h], stroke, 2, { chain: [1, 1] }), line([-w / 2, h, w / 2, 0], stroke, 2, { chain: [1, -1] }));
      return { w, h, marks };
    },
  },
  {
    id: 'igeta', label: 'Igeta (well frame)', group: 'Japanese', tags: 'hash kasuri', colors: [C.indigo, C.paper],
    uses: { tile: [64, 16, 200], mark: [26, 4, 140], stroke: [3, 0.5, 20, 0.5] },
    cell: ({ tile: s, mark, stroke }) => ({
      w: s, h: s,
      marks: staggered(s, (x, y) => {
        const a = mark / 2;
        const b = mark * 0.22;
        return [turned(trace(pen().m(x - a, y - b).l(x + a, y - b).m(x - a, y + b).l(x + a, y + b).m(x - b, y - a).l(x - b, y + a).m(x + b, y - a).l(x + b, y + a), stroke, 1), 45, x, y)];
      }),
    }),
  },
];

const bricks: PatternDef[] = [
  {
    id: 'bricks', loose: true, label: 'Bricks', group: 'Bricks and parquet', tags: 'wall running bond subway', colors: [C.sand, C.brick, C.clay],
    uses: { tile: [60, 16, 240], gap: [3, 0, 20, 0.5] },
    cell: ({ tile: w, gap }) => {
      const h = w * 0.4;
      const one = (x: number, y: number, c: Role) => rect(x + gap / 2, y + gap / 2, w - gap, h - gap, c);
      return { w: w * 2, h: h * 4, marks: [one(0, 0, 1), one(w, 0, 1), one(w / 2, h, 2), one(w * 1.5, h, 1), one(0, h * 2, 1), one(w, h * 2, 2), one(w / 2, h * 3, 1), one(w * 1.5, h * 3, 1)] };
    },
  },
  {
    id: 'bricks-flemish', loose: true, label: 'Flemish bond', group: 'Bricks and parquet', tags: 'wall header stretcher', colors: [C.stone, C.clay, C.wine],
    uses: { tile: [72, 20, 260], gap: [3, 0, 20, 0.5] },
    cell: ({ tile: w, gap }) => {
      const h = w * 0.22;
      const long = (w * 2) / 3;
      const row = (x: number, y: number) => [rect(x + gap / 2, y + gap / 2, long - gap, h - gap, 1), rect(x + long + gap / 2, y + gap / 2, w - long - gap, h - gap, 2)];
      return { w, h: h * 2, marks: [...row(0, 0), ...row(w / 2, h)] };
    },
  },
  {
    id: 'parquet-basket', loose: true, label: 'Basket parquet', group: 'Bricks and parquet', tags: 'wood floor squares', colors: [C.cocoa, C.tan, C.clay],
    uses: { tile: [80, 20, 300], gap: [2, 0, 16, 0.5] },
    cell: ({ tile: s, gap }) => {
      const m = s / 2;
      const n = 4;
      const t = m / n;
      const marks: Mark[] = [];
      for (let k = 0; k < n; k++) {
        const c: Role = k % 2 === 0 ? 1 : 2;
        marks.push(rect(gap / 2, k * t + gap / 2, m - gap, t - gap, c), rect(m + gap / 2, m + k * t + gap / 2, m - gap, t - gap, c));
        marks.push(rect(m + k * t + gap / 2, gap / 2, t - gap, m - gap, c), rect(k * t + gap / 2, m + gap / 2, t - gap, m - gap, c));
      }
      return { w: s, h: s, marks };
    },
  },
  {
    id: 'parquet-chevron', loose: true, label: 'Chevron parquet', group: 'Bricks and parquet', tags: 'wood floor french point', colors: [C.cocoa, C.tan, C.sand, C.clay],
    uses: { tile: [96, 24, 300], gap: [2, 0, 16, 0.5] },
    cell: ({ tile: w, gap }) => {
      const m = w / 2;
      const t = w / 6;
      const rise = m * 0.7;
      const marks: Mark[] = [];
      const left: Role[] = [1, 2, 3];
      const right: Role[] = [3, 1, 2];
      for (let k = 0; k < 3; k++) {
        marks.push(poly(inset([0, k * t + rise, m, k * t, m, (k + 1) * t, 0, (k + 1) * t + rise], gap / 2), left[k]));
        marks.push(poly(inset([m, k * t, w, k * t + rise, w, (k + 1) * t + rise, m, (k + 1) * t], gap / 2), right[k]));
      }
      return { w, h: t * 3, marks };
    },
  },
  {
    id: 'hopscotch', loose: true, label: 'Hopscotch tiles', group: 'Bricks and parquet', tags: 'pinwheel pythagorean two squares floor', colors: [C.white, C.denim, C.navy],
    uses: { tile: [75, 20, 300], gap: [2, 0, 20, 0.5] },
    cell: ({ tile: s, gap }) => {
      // Squares of 2 and 1 units repeat along (2, 1), which closes into a box after five steps.
      const u = s / 5;
      const marks: Mark[] = [];
      for (let k = 0; k < 5; k++) {
        const x = ((k * 2) % 5) * u;
        const y = k * u;
        marks.push(rect(x + gap / 2, y + gap / 2, 2 * u - gap, 2 * u - gap, 1), rect(x + 2 * u + gap / 2, y + gap / 2, u - gap, u - gap, 2));
      }
      return { w: s, h: s, marks };
    },
  },
  {
    id: 'long-planks', loose: true, label: 'Floorboards', group: 'Bricks and parquet', tags: 'wood deck stagger thirds', colors: [C.cocoa, C.tan, C.sand, C.clay],
    uses: { tile: [120, 30, 400], gap: [2, 0, 16, 0.5] },
    cell: ({ tile: w, gap }) => {
      const h = w / 7;
      const starts = [0, 0.38, 0.72, 0.18, 0.55, 0.88];
      const tones: Role[] = [1, 3, 1, 2, 1, 3];
      const marks: Mark[] = [];
      starts.forEach((at, k) => {
        marks.push(rect(at * w + gap / 2, k * h + gap / 2, w * 0.56 - gap, h - gap, tones[k]), rect((at + 0.56) * w + gap / 2, k * h + gap / 2, w * 0.44 - gap, h - gap, tones[(k + 3) % 6]));
      });
      return { w, h: h * 6, marks };
    },
  },
];

export const CLASSIC: PatternDef[] = [...crosses, ...tiles, ...japanese, ...bricks];

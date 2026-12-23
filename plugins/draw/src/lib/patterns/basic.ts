// Dots, lines, checks, grids, waves, zigzags, triangles, hexagons and scales.
import { C, type PatternDef } from './define';
import { SQRT3, disc, line, ngon, outline, pen, pill, plusPoints, poly, rect, ring, shape, trace, turned, type Mark, type Pen, type Role } from './marks';

/** Handles that make a cubic curve follow a sine wave from its top to its bottom. */
const SINE = 0.3642;

/** One full wave from crest to crest, added to a pen that starts it at (x, y - amp). */
export function wave(p: Pen, x: number, y: number, length: number, amp: number, join = false): Pen {
  const h = length / 2;
  if (!join) p.m(x, y - amp);
  p.c(x + h * SINE, y - amp, x + h * (1 - SINE), y + amp, x + h, y + amp);
  return p.c(x + h + h * SINE, y + amp, x + h + h * (1 - SINE), y - amp, x + length, y - amp);
}

/** The same shape in one colour with a hair of its own colour around it, so no gap shows between neighbours. */
export const snug = (m: Mark): Mark => ({ ...m, stroke: m.fill, sw: 0.5, join: 'round' });

const ACROSS = { chain: [1, 0] } as const;
const DOWN = { chain: [0, 1] } as const;
const RISING = { chain: [1, -1] } as const;
const FALLING = { chain: [1, 1] } as const;

const dots: PatternDef[] = [
  {
    id: 'dots', label: 'Dots', group: 'Dots', tags: 'grid points', colors: [C.white, '#12181F'],
    uses: { tile: [24, 4, 128], mark: [6, 1, 96, 0.5] },
    cell: ({ tile: s, mark }) => ({ w: s, h: s, marks: [disc(s / 2, s / 2, mark / 2, 1)] }),
  },
  {
    id: 'polka', label: 'Polka dots', group: 'Dots', tags: 'staggered spots', colors: [C.brick, C.paper],
    uses: { tile: [40, 8, 160], mark: [14, 2, 96] },
    cell: ({ tile: s, mark }) => ({ w: s, h: s, marks: [disc(s / 4, s / 4, mark / 2, 1), disc(s * 0.75, s * 0.75, mark / 2, 1)] }),
  },
  {
    id: 'dots-duo', label: 'Big and small dots', group: 'Dots', colors: [C.paper, C.teal, C.mustard],
    uses: { tile: [40, 8, 160], mark: [20, 2, 120] },
    cell: ({ tile: s, mark }) => ({ w: s, h: s, marks: [disc(s / 2, s / 2, mark / 2, 1), disc(0, 0, mark / 5, 2)] }),
  },
  {
    id: 'rings', label: 'Rings', group: 'Dots', tags: 'circles outline', colors: [C.mist, C.indigo],
    uses: { tile: [44, 8, 160], mark: [18, 2, 120], stroke: [3, 0.5, 20, 0.5] },
    cell: ({ tile: s, mark, stroke }) => ({ w: s, h: s, marks: [ring(s / 4, s / 4, mark / 2, stroke, 1), ring(s * 0.75, s * 0.75, mark / 2, stroke, 1)] }),
  },
  {
    id: 'targets', label: 'Targets', group: 'Dots', tags: 'bullseye concentric', colors: [C.cream, C.coral, C.navy],
    uses: { tile: [48, 8, 160], mark: [36, 4, 160] },
    cell: ({ tile: s, mark }) => {
      const at = (x: number, y: number, a: Role, b: Role) => [disc(x, y, mark / 2, a), disc(x, y, mark * 0.33, 0), disc(x, y, mark * 0.18, b)];
      return { w: s * 2, h: s, marks: [...at(s / 2, s / 2, 1, 2), ...at(s * 1.5, s / 2, 2, 1)] };
    },
  },
  {
    id: 'clusters', loose: true, label: 'Dot clusters', group: 'Dots', tags: 'trefoil three clover', colors: [C.paper, C.forest, C.clay],
    uses: { tile: [56, 12, 200], mark: [8, 1, 48, 0.5] },
    cell: ({ tile: s, mark }) => {
      const three = (x: number, y: number, turn: number, c: Role) => {
        const p = ngon(3, x, y, mark * 0.68, turn);
        return [0, 2, 4].map((i) => disc(p[i], p[i + 1], mark / 2, c));
      };
      return { w: s, h: s, marks: [...three(s / 4, s / 4, -90, 1), ...three(s * 0.75, s * 0.75, 90, 2)] };
    },
  },
  {
    id: 'half-moons', loose: true, label: 'Half moons', group: 'Dots', tags: 'semicircle', colors: [C.butter, C.navy, C.coral],
    uses: { tile: [44, 8, 160], mark: [28, 4, 160] },
    cell: ({ tile: s, mark }) => {
      const half = (x: number, y: number, from: number, c: Role) => shape(pen().arc(x, y, mark / 2, from, from + 180).z(), c);
      return { w: s * 2, h: s * 2, marks: [half(s / 2, s / 2, 180, 1), half(s * 1.5, s / 2, 270, 2), half(s * 1.5, s * 1.5, 0, 1), half(s / 2, s * 1.5, 90, 2)] };
    },
  },
  {
    id: 'dot-diamonds', loose: true, label: 'Dotted diamonds', group: 'Dots', tags: 'lozenge', colors: [C.navy, C.butter, C.coral],
    uses: { tile: [64, 16, 200], mark: [4, 1, 24, 0.5] },
    cell: ({ tile: s, mark }) => {
      const marks: Mark[] = [disc(s / 2, 0, mark, 2), disc(0, s / 2, mark, 2)];
      const n = 8;
      for (let k = 0; k < n; k++) {
        marks.push(disc((k * s) / n, (k * s) / n, mark / 2, 1));
        if (k !== 0 && k !== n / 2) marks.push(disc((k * s) / n, s - (k * s) / n, mark / 2, 1));
      }
      return { w: s, h: s, marks };
    },
  },
  {
    id: 'beads', label: 'Strings of beads', group: 'Dots', tags: 'necklace', colors: [C.blush, C.wine, C.clay],
    uses: { tile: [36, 8, 120], mark: [13, 2, 80], stroke: [1.5, 0.5, 8, 0.5] },
    cell: ({ tile: s, mark, stroke }) => ({
      w: s, h: s,
      marks: [line([s / 4, 0, s / 4, s], stroke, 2, DOWN), line([s * 0.75, 0, s * 0.75, s], stroke, 2, DOWN), disc(s / 4, s / 4, mark / 2, 1), disc(s * 0.75, s * 0.75, mark / 2, 1)],
    }),
  },
];

const lines: PatternDef[] = [
  {
    id: 'lines', label: 'Horizontal lines', group: 'Lines and stripes', tags: 'stripes', colors: [C.white, '#12181F'],
    uses: { tile: [16, 2, 128], stroke: [2, 0.25, 64, 0.25] },
    cell: ({ tile: s, stroke }) => ({ w: s, h: s, marks: [line([0, s / 2, s, s / 2], stroke, 1, ACROSS)] }),
  },
  {
    id: 'diagonal', label: 'Diagonal lines', group: 'Lines and stripes', tags: 'stripes hatch', colors: [C.mist, C.denim],
    uses: { tile: [16, 2, 128], stroke: [3, 0.25, 64, 0.25] },
    cell: ({ tile: s, stroke }) => ({ w: s, h: s, marks: [line([0, s, s, 0], stroke, 1, RISING)] }),
  },
  {
    id: 'pinstripe', label: 'Pinstripe', group: 'Lines and stripes', tags: 'suit', colors: [C.navy, C.paper, C.denim], turn: 90,
    uses: { tile: [30, 8, 128], stroke: [2, 0.5, 20, 0.5] },
    cell: ({ tile: s, stroke }) => ({ w: s, h: s, marks: [line([0, s / 2, s, s / 2], stroke, 1, ACROSS), line([0, s / 2 - stroke * 2, s, s / 2 - stroke * 2], stroke / 2, 2, ACROSS), line([0, s / 2 + stroke * 2, s, s / 2 + stroke * 2], stroke / 2, 2, ACROSS)] }),
  },
  {
    id: 'awning', label: 'Awning stripes', group: 'Lines and stripes', tags: 'wide cabana', colors: [C.paper, C.forest, C.sage], turn: 90,
    uses: { tile: [56, 8, 200], stroke: [2.5, 0.5, 16, 0.5] },
    cell: ({ tile: s, stroke }) => ({ w: s, h: s, marks: [line([0, s / 4, s, s / 4], s / 2, 1, ACROSS), line([0, s / 2 + stroke * 2, s, s / 2 + stroke * 2], stroke, 2, ACROSS), line([0, s - stroke * 2, s, s - stroke * 2], stroke, 2, ACROSS)] }),
  },
  {
    id: 'deckchair', label: 'Deckchair stripes', group: 'Lines and stripes', tags: 'beach', colors: [C.cream, C.indigo, C.coral, C.mustard], turn: 90,
    uses: { tile: [84, 24, 240] },
    cell: ({ tile: s }) => {
      const band = (at: number, width: number, c: Role) => line([0, at * s, s, at * s], width * s, c, ACROSS);
      return { w: s, h: s, marks: [band(0.17, 0.26, 1), band(0.36, 0.05, 2), band(0.52, 0.14, 3), band(0.68, 0.05, 2), band(0.87, 0.05, 1)] };
    },
  },
  {
    id: 'barcode', label: 'Random stripes', group: 'Lines and stripes', tags: 'barcode multi', colors: [C.paper, C.navy, C.coral, C.sea], turn: 90, seeded: true,
    uses: { tile: [160, 60, 400], gap: [4, 0, 24, 0.5] },
    cell: ({ tile: s, gap, rand }) => {
      const widths: number[] = [];
      const n = 14;
      for (let i = 0; i < n; i++) widths.push(0.25 + rand() * rand() * 3);
      const room = Math.max(s * 0.2, s - gap * n);
      const sum = widths.reduce((a, b) => a + b, 0);
      const marks: Mark[] = [];
      let y = 0;
      let last = 0;
      widths.forEach((raw) => {
        const width = (raw / sum) * room;
        let c = 1 + Math.floor(rand() * 3);
        if (c === last) c = (c % 3) + 1;
        last = c;
        marks.push(line([0, y + width / 2, 20, y + width / 2], width, c as Role, ACROSS));
        y += width + (s - room) / n;
      });
      return { w: 20, h: s, marks };
    },
  },
  {
    id: 'dashes', label: 'Dashes', group: 'Lines and stripes', tags: 'stitch running', colors: [C.indigo, C.paper],
    uses: { tile: [30, 6, 128], mark: [16, 1, 100], stroke: [3, 0.5, 24, 0.5] },
    cell: ({ tile: s, mark, stroke }) => {
      const row = s * 0.42;
      const dash = (x: number, y: number) => line([x - mark / 2, y, x + mark / 2, y], stroke, 1, { cap: 'round' });
      return { w: s, h: row * 2, marks: [dash(s / 2, row / 2), dash(0, row * 1.5)] };
    },
  },
  {
    id: 'rain', label: 'Rain', group: 'Lines and stripes', tags: 'slanted dashes', colors: [C.mist, C.indigo, C.denim],
    uses: { tile: [36, 10, 128], mark: [18, 2, 100], stroke: [2, 0.5, 16, 0.5] },
    cell: ({ tile: s, mark, stroke }) => {
      const drop = (x: number, y: number, length: number, c: Role) => line([x + length * 0.2, y - length * 0.46, x - length * 0.2, y + length * 0.46], stroke, c, { cap: 'round' });
      return { w: s, h: s * 1.4, marks: [drop(s * 0.2, s * 0.35, mark, 1), drop(s * 0.7, s * 0.7, mark * 0.6, 2), drop(s * 0.45, s * 1.15, mark, 1), drop(s * 0.95, s * 1.25, mark * 0.6, 2)] };
    },
  },
  {
    id: 'hatch', label: 'Crosshatch', group: 'Lines and stripes', tags: 'lattice diamond net', colors: [C.paper, C.clay, C.cocoa],
    uses: { tile: [20, 4, 128], stroke: [1.5, 0.25, 24, 0.25] },
    cell: ({ tile: s, stroke }) => ({ w: s, h: s, marks: [line([0, s, s, 0], stroke, 1, RISING), line([0, 0, s, s], stroke, 2, FALLING)] }),
  },
];

/** Bands through a cell in both directions, see-through so they darken where they cross. */
const plaid = (s: number, bands: ReadonlyArray<readonly [number, number, Role, number]>): Mark[] => {
  const out: Mark[] = [];
  for (const [at, width, c, alpha] of bands) out.push(line([0, at * s, s, at * s], width * s, c, { ...ACROSS, alpha }));
  for (const [at, width, c, alpha] of bands) out.push(line([at * s, 0, at * s, s], width * s, c, { ...DOWN, alpha }));
  return out;
};

const checks: PatternDef[] = [
  {
    id: 'checker', label: 'Checker', group: 'Checks and plaids', tags: 'chess ichimatsu squares', colors: [C.white, '#12181F'],
    uses: { tile: [32, 4, 200] },
    cell: ({ tile: s }) => ({ w: s, h: s, marks: [rect(0, 0, s / 2, s / 2, 1), rect(s / 2, s / 2, s / 2, s / 2, 1)] }),
  },
  {
    id: 'gingham', label: 'Gingham', group: 'Checks and plaids', tags: 'vichy picnic', colors: [C.white, C.brick],
    uses: { tile: [32, 4, 200] },
    cell: ({ tile: s }) => ({ w: s, h: s, marks: plaid(s, [[0.5, 0.5, 1, 0.55]]) }),
  },
  {
    id: 'tartan', label: 'Tartan', group: 'Checks and plaids', tags: 'plaid scottish kilt', colors: [C.brick, C.navy, C.forest, C.butter],
    uses: { tile: [96, 24, 300] },
    cell: ({ tile: s }) => ({ w: s, h: s, marks: plaid(s, [[0.5, 0.3, 1, 0.6], [0.29, 0.05, 1, 0.6], [0.71, 0.05, 1, 0.6], [0.5, 0.08, 2, 0.75], [0, 0.028, 3, 0.95], [0.12, 0.05, 1, 0.45], [0.88, 0.05, 1, 0.45]]) }),
  },
  {
    id: 'houndstooth', label: 'Houndstooth', group: 'Checks and plaids', tags: 'dogtooth tweed', colors: [C.paper, C.ink],
    uses: { tile: [36, 8, 200] },
    cell: ({ tile: s }) => {
      const u = s / 4;
      const tooth = [0, 0, 2, -2, 2, -1, 1, 0, 3, 0, 2, 1, 2, 2, 1, 2, 0, 3, 0, 1, -1, 2, -2, 2].map((v) => v * u);
      return { w: s, h: s, marks: [poly(tooth, 1)] };
    },
  },
  {
    id: 'tattersall', label: 'Tattersall', group: 'Checks and plaids', tags: 'shirt check windowpane', colors: [C.paper, C.indigo, C.coral],
    uses: { tile: [44, 8, 200], stroke: [1.5, 0.5, 16, 0.5] },
    cell: ({ tile: s, stroke }) => ({ w: s, h: s, marks: plaid(s, [[0.25, stroke / s, 1, 0.9], [0.75, stroke / s, 2, 0.9]]) }),
  },
  {
    id: 'argyle', loose: true, label: 'Argyle', group: 'Checks and plaids', tags: 'diamonds knit golf', colors: [C.navy, C.denim, C.brick, C.paper],
    uses: { tile: [56, 16, 200], stroke: [1.25, 0.25, 8, 0.25] },
    cell: ({ tile: w, stroke }) => {
      const h = w * 1.5;
      const marks = [poly([w / 2, 0, w, h / 2, w / 2, h, 0, h / 2], 1), poly([w / 2, h, w, h * 1.5, w / 2, h * 2, 0, h * 1.5], 2)];
      const n = 10;
      for (let row = 0; row < 2; row++) {
        for (let k = 0; k < n; k++) {
          const a = (k + 0.2) / n;
          const b = (k + 0.8) / n;
          marks.push(line([a * w, (a + row) * h, b * w, (b + row) * h], stroke, 3), line([w - a * w, (a + row) * h, w - b * w, (b + row) * h], stroke, 3));
        }
      }
      return { w, h: h * 2, marks };
    },
  },
  {
    id: 'harlequin', label: 'Harlequin', group: 'Checks and plaids', tags: 'diamonds jester lozenge', colors: [C.butter, C.wine, C.paper],
    uses: { tile: [36, 8, 160], mark: [5, 0.5, 40, 0.5] },
    cell: ({ tile: w, mark }) => {
      const h = w * 1.7;
      return { w, h, marks: [poly([w / 2, 0, w, h / 2, w / 2, h, 0, h / 2], 1), disc(w / 2, 0, mark / 2, 2), disc(0, h / 2, mark / 2, 2)] };
    },
  },
  {
    id: 'nested-check', loose: true, label: 'Check in check', group: 'Checks and plaids', tags: 'racing', colors: [C.paper, C.navy, C.coral],
    uses: { tile: [64, 16, 240] },
    cell: ({ tile: s }) => {
      const u = s / 8;
      const marks = [rect(s / 2, 0, s / 2, s / 2, 2), rect(0, s / 2, s / 2, s / 2, 2)];
      for (const at of [0, s / 2]) for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) if ((i + j) % 2 === 0) marks.push(rect(at + i * u, at + j * u, u, u, 1));
      return { w: s, h: s, marks };
    },
  },
  {
    id: 'op-check', label: 'Op art check', group: 'Checks and plaids', tags: 'illusion warp bulge', colors: [C.white, C.ink],
    uses: { tile: [150, 40, 400] },
    cell: ({ tile: s }) => {
      const n = 10;
      const sizes = Array.from({ length: n }, (_, k) => 1 + 0.82 * Math.cos((k * 2 * Math.PI) / n));
      const edges = [0];
      for (const v of sizes) edges.push(edges[edges.length - 1] + (v * s) / n);
      const marks: Mark[] = [];
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if ((i + j) % 2 === 0) marks.push(rect(edges[i], edges[j], edges[i + 1] - edges[i], edges[j + 1] - edges[j], 1));
      return { w: s, h: s, marks };
    },
  },
];

const grids: PatternDef[] = [
  {
    id: 'grid', label: 'Grid', group: 'Grids', tags: 'squares lines', colors: [C.white, '#12181F'],
    uses: { tile: [24, 4, 128], stroke: [1.5, 0.25, 32, 0.25] },
    cell: ({ tile: s, stroke }) => ({ w: s, h: s, marks: [line([0, 0, s, 0], stroke, 1, ACROSS), line([0, 0, 0, s], stroke, 1, DOWN)] }),
  },
  {
    id: 'graph', loose: true, label: 'Graph paper', group: 'Grids', tags: 'millimetre notebook', colors: [C.white, C.denim, C.sky],
    uses: { tile: [80, 20, 300], stroke: [1.25, 0.25, 8, 0.25] },
    cell: ({ tile: s, stroke }) => {
      const marks: Mark[] = [];
      for (let k = 1; k < 5; k++) marks.push(line([0, (k * s) / 5, s, (k * s) / 5], stroke * 0.7, 2, ACROSS), line([(k * s) / 5, 0, (k * s) / 5, s], stroke * 0.7, 2, DOWN));
      marks.push(line([0, 0, s, 0], stroke, 1, ACROSS), line([0, 0, 0, s], stroke, 1, DOWN));
      return { w: s, h: s, marks };
    },
  },
  {
    id: 'blueprint', label: 'Blueprint', group: 'Grids', tags: 'technical nodes', colors: ['#20558A', '#A8C9E4', C.white],
    uses: { tile: [40, 8, 160], stroke: [0.75, 0.25, 8, 0.25], mark: [12, 2, 80] },
    cell: ({ tile: s, stroke, mark }) => ({ w: s, h: s, marks: [line([0, 0, s, 0], stroke, 1, ACROSS), line([0, 0, 0, s], stroke, 1, DOWN), poly(plusPoints(0, 0, mark, stroke * 2.4), 2)] }),
  },
  {
    id: 'nodes', label: 'Grid with nodes', group: 'Grids', tags: 'network points', colors: [C.paper, C.sage, C.forest],
    uses: { tile: [36, 8, 160], stroke: [1.5, 0.25, 16, 0.25], mark: [8, 1, 60, 0.5] },
    cell: ({ tile: s, stroke, mark }) => ({ w: s, h: s, marks: [line([0, 0, s, 0], stroke, 1, ACROSS), line([0, 0, 0, s], stroke, 1, DOWN), disc(0, 0, mark / 2, 2)] }),
  },
  {
    id: 'grid-double', label: 'Double grid', group: 'Grids', tags: 'twin lines', colors: [C.mint, C.teal],
    uses: { tile: [40, 8, 160], stroke: [1.5, 0.25, 16, 0.25], gap: [5, 1, 40, 0.5] },
    cell: ({ tile: s, stroke, gap }) => {
      const a = s / 2 - gap / 2 - stroke / 2;
      return { w: s, h: s, marks: [a, s - a].reduce<Mark[]>((out, v) => out.concat(line([0, v, s, v], stroke, 1, ACROSS), line([v, 0, v, s], stroke, 1, DOWN)), []) };
    },
  },
  {
    id: 'iso-grid', label: 'Isometric grid', group: 'Grids', tags: 'triangle paper', colors: [C.white, C.sea],
    uses: { tile: [28, 6, 160], stroke: [1, 0.25, 16, 0.25] },
    cell: ({ tile: w, stroke }) => {
      const h = w * SQRT3;
      return { w, h, marks: [line([0, 0, w, 0], stroke, 1, ACROSS), line([0, h / 2, w, h / 2], stroke, 1, ACROSS), line([0, 0, w, h], stroke, 1, FALLING), line([0, h, w, 0], stroke, 1, RISING)] };
    },
  },
  {
    id: 'squares-nested', loose: true, label: 'Nested squares', group: 'Grids', tags: 'concentric', colors: [C.cream, C.brick, C.navy],
    uses: { tile: [48, 12, 200], stroke: [2.5, 0.5, 16, 0.5] },
    cell: ({ tile: s, stroke }) => {
      const box = (size: number, c: Role) => outline([s / 2 - size, s / 2 - size, s / 2 + size, s / 2 - size, s / 2 + size, s / 2 + size, s / 2 - size, s / 2 + size], stroke, c);
      return { w: s, h: s, marks: [box(s * 0.42, 1), box(s * 0.27, 2), box(s * 0.12, 1)] };
    },
  },
  {
    id: 'soft-squares', loose: true, label: 'Soft squares', group: 'Grids', tags: 'rounded tiles', colors: [C.paper, C.sea, C.butter, C.coral],
    uses: { tile: [32, 8, 160], gap: [6, 0, 60], mark: [8, 0, 60] },
    cell: ({ tile: s, gap, mark }) => {
      const size = Math.max(1, s - gap);
      const marks: Mark[] = [];
      const order: Role[] = [1, 2, 3, 1, 3, 1, 1, 2, 2];
      for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) marks.push(pill(i * s + (s - size) / 2, j * s + (s - size) / 2, size, size, mark, order[j * 3 + i]));
      return { w: s * 3, h: s * 3, marks };
    },
  },
];

const waves: PatternDef[] = [
  {
    id: 'waves', label: 'Waves', group: 'Waves', tags: 'sine curve', colors: [C.mist, C.indigo],
    uses: { tile: [18, 4, 100], mark: [10, 1, 80], stroke: [2.5, 0.25, 30, 0.25] },
    cell: ({ tile: h, mark, stroke }) => ({ w: 48, h, marks: [trace(wave(pen(), 0, h / 2, 48, mark / 2), stroke, 1, ACROSS)] }),
  },
  {
    id: 'wave-bands', label: 'Wave bands', group: 'Waves', tags: 'retro seventies stripes', colors: [C.cream, C.orange, C.brick, C.mustard],
    uses: { tile: [20, 4, 100], mark: [18, 1, 80] },
    cell: ({ tile: band, mark }) => {
      const w = 80;
      const amp = mark / 2;
      const one = (row: number, c: Role) => {
        const top = band * row + band / 2;
        // Both edges run a hair past the cell, so neighbours overlap instead of leaving a line between them.
        const p = pen().m(-0.6, top - amp).l(0, top - amp);
        wave(p, 0, top, w, amp, true).l(w + 0.6, top - amp).l(w + 0.6, top + band - amp).l(w, top + band - amp);
        const h = w / 2;
        p.c(w - h * SINE, top + band - amp, w - h * (1 - SINE), top + band + amp, w - h, top + band + amp);
        p.c(h - h * SINE, top + band + amp, h - h * (1 - SINE), top + band - amp, 0, top + band - amp).l(-0.6, top + band - amp).z();
        return shape(p, c);
      };
      return { w, h: band * 4, marks: [one(0, 1), one(1, 2), one(2, 3)] };
    },
  },
  {
    id: 'hills', label: 'Rolling hills', group: 'Waves', tags: 'dunes layered landscape', colors: [C.mint, C.sage, C.forest, C.olive],
    uses: { tile: [30, 8, 120], mark: [26, 2, 100] },
    cell: ({ tile: row, mark }) => {
      const w = 120;
      const marks: Mark[] = [];
      for (let k = 0; k < 4; k++) {
        const y = row * k + row;
        const x = (k % 2) * (w / 2) + (k > 1 ? w * 0.18 : 0);
        const p = wave(pen().m(x - 0.6, y - mark / 2).l(x, y - mark / 2), x, y, w, mark / 2, true).l(x + w + 0.6, y - mark / 2).l(x + w + 0.6, y + row * 2 + mark).l(x - 0.6, y + row * 2 + mark).z();
        marks.push(shape(p, ([1, 2, 3, 0] as Role[])[k], { z: y }));
      }
      return { w, h: row * 4, marks, stacked: true };
    },
  },
  {
    id: 'ogee', label: 'Ogee', group: 'Waves', tags: 'damask onion', colors: [C.teal, C.paper, C.mustard],
    uses: { tile: [64, 16, 200], stroke: [2, 0.5, 16, 0.5] },
    cell: ({ tile: w, stroke }) => {
      const h = w * 1.55;
      const side = (x0: number, x1: number, k: number) => {
        const d = h / 2;
        return trace(pen().m(x0, 0).c(x0, d * k, x1, d * (1 - k), x1, d).c(x1, d + d * k, x0, h - d * k, x0, h), stroke, 1, DOWN);
      };
      const drop = (cx: number, cy: number, size: number, c: Role) => {
        const a = (w / 2) * size;
        const b = (h / 2) * size;
        return shape(pen().m(cx, cy - b).c(cx, cy - b * 0.55, cx + a, cy - b * 0.45, cx + a, cy).c(cx + a, cy + b * 0.45, cx, cy + b * 0.55, cx, cy + b).c(cx, cy + b * 0.55, cx - a, cy + b * 0.45, cx - a, cy).c(cx - a, cy - b * 0.45, cx, cy - b * 0.55, cx, cy - b).z(), c);
      };
      return { w, h, marks: [side(w / 2, 0, 0.45), side(w / 2, w, 0.45), drop(w / 2, h / 2, 0.62, 2), drop(0, 0, 0.62, 2), drop(w / 2, h / 2, 0.3, 1), drop(0, 0, 0.3, 1)] };
    },
  },
  {
    id: 'water', loose: true, label: 'Water', group: 'Waves', tags: 'river sea map', colors: [C.sky, C.indigo, C.white],
    uses: { tile: [64, 24, 200], stroke: [2.5, 0.5, 12, 0.5] },
    cell: ({ tile: s, stroke }) => {
      const long = s * 0.52;
      const some = (cx: number, cy: number) => [-1, 0, 1].map((k) => trace(wave(pen(), cx - long / 2 + (k * long) / 8, cy + k * s * 0.12, long, s * 0.03), stroke, k === 0 ? 2 : 1, { cap: 'round' }));
      return { w: s, h: s, marks: [...some(s / 4, s / 4), ...some(s * 0.75, s * 0.75)] };
    },
  },
  {
    id: 'scallops', label: 'Scalloped lines', group: 'Waves', tags: 'lace arches trim', colors: [C.blush, C.brick, C.paper],
    uses: { tile: [28, 8, 120], stroke: [2, 0.5, 16, 0.5] },
    cell: ({ tile: s, stroke }) => ({
      w: s, h: s,
      marks: [trace(pen().arc(s / 2, s * 0.05, s / 2, 180, 0), stroke, 1, { ...ACROSS, join: 'round' }), trace(pen().arc(s / 2, s * 0.05, s * 0.3, 180, 0), stroke * 0.6, 2), disc(0, s * 0.62, stroke * 1.2, 1), line([0, s * 0.05, s, s * 0.05], stroke * 0.6, 1, ACROSS)],
    }),
  },
  {
    id: 'op-waves', label: 'Op art waves', group: 'Waves', tags: 'illusion movement', colors: [C.white, C.ink],
    uses: { tile: [7, 2, 40, 0.5], mark: [10, 1, 60], stroke: [3, 0.25, 20, 0.25] },
    cell: ({ tile: row, mark, stroke }) => {
      const n = 16;
      const marks: Mark[] = [];
      for (let k = 0; k < n; k++) marks.push(trace(wave(pen(), 16 * Math.sin((k * 2 * Math.PI) / n), row * (k + 0.5), 64, mark / 2), stroke, 1, ACROSS));
      return { w: 64, h: row * n, marks };
    },
  },
];

const zigzags: PatternDef[] = [
  {
    id: 'zigzag', label: 'Zigzag', group: 'Zigzag and herringbone', colors: [C.butter, C.navy],
    uses: { tile: [24, 4, 128], mark: [12, 1, 128], stroke: [3, 0.25, 40, 0.25] },
    cell: ({ tile: s, mark, stroke }) => {
      const a = Math.min(mark, Math.max(1, s - stroke)) / 2;
      return { w: s, h: s, marks: [line([0, s / 2 + a, s / 2, s / 2 - a, s, s / 2 + a], stroke, 1, ACROSS)] };
    },
  },
  {
    id: 'chevron', loose: true, label: 'Chevron', group: 'Zigzag and herringbone', tags: 'missoni stripes', colors: [C.paper, C.coral, C.indigo],
    uses: { tile: [48, 8, 200], stroke: [11, 1, 60, 0.5] },
    cell: ({ tile: s, stroke }) => {
      const row = s * 0.65;
      const one = (y: number, c: Role) => line([0, y + s / 4, s / 2, y - s / 4, s, y + s / 4], Math.min(stroke, row), c, ACROSS);
      return { w: s, h: row * 2, marks: [one(row / 2, 1), one(row * 1.5, 2)] };
    },
  },
  {
    id: 'arrowheads', loose: true, label: 'Arrowheads', group: 'Zigzag and herringbone', tags: 'direction tribal', colors: [C.sand, C.cocoa, C.brick],
    uses: { tile: [32, 8, 160], mark: [20, 2, 120] },
    cell: ({ tile: s, mark }) => {
      const head = (x: number, y: number, c: Role) => {
        const a = mark / 2;
        return poly([x - a, y + a * 0.4, x, y - a * 0.6, x + a, y + a * 0.4, x + a, y + a * 0.95, x, y - a * 0.05, x - a, y + a * 0.95], c);
      };
      return { w: s * 2, h: s * 1.1, marks: [head(s / 2, s * 0.5, 1), head(s * 1.5, s * 0.5, 2)] };
    },
  },
  {
    id: 'herringbone', loose: true, label: 'Herringbone', group: 'Zigzag and herringbone', tags: 'parquet floor planks', colors: [C.cream, C.tan, C.clay], turn: 45,
    uses: { tile: [72, 24, 240], gap: [2, 0, 16, 0.5] },
    cell: ({ tile: s, gap }) => {
      // Planks of 4 by 1. Counting down the diagonal, four cells belong to a lying plank and the next four to a standing one.
      const u = s / 8;
      const marks: Mark[] = [];
      for (let k = 0; k < 8; k++) marks.push(rect(k * u + gap / 2, k * u + gap / 2, 4 * u - gap, u - gap, 1), rect(k * u + gap / 2, (k + 1) * u + gap / 2, u - gap, 4 * u - gap, 2));
      return { w: s, h: s, marks };
    },
  },
  {
    id: 'twill-tweed', label: 'Herringbone tweed', group: 'Zigzag and herringbone', tags: 'fabric jacket', colors: [C.stone, C.ink],
    uses: { tile: [48, 12, 200], stroke: [4, 0.5, 30, 0.5], gap: [4, 0.5, 30, 0.5] },
    cell: ({ tile: w, stroke: t, gap }) => {
      const h = t + gap;
      const d = w / 2;
      return { w, h, marks: [poly([0, 0, d, d, d, d + t, 0, t], 1), poly([d, d + h / 2, w, h / 2, w, h / 2 + t, d, d + h / 2 + t], 1)] };
    },
  },
  {
    id: 'steps', label: 'Steps', group: 'Zigzag and herringbone', tags: 'stairs', colors: [C.navy, C.coral, C.sky],
    uses: { tile: [64, 12, 240], stroke: [6, 0.5, 40, 0.5] },
    cell: ({ tile: s, stroke }) => {
      const q = s / 4;
      const stairs = (y: number) => [0, 0, 1, 0, 1, 1, 2, 1, 2, 2, 3, 2, 3, 3, 4, 3, 4, 4].map((v, i) => v * q + (i % 2 === 0 ? 0 : y));
      return { w: s, h: s, marks: [line(stairs(0), stroke, 1, FALLING), line(stairs(s / 2), stroke / 2, 2, FALLING)] };
    },
  },
  {
    id: 'lightning', label: 'Lightning bolts', group: 'Zigzag and herringbone', tags: 'flash energy storm', colors: [C.ink, C.mustard, C.grey],
    uses: { tile: [60, 16, 200], mark: [30, 4, 160] },
    cell: ({ tile: s, mark }) => {
      const bolt = (x: number, y: number, c: Role) => poly([0.16, -0.5, -0.3, 0.08, -0.04, 0.08, -0.16, 0.5, 0.3, -0.12, 0.04, -0.12].map((v, i) => v * mark + (i % 2 === 0 ? x : y)), c);
      return { w: s, h: s, marks: [bolt(s / 4, s / 4, 1), bolt(s * 0.75, s * 0.75, 2)] };
    },
  },
];

const triangle = (cx: number, cy: number, side: number, up: boolean): number[] => ngon(3, cx, cy, side / SQRT3, up ? -90 : 90);

const triangles: PatternDef[] = [
  {
    id: 'triangles', label: 'Triangles', group: 'Triangles', colors: [C.mint, C.forest],
    uses: { tile: [28, 4, 128], mark: [14, 1, 128] },
    cell: ({ tile: s, mark }) => ({ w: s, h: s, marks: [poly(triangle(s / 2, s / 2 + mark * 0.07, mark, true), 1)] }),
  },
  {
    id: 'triangle-mosaic', loose: true, label: 'Triangle mosaic', group: 'Triangles', tags: 'random tessellation', colors: [C.cream, C.teal, C.sea, C.orange], seeded: true,
    uses: { tile: [32, 8, 160] },
    cell: ({ tile: a, rand }) => {
      const h = (a * SQRT3) / 2;
      const marks: Mark[] = [];
      for (let j = 0; j < 4; j++) {
        for (let i = 0; i < 6; i++) {
          const x = i * a + (j % 2) * (a / 2);
          for (const pts of [[x, (j + 1) * h, x + a, (j + 1) * h, x + a / 2, j * h], [x + a / 2, j * h, x + a * 1.5, j * h, x + a, (j + 1) * h]]) {
            const c = Math.floor(rand() * 4) as Role;
            if (c > 0) marks.push(snug(poly(pts, c)));
          }
        }
      }
      return { w: a * 6, h: h * 4, marks };
    },
  },
  {
    id: 'pinwheels', loose: true, label: 'Pinwheels', group: 'Triangles', tags: 'quilt windmill', colors: [C.paper, C.indigo, C.coral],
    uses: { tile: [48, 12, 200] },
    cell: ({ tile: s }) => {
      const m = s / 2;
      return { w: s, h: s, marks: [poly([0, 0, m, 0, m, m], 1), poly([s, 0, s, m, m, m], 2), poly([s, s, m, s, m, m], 1), poly([0, s, 0, m, m, m], 2)] };
    },
  },
  {
    id: 'triangles-nested', loose: true, label: 'Nested triangles', group: 'Triangles', tags: 'concentric', colors: [C.navy, C.butter, C.coral],
    uses: { tile: [56, 16, 200], stroke: [2, 0.5, 16, 0.5] },
    cell: ({ tile: a, stroke }) => {
      const h = (a * SQRT3) / 2;
      const marks: Mark[] = [];
      const nest = (x: number, y: number, up: boolean, c: Role) => {
        for (const size of [0.82, 0.5]) marks.push(outline(triangle(x, y, a * size, up), stroke, c));
        marks.push(poly(triangle(x, y, a * 0.2, up), c));
      };
      for (let j = 0; j < 2; j++) {
        const x = (j % 2) * (a / 2);
        nest(x + a / 2, j * h + (h * 2) / 3, true, 1);
        nest(x + a, j * h + h / 3, false, 2);
      }
      return { w: a, h: h * 2, marks };
    },
  },
  {
    id: 'flying-geese', loose: true, label: 'Flying geese', group: 'Triangles', tags: 'quilt migration', colors: [C.paper, C.forest, C.mustard, C.sage],
    uses: { tile: [44, 12, 160], gap: [12, 0, 60] },
    cell: ({ tile: s, gap }) => ({
      w: s + gap, h: s * 1.5,
      marks: [line([s + gap / 2, 0, s + gap / 2, s * 1.5], gap, 3, DOWN), ...([1, 2, 1] as Role[]).map((c, k) => poly([0, (k + 1) * (s / 2), s / 2, k * (s / 2), s, (k + 1) * (s / 2)], c))],
    }),
  },
  {
    id: 'half-squares', loose: true, label: 'Half squares', group: 'Triangles', tags: 'quilt sawtooth bunting', colors: [C.butter, C.brick, C.navy],
    uses: { tile: [32, 8, 160] },
    cell: ({ tile: s }) => ({ w: s * 2, h: s * 2, marks: [poly([0, 0, s, 0, 0, s], 1), poly([s, 0, s * 2, 0, s * 2, s], 2), poly([0, s, s, s * 2, 0, s * 2], 2), poly([s * 2, s, s * 2, s * 2, s, s * 2], 1)] }),
  },
];

const R3 = 1 / SQRT3;
/** Middles of pointed-top hexagons `a` wide, `cols` by `rows` of them, with their slanted-axis numbers for colouring. */
function hexes(a: number, cols: number, rows: number, fn: (x: number, y: number, q: number, r: number) => void): { w: number; h: number } {
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) fn((c + (r % 2) / 2 + 0.5) * a, (r * 1.5 + 1) * a * R3, c - Math.floor(r / 2), r);
  return { w: cols * a, h: rows * 1.5 * a * R3 };
}
const hex = (x: number, y: number, a: number): number[] => ngon(6, x, y, a * R3);

const hexagons: PatternDef[] = [
  {
    id: 'hexagons', label: 'Hexagons', group: 'Hexagons', tags: 'honeycomb outline', colors: [C.butter, C.cocoa],
    uses: { tile: [32, 4, 160], stroke: [2, 0.25, 32, 0.25] },
    cell: ({ tile: a, stroke }) => {
      // Each hexagon brings three of its six sides, so no side is drawn twice.
      const marks: Mark[] = [];
      const size = hexes(a, 1, 2, (x, y) => marks.push(line(hex(x, y, a).slice(6).concat(hex(x, y, a).slice(0, 2)), stroke, 1, { cap: 'round', join: 'round' })));
      return { ...size, marks };
    },
  },
  {
    id: 'honeycomb', loose: true, label: 'Honeycomb', group: 'Hexagons', tags: 'filled bee', colors: [C.cream, C.mustard, C.orange],
    uses: { tile: [36, 8, 160], gap: [4, 0, 40, 0.5] },
    cell: ({ tile: a, gap }) => {
      const marks: Mark[] = [];
      const size = hexes(a, 3, 2, (x, y, q) => marks.push(poly(hex(x, y, Math.max(1, a - gap)), q === 1 ? 2 : 1)));
      return { ...size, marks };
    },
  },
  {
    id: 'hex-nested', label: 'Nested hexagons', group: 'Hexagons', tags: 'concentric carbon', colors: [C.ink, C.sea, C.paper],
    uses: { tile: [56, 16, 200], stroke: [2, 0.5, 16, 0.5] },
    cell: ({ tile: a, stroke }) => {
      const marks: Mark[] = [];
      const size = hexes(a, 1, 2, (x, y) => marks.push(outline(hex(x, y, a * 0.9), stroke, 1), outline(hex(x, y, a * 0.6), stroke, 2), poly(hex(x, y, a * 0.28), 1)));
      return { ...size, marks };
    },
  },
  {
    id: 'hex-flowers', loose: true, label: 'Hexagon flowers', group: 'Hexagons', tags: "grandmother's garden quilt", colors: [C.paper, C.coral, C.mustard, C.sage],
    uses: { tile: [24, 6, 100], gap: [1.5, 0, 20, 0.5] },
    cell: ({ tile: a, gap }) => {
      const marks: Mark[] = [];
      const mod = (n: number) => ((n % 3) + 3) % 3;
      const size = hexes(a, 3, 6, (x, y, q, r) => {
        const kind = `${mod(q)}${mod(r)}`;
        marks.push(poly(hex(x, y, Math.max(1, a - gap)), kind === '00' ? 2 : kind === '11' || kind === '22' ? 3 : 1));
      });
      return { ...size, marks };
    },
  },
  {
    id: 'hex-mosaic', loose: true, label: 'Hexagon mosaic', group: 'Hexagons', tags: 'three colours bathroom tile', colors: [C.white, C.indigo, C.sky, C.denim],
    uses: { tile: [36, 8, 160], gap: [2, 0, 30, 0.5] },
    cell: ({ tile: a, gap }) => {
      const marks: Mark[] = [];
      const size = hexes(a, 3, 2, (x, y, q, r) => marks.push(poly(hex(x, y, Math.max(1, a - gap)), ((((q - r) % 3) + 3) % 3 + 1) as Role)));
      return { ...size, marks };
    },
  },
  {
    id: 'hex-triangles', loose: true, label: 'Hexagons and triangles', group: 'Hexagons', tags: 'trihexagonal', colors: [C.paper, C.teal, C.mustard, C.sea],
    uses: { tile: [56, 12, 200], gap: [2, 0, 24, 0.5] },
    cell: ({ tile: w, gap }) => {
      const a = w / 2;
      const h = w * SQRT3;
      const marks: Mark[] = [];
      for (const [x, y] of [[0, 0], [a, h / 2]]) {
        marks.push(poly(ngon(6, x, y, Math.max(0.5, a - gap * R3), 0), 1));
        for (const up of [false, true]) marks.push(poly(triangle(x + a, y + (up ? 1 : -1) * a * R3, Math.max(0.5, a - gap * SQRT3), up), up ? 2 : 3));
      }
      return { w, h, marks };
    },
  },
];

/** A fish scale of width s with its upper edge cut by the two scales above it. Rows are s/2 apart. */
function scale(cx: number, y: number, s: number): Pen {
  const r = s / 2;
  return pen().arc(cx, y, r, 180, 0).arc(cx + r, y - r, r, 90, 180, true).arc(cx - r, y - r, r, 0, 90, true).z();
}

const scales: PatternDef[] = [
  {
    id: 'scales', label: 'Fish scales', group: 'Scales', tags: 'mermaid outline', colors: [C.mint, C.teal],
    uses: { tile: [32, 8, 160], stroke: [2, 0.25, 20, 0.25] },
    cell: ({ tile: s, stroke }) => ({ w: s, h: s, marks: [trace(pen().arc(s / 2, 0, s / 2, 180, 0), stroke, 1, { ...ACROSS, join: 'round' }), trace(pen().arc(0, s / 2, s / 2, 180, 0), stroke, 1, { ...ACROSS, join: 'round' })] }),
  },
  {
    id: 'scales-filled', loose: true, label: 'Roof tiles', group: 'Scales', tags: 'filled rows', colors: [C.cream, C.brick, C.clay, C.rose],
    uses: { tile: [36, 8, 160] },
    cell: ({ tile: s }) => ({ w: s, h: s * 2, marks: ([1, 2, 3, 2] as Role[]).map((c, k) => snug(shape(scale(((k % 2) * s) / 2, (k * s) / 2, s), c))) }),
  },
  {
    id: 'scales-halved', loose: true, label: 'Two-tone scales', group: 'Scales', tags: 'shaded', colors: [C.navy, C.denim, C.sky],
    uses: { tile: [36, 8, 160], gap: [2, 0, 16, 0.5] },
    cell: ({ tile: s, gap }) => {
      const r = s / 2;
      const by = (s - gap * 1.6) / s;
      const marks: Mark[] = [];
      for (let k = 0; k < 2; k++) {
        const cx = k * r;
        const y = k * r;
        const fit = (m: Mark): Mark => ({ ...m, ...(m.t === 'path' ? { xy: m.xy.map((v, i) => (i % 2 === 0 ? cx + (v - cx) * by : y + (v - y) * by)) } : {}) }) as Mark;
        marks.push(fit(shape(pen().arc(cx, y, r, 180, 90).l(cx, y - r).arc(cx - r, y - r, r, 0, 90, true).z(), 1)), fit(shape(pen().arc(cx, y, r, 0, 90).l(cx, y - r).arc(cx + r, y - r, r, 180, 90, true).z(), 2)));
      }
      return { w: s, h: s, marks };
    },
  },
  {
    id: 'scales-pointed', loose: true, label: 'Dragon scales', group: 'Scales', tags: 'pointed armour leaves', colors: [C.forest, C.sage, C.butter],
    uses: { tile: [36, 8, 160], stroke: [1.5, 0.25, 12, 0.25] },
    cell: ({ tile: s, stroke }) => {
      const drop = s * 0.72;
      const row = s * 0.62;
      const marks: Mark[] = [];
      for (let k = 0; k < 2; k++) {
        const x = (k * s) / 2;
        const y = k * row;
        marks.push(trace(pen().m(x, y).c(x, y + drop * 0.5, x + s * 0.32, y + drop * 0.72, x + s / 2, y + drop).c(x + s * 0.68, y + drop * 0.72, x + s, y + drop * 0.5, x + s, y), stroke, 1, ACROSS));
        const a = s * 0.13;
        marks.push(shape(pen().m(x + s / 2, y + drop * 0.12).c(x + s / 2 + a, y + drop * 0.3, x + s / 2 + a, y + drop * 0.5, x + s / 2, y + drop * 0.72).c(x + s / 2 - a, y + drop * 0.5, x + s / 2 - a, y + drop * 0.3, x + s / 2, y + drop * 0.12).z(), 2));
      }
      return { w: s, h: row * 2, marks };
    },
  },
  {
    id: 'shells', loose: true, label: 'Shells', group: 'Scales', tags: 'scallop ribs sea', colors: [C.paper, C.rose, C.wine],
    uses: { tile: [48, 12, 200], stroke: [1.5, 0.25, 12, 0.25] },
    cell: ({ tile: s, stroke }) => {
      const r = s / 2;
      const marks: Mark[] = [];
      for (let k = 0; k < 2; k++) {
        const cx = k * r;
        const y = k * r;
        const ribs = pen();
        // Each rib runs from the hinge at the top of the scale to its rim.
        for (let i = 1; i < 6; i++) {
          const a = (180 * i) / 6;
          const from = { x: cx, y: y - r * 0.62 };
          const to = { x: cx + r * 0.9 * Math.cos((a * Math.PI) / 180), y: y + r * 0.9 * Math.sin((a * Math.PI) / 180) };
          ribs.m(from.x + (to.x - from.x) * 0.24, from.y + (to.y - from.y) * 0.24).l(to.x, to.y);
        }
        marks.push(trace(pen().arc(cx, y, r, 180, 0), stroke * 1.6, 2, { ...ACROSS, join: 'round' }), trace(ribs, stroke, 1, { cap: 'round' }), disc(cx, y - r * 0.62, stroke * 1.6, 2));
      }
      return { w: s, h: s, marks };
    },
  },
];

/** Turned copies of one mark about a point: `n` of them around the full circle. */
export const around = (n: number, cx: number, cy: number, make: (k: number) => Mark): Mark[] => Array.from({ length: n }, (_, k) => turned(make(k), (360 / n) * k, cx, cy));

export const BASIC: PatternDef[] = [...dots, ...lines, ...checks, ...grids, ...waves, ...zigzags, ...triangles, ...hexagons, ...scales];

// Polygon backgrounds: a frame covered edge to edge by triangles or Voronoi cells, each in one flat colour.
import { delaunay, neighbours } from './delaunay';
import { cleanHex, f } from './geometry';
import { hexOf, labOf, labOfLinear, rampAt, shaded, type Lab } from './polygons/colour';
import { coverOf, meanUnder, type EdgeMap, type Pixels } from './polygons/picture';
import { edgePoints, evenPoints, jitterPoints, randomPoints, ringPoints, type Field } from './polygons/points';
import { clampSeed, createRandom } from './random';

export type ShapeKind = 'triangles' | 'cells' | 'grid';
export type PointKind = 'jitter' | 'even' | 'random' | 'rings' | 'edges';
export type ColourSource = 'gradient' | 'single' | 'picture';

export interface PolygonOptions {
  shape: ShapeKind;
  points: PointKind;
  /** About how far apart the corners are, in px. */
  cell: number;
  /** 0 to 100. */
  variance: number;
  seed: number;
  source: ColourSource;
  /** 2 to 6 colours of the gradient. */
  colors: string[];
  ramp: 'linear' | 'radial';
  /** Where a linear gradient runs to, in degrees: 0 is right, 90 is down. */
  angle: number;
  /** How far a shape may stray from its place in the gradient, 0 to 100. */
  scatter: number;
  /** The one colour that light and shade are made from. */
  base: string;
  /** How strongly the light falls, 0 to 100. */
  relief: number;
  /** Where the light comes from, in degrees: 0 is right, 90 is below. */
  light: number;
  /** The middle of a radial gradient and of rings, in percent of the frame. */
  cx: number;
  cy: number;
  lines: boolean;
  lineColor: string;
  lineWidth: number;
}

export const DEFAULT_POLYGONS: PolygonOptions = {
  shape: 'triangles',
  points: 'jitter',
  cell: 110,
  variance: 75,
  seed: 4210,
  source: 'gradient',
  colors: ['#0B2F40', '#1E6F78', '#8DBFA9', '#F1DDB0'],
  ramp: 'linear',
  angle: 65,
  scatter: 14,
  base: '#2F6B5E',
  relief: 30,
  light: 235,
  cx: 50,
  cy: 50,
  lines: false,
  lineColor: '#FFFFFF',
  lineWidth: 1,
};

export const MIN_COLORS = 2;
export const MAX_COLORS = 6;
/** The most corners a mesh gets. A finer cell size than this allows is raised, and the panel says so. */
export const MAX_POINTS = 9000;
/** From here on a frame of vectors is slow to work with, and past the second number it is not made. */
export const MANY_SHAPES = 3000;
export const MOST_SHAPES = 12000;

export type Place = 'vectors' | 'image' | 'fill';

export interface PolygonSettings {
  options: PolygonOptions;
  /** The preset the options came from, for the mark in the list. */
  preset: string;
  width: number;
  height: number;
  place: Place;
}

const between = (raw: unknown, min: number, max: number, fallback: number): number => (typeof raw === 'number' && isFinite(raw) ? Math.min(max, Math.max(min, raw)) : fallback);
const oneOf = <T extends string>(raw: unknown, all: ReadonlyArray<T>, fallback: T): T => (all.indexOf(raw as T) >= 0 ? (raw as T) : fallback);

/** Settings from whatever was saved. A picture is not saved, and until one is chosen again the gradient stands in for it. */
export function readPolygons(raw: unknown): PolygonSettings {
  const s = (raw !== null && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const o = (s.options !== null && typeof s.options === 'object' ? s.options : {}) as Record<string, unknown>;
  const d = DEFAULT_POLYGONS;
  const colors = (Array.isArray(o.colors) ? o.colors : []).map((c) => (typeof c === 'string' ? cleanHex(c, '') : '')).filter((c) => c !== '');
  return {
    options: {
      shape: oneOf(o.shape, ['triangles', 'cells', 'grid'], d.shape),
      points: oneOf(o.points, ['jitter', 'even', 'random', 'rings', 'edges'], d.points),
      cell: between(o.cell, 12, 600, d.cell),
      variance: between(o.variance, 0, 100, d.variance),
      seed: clampSeed(between(o.seed, 1, 99999, d.seed)),
      source: oneOf(o.source, ['gradient', 'single', 'picture'], d.source),
      colors: colors.length >= MIN_COLORS ? colors.slice(0, MAX_COLORS) : d.colors.slice(),
      ramp: oneOf(o.ramp, ['linear', 'radial'], d.ramp),
      angle: between(o.angle, 0, 360, d.angle),
      scatter: between(o.scatter, 0, 100, d.scatter),
      base: typeof o.base === 'string' ? cleanHex(o.base, d.base) : d.base,
      relief: between(o.relief, 0, 100, d.relief),
      light: between(o.light, 0, 360, d.light),
      cx: between(o.cx, 0, 100, d.cx),
      cy: between(o.cy, 0, 100, d.cy),
      lines: o.lines === true,
      lineColor: typeof o.lineColor === 'string' ? cleanHex(o.lineColor, d.lineColor) : d.lineColor,
      lineWidth: between(o.lineWidth, 0.25, 20, d.lineWidth),
    },
    preset: typeof s.preset === 'string' ? s.preset : '',
    width: Math.round(between(s.width, 16, 8000, 1920)),
    height: Math.round(between(s.height, 16, 8000, 1080)),
    place: oneOf(s.place, ['vectors', 'image', 'fill'], 'vectors'),
  };
}

export interface Picture {
  pixels: Pixels;
  edges: EdgeMap;
}

export interface Shape {
  /** Corners as flat [x, y, …], cut to the frame. */
  xy: number[];
  fill: string;
}

export interface Art {
  width: number;
  height: number;
  shapes: Shape[];
  /** Every side between two shapes once, as flat [x1, y1, x2, y2, …]. Empty when lines are off. */
  lines: number[];
  /** The cell size used, larger than asked for when the frame would need too many points. */
  cell: number;
}

/** Keep the part of a convex polygon where a·x + b·y <= c. */
function cut(xy: ReadonlyArray<number>, a: number, b: number, c: number): number[] {
  const out: number[] = [];
  const n = xy.length;
  for (let i = 0; i < n; i += 2) {
    const [x, y] = [xy[i], xy[i + 1]];
    const [nx, ny] = [xy[(i + 2) % n], xy[(i + 3) % n]];
    const here = a * x + b * y - c;
    const there = a * nx + b * ny - c;
    if (here <= 0) out.push(x, y);
    if ((here < 0 && there > 0) || (here > 0 && there < 0)) {
      const k = here / (here - there);
      out.push(x + (nx - x) * k, y + (ny - y) * k);
    }
  }
  return out;
}

export function areaOf(xy: ReadonlyArray<number>): number {
  let sum = 0;
  for (let i = 0; i < xy.length; i += 2) {
    const j = (i + 2) % xy.length;
    sum += xy[i] * xy[j + 1] - xy[i + 1] * xy[j];
  }
  return Math.abs(sum) / 2;
}

const toFrame = (xy: ReadonlyArray<number>, w: number, h: number): number[] => cut(cut(cut(cut(xy, -1, 0, 0), 1, 0, w), 0, -1, 0), 0, 1, h);

/** The cell size that should keep a frame within MAX_POINTS. Spreads with fine parts take more points than their cell size says. */
export function usableCell(options: PolygonOptions, width: number, height: number): number {
  const v = options.variance / 100;
  const extra = options.shape === 'grid' ? 1 : options.points === 'edges' ? 1 + 2 * v : options.points === 'even' ? 1 + 1.8 * v * v : 1;
  const most = MAX_POINTS / extra;
  let cell = Math.max(options.cell, 4);
  while (((width + 3 * cell) * (height + 3 * cell)) / (cell * cell * 0.74) > most) cell *= 1.04;
  return cell > options.cell ? Math.ceil(cell) : options.cell;
}

/** Same-sided triangles in rows, with the shared corners pushed around by the variance. */
function triangleGrid(width: number, height: number, cell: number, variance: number, random: () => number): number[][] {
  const nx = Math.max(1, Math.round(width / cell));
  const side = width / nx;
  const ny = Math.max(1, Math.round(height / (side * 0.8660254)));
  const rise = height / ny;
  const corner: Array<[number, number]> = [];
  const cols = nx + 4;
  for (let j = -1; j <= ny + 1; j++)
    for (let i = -2; i < cols - 2; i++) corner.push([(i + (j % 2 === 0 ? 0 : 0.5)) * side + (random() - 0.5) * side * variance * 0.8, j * rise + (random() - 0.5) * rise * variance * 0.8]);
  const at = (i: number, j: number): [number, number] => corner[j * cols + i];
  const out: number[][] = [];
  const add = (...p: Array<[number, number]>) => out.push([p[0][0], p[0][1], p[1][0], p[1][1], p[2][0], p[2][1]]);
  for (let j = 0; j < ny + 2; j++)
    for (let i = 0; i < cols - 1; i++) {
      // Odd rows sit half a side to the right, and the first row here is row -1.
      if (j % 2 === 0) {
        add(at(i, j), at(i + 1, j), at(i + 1, j + 1));
        add(at(i, j), at(i + 1, j + 1), at(i, j + 1));
      } else {
        add(at(i, j), at(i + 1, j), at(i, j + 1));
        add(at(i + 1, j), at(i + 1, j + 1), at(i, j + 1));
      }
    }
  return out;
}

/** The polygons over a frame before they are cut to it, or null when it took too many points to cover it all. */
function mesh(options: PolygonOptions, width: number, height: number, cell: number, picture: Picture | null): number[][] | null {
  const random = createRandom(options.seed);
  const variance = options.variance / 100;
  if (options.shape === 'grid') return triangleGrid(width, height, cell, variance, random);
  const field: Field = { width, height, cell, variance, random, most: MAX_POINTS };
  const xy =
    options.points === 'edges' && picture
      ? edgePoints(field, picture.edges, coverOf(picture.pixels, width, height))
      : options.points === 'random'
        ? randomPoints(field)
        : options.points === 'even' || options.points === 'edges'
          ? evenPoints(field)
          : options.points === 'rings'
            ? ringPoints(field, (options.cx / 100) * width, (options.cy / 100) * height)
            : jitterPoints(field);
  if (xy.length / 2 >= MAX_POINTS) return null;
  const tri = delaunay(xy);
  const out: number[][] = [];
  if (options.shape === 'triangles') {
    for (let t = 0; t < tri.length; t += 3) {
      const [a, b, c] = [2 * tri[t], 2 * tri[t + 1], 2 * tri[t + 2]];
      out.push([xy[a], xy[a + 1], xy[b], xy[b + 1], xy[c], xy[c + 1]]);
    }
    return out;
  }
  // A cell is all that lies closer to its point than to any neighbour: a large square with one cut per neighbour.
  const m = cell * 3;
  const near = neighbours(xy.length / 2, tri);
  near.forEach((list, i) => {
    const [x, y] = [xy[2 * i], xy[2 * i + 1]];
    let poly = [x - m, y - m, x + m, y - m, x + m, y + m, x - m, y + m];
    for (const j of list) {
      const [dx, dy] = [xy[2 * j] - x, xy[2 * j + 1] - y];
      poly = cut(poly, dx, dy, dx * (x + dx / 2) + dy * (y + dy / 2));
      if (poly.length < 6) return;
    }
    out.push(poly);
  });
  return out;
}

/** A height from 0 to 1 for a place on the frame, the same for every shape with a corner there. */
function heightAt(x: number, y: number, seed: number): number {
  let h = (Math.imul(Math.round(x * 8), 374761393) ^ Math.imul(Math.round(y * 8), 668265263) ^ Math.imul(seed, 1274126177)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1103515245) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** How much light a facet takes, against one that lies flat: about -0.7 to 0.3. Its corners stand at their own heights. */
function lightOn(xy: ReadonlyArray<number>, cell: number, seed: number, angle: number): number {
  let nx = 0;
  let ny = 0;
  let nz = 0;
  for (let i = 0; i < xy.length; i += 2) {
    const j = (i + 2) % xy.length;
    const z = heightAt(xy[i], xy[i + 1], seed) * cell * 0.8;
    const zj = heightAt(xy[j], xy[j + 1], seed) * cell * 0.8;
    nx += (xy[i + 1] - xy[j + 1]) * (z + zj);
    ny += (z - zj) * (xy[i] + xy[j]);
    nz += (xy[i] - xy[j]) * (xy[i + 1] + xy[j + 1]);
  }
  const long = Math.hypot(nx, ny, nz) || 1;
  // The far side of the plane is the same facet.
  const up = nz < 0 ? -1 : 1;
  const a = (angle / 180) * Math.PI;
  return ((nx * up) / long) * Math.cos(a) * 0.7071 + ((ny * up) / long) * Math.sin(a) * 0.7071 + ((nz * up) / long) * 0.7071 - 0.7071;
}

/** The whole drawing. The same options, size and picture always give the same one. */
export function drawPolygons(options: PolygonOptions, width: number, height: number, picture: Picture | null = null): Art {
  let cell = usableCell(options, width, height);
  let polygons = mesh(options, width, height, cell, picture);
  while (!polygons) {
    cell = Math.ceil(cell * 1.15);
    polygons = mesh(options, width, height, cell, picture);
  }
  const cover = picture ? coverOf(picture.pixels, width, height) : null;
  const stray = createRandom(options.seed + 7919);
  const stops = options.colors.map(labOf);
  const base = labOf(options.base);
  const a = (options.angle / 180) * Math.PI;
  const [ux, uy] = [Math.cos(a), Math.sin(a)];
  const run = Math.abs(ux) * width + Math.abs(uy) * height;
  const [cx, cy] = [(options.cx / 100) * width, (options.cy / 100) * height];
  const reach = Math.hypot(Math.max(cx, width - cx), Math.max(cy, height - cy));

  const shapes: Shape[] = [];
  for (const whole of polygons) {
    const xy = toFrame(whole, width, height);
    // Called for every shape, cut away or not, so a small change of size does not reshuffle all the colours.
    const drift = stray() - 0.5;
    if (xy.length < 6 || areaOf(xy) < 0.02) continue;
    let lab: Lab | null = base;
    if (options.source === 'picture' && picture && cover) {
      const mean = meanUnder(picture.pixels, cover, xy);
      lab = mean && labOfLinear(mean[0], mean[1], mean[2]);
    } else if (options.source !== 'single') {
      let x = 0;
      let y = 0;
      for (let i = 0; i < xy.length; i += 2) {
        x += (2 * xy[i]) / xy.length;
        y += (2 * xy[i + 1]) / xy.length;
      }
      const t = options.ramp === 'radial' ? Math.hypot(x - cx, y - cy) / reach : ((x - width / 2) * ux + (y - height / 2) * uy) / run + 0.5;
      lab = rampAt(stops, t + (drift * options.scatter) / 100);
    }
    // Clear parts of a picture stay clear.
    if (!lab) continue;
    const by = options.relief > 0 ? lightOn(whole, cell, options.seed, options.light) * (options.relief / 100) * 0.62 : 0;
    // A flat facet takes no light away, and tilted ones lose more than they gain. The lift keeps the mean near the colour.
    shapes.push({ xy, fill: hexOf(by === 0 && options.relief === 0 ? lab : shaded(lab, by + options.relief * 0.0009)) });
  }
  return { width, height, shapes, lines: options.lines ? sidesOf(shapes, width, height) : [], cell };
}

/** Every side between shapes once. Sides along the frame's edge are left out. */
function sidesOf(shapes: ReadonlyArray<Shape>, width: number, height: number): number[] {
  const seen = new Set<string>();
  const out: number[] = [];
  const on = (v: number, edge: number): boolean => Math.abs(v - edge) < 0.01;
  for (const { xy } of shapes)
    for (let i = 0; i < xy.length; i += 2) {
      const j = (i + 2) % xy.length;
      const [x1, y1, x2, y2] = [xy[i], xy[i + 1], xy[j], xy[j + 1]];
      if ((on(x1, 0) && on(x2, 0)) || (on(x1, width) && on(x2, width)) || (on(y1, 0) && on(y2, 0)) || (on(y1, height) && on(y2, height))) continue;
      const [p, q] = [`${f(x1)},${f(y1)}`, `${f(x2)},${f(y2)}`];
      const key = p < q ? `${p} ${q}` : `${q} ${p}`;
      if (p === q || seen.has(key)) continue;
      seen.add(key);
      out.push(x1, y1, x2, y2);
    }
  return out;
}

/**
 * Grow a convex polygon by `by` on every side. Two shapes that only touch let a hair of the background through where
 * their edges are smoothed, so each one reaches a little way under or over its neighbours. Sharp corners grow by three
 * times that at most.
 */
export function grown(xy: ReadonlyArray<number>, by: number): number[] {
  const n = xy.length;
  let sum = 0;
  for (let i = 0; i < n; i += 2) sum += xy[i] * xy[(i + 3) % n] - xy[i + 1] * xy[(i + 2) % n];
  const side = sum > 0 ? 1 : -1;
  const out: number[] = [];
  for (let i = 0; i < n; i += 2) {
    const [x, y] = [xy[i], xy[i + 1]];
    const [ax, ay] = [x - xy[(i + n - 2) % n], y - xy[(i + n - 1) % n]];
    const [bx, by2] = [xy[(i + 2) % n] - x, xy[(i + 3) % n] - y];
    const [la, lb] = [Math.hypot(ax, ay) || 1, Math.hypot(bx, by2) || 1];
    const nx = (ay / la + by2 / lb) * side;
    const ny = (-ax / la - bx / lb) * side;
    const long = Math.hypot(nx, ny) || 1;
    // The middle of the two normals is short at a sharp corner, which is where the corner has to move furthest.
    const far = by * Math.min(3, 2 / long);
    out.push(x + (nx / long) * far, y + (ny / long) * far);
  }
  return out;
}

/** How far shapes reach over each other, in px. */
export const OVERLAP = 0.4;

const pathOf = (xy: ReadonlyArray<number>): string => {
  let d = '';
  for (let i = 0; i < xy.length; i += 2) d += `${i === 0 ? 'M' : 'L'}${f(xy[i])} ${f(xy[i + 1])}`;
  return `${d}Z`;
};

export function linesPath(lines: ReadonlyArray<number>): string {
  let d = '';
  for (let i = 0; i < lines.length; i += 4) d += `M${f(lines[i])} ${f(lines[i + 1])}L${f(lines[i + 2])} ${f(lines[i + 3])}`;
  return d;
}

/** The drawing as SVG: one path per shape, and one for all the lines. */
export function polygonSvg(art: Art, options: PolygonOptions, overlap = OVERLAP): string {
  const body = art.shapes.map((s) => `<path d="${pathOf(grown(s.xy, overlap))}" fill="${s.fill}"/>`).join('');
  const lines = art.lines.length > 0 ? `<path d="${linesPath(art.lines)}" fill="none" stroke="${options.lineColor}" stroke-width="${f(options.lineWidth)}" stroke-linecap="round"/>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${f(art.width)}" height="${f(art.height)}" viewBox="0 0 ${f(art.width)} ${f(art.height)}">${body}${lines}</svg>`;
}

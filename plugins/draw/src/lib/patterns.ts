// Tileable patterns as plain marks: circles, filled polygons and stroked lines.
// One tile repeats seamlessly because every mark that crosses an edge is copied to the opposite edge.
import { f, polylinePath } from './geometry';

export type PatternKind = 'dots' | 'grid' | 'lines' | 'diagonal' | 'crosses' | 'zigzag' | 'checker' | 'triangles' | 'hexagons' | 'plus';

export interface PatternOptions {
  kind: PatternKind;
  /** Distance between repeats, in px. */
  tile: number;
  /** Size of each mark, in px: dot diameter, cross and plus span, triangle side, zigzag height. */
  mark: number;
  /** Line thickness, in px. */
  stroke: number;
  /** Degrees, clockwise. */
  rotation: number;
  fg: string;
  /** null leaves the background clear. */
  bg: string | null;
}

export interface PatternInfo {
  kind: PatternKind;
  label: string;
  /** Which of the two size controls this pattern listens to. */
  usesMark: boolean;
  usesStroke: boolean;
}

export const PATTERNS: PatternInfo[] = [
  { kind: 'dots', label: 'Dots', usesMark: true, usesStroke: false },
  { kind: 'grid', label: 'Grid', usesMark: false, usesStroke: true },
  { kind: 'lines', label: 'Horizontal lines', usesMark: false, usesStroke: true },
  { kind: 'diagonal', label: 'Diagonal lines', usesMark: false, usesStroke: true },
  { kind: 'crosses', label: 'Crosses', usesMark: true, usesStroke: true },
  { kind: 'zigzag', label: 'Zigzag', usesMark: true, usesStroke: true },
  { kind: 'checker', label: 'Checker', usesMark: false, usesStroke: false },
  { kind: 'triangles', label: 'Triangles', usesMark: true, usesStroke: false },
  { kind: 'hexagons', label: 'Hexagons', usesMark: false, usesStroke: true },
  { kind: 'plus', label: 'Plus signs', usesMark: true, usesStroke: true },
];

export const DEFAULT_PATTERN: PatternOptions = { kind: 'dots', tile: 24, mark: 6, stroke: 2, rotation: 0, fg: '#12181F', bg: '#FFFFFF' };

/** The most vectors one insert will make. Past this, a canvas gets slow to work with. */
export const MAX_MARKS = 2000;

export type Mark =
  | { t: 'circle'; cx: number; cy: number; r: number }
  /** A filled polygon: flat [x, y, ...] corners. */
  | { t: 'poly'; pts: number[] }
  /** A stroked polyline of thickness sw. */
  | { t: 'line'; pts: number[]; sw: number; closed: boolean };

export interface Bounds {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface Tile {
  w: number;
  h: number;
  marks: Mark[];
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const SQRT3 = Math.sqrt(3);
const EPS = 1e-6;

/** Keep sizes inside what one tile can hold, so a mark never needs to wrap more than once. */
export function tidyPattern(o: PatternOptions): PatternOptions {
  const tile = clamp(isFinite(o.tile) ? o.tile : DEFAULT_PATTERN.tile, 2, 512);
  return {
    ...o,
    tile,
    mark: clamp(isFinite(o.mark) ? o.mark : DEFAULT_PATTERN.mark, 0.5, tile),
    stroke: clamp(isFinite(o.stroke) ? o.stroke : DEFAULT_PATTERN.stroke, 0.25, tile / 2),
    rotation: isFinite(o.rotation) ? o.rotation : 0,
  };
}

/** Hexagons repeat on a taller tile; everything else on a square. */
export function tileSize(o: PatternOptions): { w: number; h: number } {
  return o.kind === 'hexagons' ? { w: o.tile, h: o.tile * SQRT3 } : { w: o.tile, h: o.tile };
}

/** A plus sign as one 12-corner polygon. Turn it 45 degrees for a cross. */
function plusPolygon(cx: number, cy: number, span: number, thickness: number, turned: boolean): number[] {
  const a = span / 2;
  const t = Math.min(thickness, span) / 2;
  const corners = [-t, -a, t, -a, t, -t, a, -t, a, t, t, t, t, a, -t, a, -t, t, -a, t, -a, -t, -t, -t];
  const s = turned ? Math.SQRT1_2 : 0;
  const c = turned ? Math.SQRT1_2 : 1;
  const out: number[] = [];
  for (let i = 0; i < corners.length; i += 2) out.push(cx + corners[i] * c - corners[i + 1] * s, cy + corners[i] * s + corners[i + 1] * c);
  return out;
}

function hexagon(cx: number, cy: number, radius: number): number[] {
  const out: number[] = [];
  for (let k = 0; k < 6; k++) {
    const angle = -Math.PI / 2 + (k * Math.PI) / 3;
    out.push(cx + radius * Math.cos(angle), cy + radius * Math.sin(angle));
  }
  return out;
}

/** The marks of one lattice cell, placed on the tile. Some reach past its edges; wrapMarks deals with that. */
export function baseMarks(options: PatternOptions): Mark[] {
  const o = tidyPattern(options);
  const s = o.tile;
  const mid = s / 2;
  switch (o.kind) {
    case 'dots':
      return [{ t: 'circle', cx: mid, cy: mid, r: o.mark / 2 }];
    case 'grid':
      return [
        { t: 'line', pts: [0, 0, s, 0], sw: o.stroke, closed: false },
        { t: 'line', pts: [0, 0, 0, s], sw: o.stroke, closed: false },
      ];
    case 'lines':
      return [{ t: 'line', pts: [0, mid, s, mid], sw: o.stroke, closed: false }];
    case 'diagonal':
      // Runs past both corners so the stroke ends never show inside the tile.
      return [{ t: 'line', pts: [-o.stroke, s + o.stroke, s + o.stroke, -o.stroke], sw: o.stroke, closed: false }];
    case 'crosses':
      return [{ t: 'poly', pts: plusPolygon(mid, mid, o.mark, o.stroke, true) }];
    case 'zigzag': {
      const a = Math.min(o.mark, s - o.stroke) / 2;
      // One period, plus half a period on each side so the joins at the tile edges are real corners.
      return [{ t: 'line', pts: [-mid, mid - a, 0, mid + a, mid, mid - a, s, mid + a, s + mid, mid - a], sw: o.stroke, closed: false }];
    }
    case 'checker':
      return [
        { t: 'poly', pts: [0, 0, mid, 0, mid, mid, 0, mid] },
        { t: 'poly', pts: [mid, mid, s, mid, s, s, mid, s] },
      ];
    case 'triangles': {
      const height = (o.mark * SQRT3) / 2;
      return [{ t: 'poly', pts: [mid, mid - (height * 2) / 3, mid + o.mark / 2, mid + height / 3, mid - o.mark / 2, mid + height / 3] }];
    }
    case 'hexagons': {
      const radius = s / SQRT3;
      return [
        { t: 'line', pts: hexagon(mid, radius, radius), sw: o.stroke, closed: true },
        { t: 'line', pts: hexagon(0, radius * 2.5, radius), sw: o.stroke, closed: true },
      ];
    }
    case 'plus':
      return [{ t: 'poly', pts: plusPolygon(mid, mid, o.mark, o.stroke, false) }];
  }
}

/** The box a mark paints inside, stroke included. */
export function markBounds(m: Mark): Bounds {
  if (m.t === 'circle') return { x0: m.cx - m.r, y0: m.cy - m.r, x1: m.cx + m.r, y1: m.cy + m.r };
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (let i = 0; i < m.pts.length; i += 2) {
    x0 = Math.min(x0, m.pts[i]);
    x1 = Math.max(x1, m.pts[i]);
    y0 = Math.min(y0, m.pts[i + 1]);
    y1 = Math.max(y1, m.pts[i + 1]);
  }
  if (m.t !== 'line') return { x0, y0, x1, y1 };
  if (m.pts.length === 4 && !m.closed) {
    // A single butt-capped segment only spreads sideways, by half its thickness along its normal.
    const dx = m.pts[2] - m.pts[0];
    const dy = m.pts[3] - m.pts[1];
    const length = Math.sqrt(dx * dx + dy * dy) || 1;
    const px = (Math.abs(dy) / length) * (m.sw / 2);
    const py = (Math.abs(dx) / length) * (m.sw / 2);
    return { x0: x0 - px, y0: y0 - py, x1: x1 + px, y1: y1 + py };
  }
  // A mitred corner can reach a full stroke width past its vertex.
  return { x0: x0 - m.sw, y0: y0 - m.sw, x1: x1 + m.sw, y1: y1 + m.sw };
}

function mapMark(m: Mark, fn: (x: number, y: number) => [number, number]): Mark {
  if (m.t === 'circle') {
    const [cx, cy] = fn(m.cx, m.cy);
    return { t: 'circle', cx, cy, r: m.r };
  }
  const pts: number[] = [];
  for (let i = 0; i < m.pts.length; i += 2) {
    const [x, y] = fn(m.pts[i], m.pts[i + 1]);
    pts.push(x, y);
  }
  return m.t === 'poly' ? { t: 'poly', pts } : { t: 'line', pts, sw: m.sw, closed: m.closed };
}

export function translateMark(m: Mark, dx: number, dy: number): Mark {
  return mapMark(m, (x, y) => [x + dx, y + dy]);
}

/** Rotate a mark clockwise (y points down) around a point. */
export function rotateMark(m: Mark, degrees: number, cx: number, cy: number): Mark {
  const a = (degrees * Math.PI) / 180;
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  return mapMark(m, (x, y) => [cx + (x - cx) * cos - (y - cy) * sin, cy + (x - cx) * sin + (y - cy) * cos]);
}

function overlaps(b: Bounds, w: number, h: number): boolean {
  return b.x1 > EPS && b.x0 < w - EPS && b.y1 > EPS && b.y0 < h - EPS;
}

/**
 * Make a set of marks tile seamlessly on a w by h tile: every mark that crosses an edge gets a copy shifted to the
 * opposite edge, and a mark on a corner gets copies on all four. Clip the result to the tile and it repeats cleanly.
 */
export function wrapMarks(marks: ReadonlyArray<Mark>, w: number, h: number): Mark[] {
  const out: Mark[] = [];
  for (const m of marks) {
    const b = markBounds(m);
    const dxs = [0];
    const dys = [0];
    if (b.x0 < -EPS) dxs.push(w);
    if (b.x1 > w + EPS) dxs.push(-w);
    if (b.y0 < -EPS) dys.push(h);
    if (b.y1 > h + EPS) dys.push(-h);
    for (const dy of dys) {
      for (const dx of dxs) {
        if (dx === 0 && dy === 0) {
          out.push(m);
          continue;
        }
        const copy = translateMark(m, dx, dy);
        if (overlaps(markBounds(copy), w, h)) out.push(copy);
      }
    }
  }
  return out;
}

/** Rotation rounded to whole quarter turns, 0 to 3. An image tile can only turn this way and still repeat. */
export function snapQuarter(rotation: number): number {
  return ((Math.round(rotation / 90) % 4) + 4) % 4;
}

/** One seamless tile, optionally turned by quarter turns. Clip the marks to w by h when drawing. */
export function buildTile(options: PatternOptions, quarterTurns = 0): Tile {
  const o = tidyPattern(options);
  let { w, h } = tileSize(o);
  let marks = wrapMarks(baseMarks(o), w, h);
  for (let k = 0; k < (((quarterTurns % 4) + 4) % 4); k++) {
    const height = h;
    marks = marks.map((m) => mapMark(m, (x, y) => [height - y, x]));
    [w, h] = [h, w];
  }
  return { w, h, marks };
}

export function markSvg(m: Mark, color: string): string {
  if (m.t === 'circle') return `<circle cx="${f(m.cx)}" cy="${f(m.cy)}" r="${f(m.r)}" fill="${color}"/>`;
  if (m.t === 'poly') return `<path d="${polylinePath(m.pts, true)}" fill="${color}"/>`;
  return `<path d="${polylinePath(m.pts, m.closed)}" fill="none" stroke="${color}" stroke-width="${f(m.sw)}" stroke-linejoin="miter" stroke-miterlimit="10"/>`;
}

/** One tile as an SVG document, ready to rasterise into an image fill. The svg element clips the marks to the tile. */
export function tileSvg(options: PatternOptions): string {
  const o = tidyPattern(options);
  const tile = buildTile(o, snapQuarter(o.rotation));
  const size = `width="${f(tile.w)}" height="${f(tile.h)}"`;
  const bg = o.bg ? `<rect ${size} fill="${o.bg}"/>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" ${size} viewBox="0 0 ${f(tile.w)} ${f(tile.h)}">${bg}${tile.marks.map((m) => markSvg(m, o.fg)).join('')}</svg>`;
}

/** A width by height swatch of the pattern for the panel, tiled with an SVG pattern and turned about its middle. */
export function previewSvg(options: PatternOptions, width: number, height: number, rotation = options.rotation): string {
  const o = tidyPattern(options);
  const tile = buildTile(o);
  const turn = rotation ? ` patternTransform="rotate(${f(rotation)} ${f(width / 2)} ${f(height / 2)})"` : '';
  const bg = o.bg ? `<rect width="${width}" height="${height}" fill="${o.bg}"/>` : '';
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
    `<defs><pattern id="draw-pattern" width="${f(tile.w)}" height="${f(tile.h)}" patternUnits="userSpaceOnUse"${turn}>${tile.marks.map((m) => markSvg(m, o.fg)).join('')}</pattern></defs>` +
    `${bg}<rect width="${width}" height="${height}" fill="url(#draw-pattern)"/></svg>`
  );
}

/** Trim a two-point line to a box. Returns null when the line misses it. */
export function clipLine(pts: ReadonlyArray<number>, b: Bounds): number[] | null {
  const dx = pts[2] - pts[0];
  const dy = pts[3] - pts[1];
  let t0 = 0;
  let t1 = 1;
  const edges: Array<[number, number]> = [
    [-dx, pts[0] - b.x0],
    [dx, b.x1 - pts[0]],
    [-dy, pts[1] - b.y0],
    [dy, b.y1 - pts[1]],
  ];
  for (const [p, q] of edges) {
    if (p === 0) {
      if (q < 0) return null;
      continue;
    }
    const t = q / p;
    if (p < 0) t0 = Math.max(t0, t);
    else t1 = Math.min(t1, t);
    if (t0 > t1) return null;
  }
  return [pts[0] + t0 * dx, pts[1] + t0 * dy, pts[0] + t1 * dx, pts[1] + t1 * dy];
}

/** Line patterns are drawn as long lines across the whole area, one per row, instead of one short piece per tile. */
function spanLines(o: PatternOptions, b: Bounds): Mark[] {
  const s = o.tile;
  const out: Mark[] = [];
  const line = (pts: number[]): Mark => ({ t: 'line', pts, sw: o.stroke, closed: false });
  if (o.kind === 'lines' || o.kind === 'grid') {
    const offset = o.kind === 'lines' ? s / 2 : 0;
    for (let j = Math.floor(b.y0 / s) - 1; j <= Math.ceil(b.y1 / s); j++) out.push(line([b.x0, j * s + offset, b.x1, j * s + offset]));
    if (o.kind === 'grid') for (let i = Math.floor(b.x0 / s) - 1; i <= Math.ceil(b.x1 / s); i++) out.push(line([i * s, b.y0, i * s, b.y1]));
  } else if (o.kind === 'diagonal') {
    // Every line satisfies x + y = k * tile.
    for (let k = Math.floor((b.x0 + b.y0) / s); k <= Math.ceil((b.x1 + b.y1) / s); k++) out.push(line([b.x0, k * s - b.x0, b.x1, k * s - b.x1]));
  } else if (o.kind === 'zigzag') {
    const a = Math.min(o.mark, s - o.stroke) / 2;
    const half = s / 2;
    for (let j = Math.floor(b.y0 / s) - 1; j <= Math.ceil(b.y1 / s); j++) {
      const pts: number[] = [];
      for (let i = Math.floor(b.x0 / half) - 1; i <= Math.ceil(b.x1 / half) + 1; i++) pts.push(i * half, j * s + half + (i % 2 === 0 ? a : -a));
      out.push(line(pts));
    }
  }
  return out;
}

const SPANNING: Record<PatternKind, boolean> = { dots: false, grid: true, lines: true, diagonal: true, crosses: false, zigzag: true, checker: false, triangles: false, hexagons: false, plus: false };

export interface Fill {
  marks: Mark[];
  /** How many marks the whole area needs. An estimate when the cap was hit. */
  total: number;
  capped: boolean;
}

/**
 * The marks that cover a width by height frame, with the pattern turned about the middle of the frame.
 * Stops at `cap` marks and says so, rather than flooding the canvas.
 */
export function fillMarks(options: PatternOptions, width: number, height: number, cap = MAX_MARKS): Fill {
  const o = tidyPattern(options);
  const { w, h } = tileSize(o);
  const cx = width / 2;
  const cy = height / 2;
  const turned = o.rotation % 360 !== 0;

  // The frame as seen from the unrotated pattern: turn its corners back and box them.
  const area: Bounds = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  const back = (-o.rotation * Math.PI) / 180;
  for (const [x, y] of [[0, 0], [width, 0], [width, height], [0, height]]) {
    const px = cx + (x - cx) * Math.cos(back) - (y - cy) * Math.sin(back);
    const py = cy + (x - cx) * Math.sin(back) + (y - cy) * Math.cos(back);
    area.x0 = Math.min(area.x0, px);
    area.x1 = Math.max(area.x1, px);
    area.y0 = Math.min(area.y0, py);
    area.y1 = Math.max(area.y1, py);
  }

  const marks: Mark[] = [];
  let total = 0;
  const place = (m: Mark): void => {
    let placed = turned ? rotateMark(m, o.rotation, cx, cy) : m;
    if (placed.t === 'line' && placed.pts.length === 4) {
      const pad = placed.sw;
      const cut = clipLine(placed.pts, { x0: -pad, y0: -pad, x1: width + pad, y1: height + pad });
      if (!cut) return;
      placed = { t: 'line', pts: cut, sw: placed.sw, closed: false };
    }
    const b = markBounds(placed);
    if (!(b.x1 > 0 && b.x0 < width && b.y1 > 0 && b.y0 < height)) return;
    total++;
    if (marks.length < cap) marks.push(placed);
  };

  if (SPANNING[o.kind]) {
    for (const m of spanLines(o, area)) place(m);
    return { marks, total, capped: total > cap };
  }

  const base = baseMarks(o);
  const row0 = Math.floor(area.y0 / h) - 1;
  const row1 = Math.ceil(area.y1 / h);
  const col0 = Math.floor(area.x0 / w) - 1;
  const col1 = Math.ceil(area.x1 / w);
  // Counting every mark of a huge fill would take seconds, so past this size the total is worked out from the area.
  const exact = (row1 - row0 + 1) * (col1 - col0 + 1) * base.length <= 200000;
  rows: for (let row = row0; row <= row1; row++) {
    for (let col = col0; col <= col1; col++) {
      for (const m of base) place(translateMark(m, col * w, row * h));
      if (!exact && total > cap) break rows;
    }
  }
  if (!exact && total > cap) total = Math.max(total, Math.round(((width * height) / (w * h)) * base.length));
  return { marks, total, capped: total > cap };
}

export interface FillSvg {
  svg: string;
  count: number;
  total: number;
  capped: boolean;
}

/** The fill as an SVG document with one element per mark and no background: the frame's own fill carries that. */
export function fillSvg(options: PatternOptions, width: number, height: number, cap = MAX_MARKS): FillSvg {
  const o = tidyPattern(options);
  const fill = fillMarks(o, width, height, cap);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${fill.marks.map((m) => markSvg(m, o.fg)).join('')}</svg>`;
  return { svg, count: fill.marks.length, total: fill.total, capped: fill.capped };
}

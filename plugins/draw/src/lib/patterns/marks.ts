// What a pattern is drawn with: circles and paths of straight and curved pieces, each painted in one of four colour roles.
// A cell holds the marks of one repeat. They may reach past its edges: cover.ts puts the neighbours in.
import { f } from '../geometry';

/** Colour roles: 0 is the background, 1 to 3 are the inks. */
export type Role = 0 | 1 | 2 | 3;

interface Look {
  fill: Role | null;
  stroke: Role | null;
  /** Line thickness in px. 0 when there is no stroke. */
  sw: number;
  cap: 'butt' | 'round';
  join: 'miter' | 'round';
  alpha: number;
  /**
   * The path ends where its own copy starts, this many cells to the right and down. Such pieces are joined into one
   * long line, so a stroke has no ends inside the pattern. Either [1, any] or [0, 1].
   */
  chain: readonly [number, number] | null;
  /** Painting order for cells that stack by height: the lower on the page, the later. */
  z: number;
}

export type Mark = Look & ({ t: 'circle'; cx: number; cy: number; r: number } | { t: 'path'; ops: string; xy: number[] });

export interface Cell {
  w: number;
  h: number;
  marks: Mark[];
  /** Paint by height instead of by the order of the list, for shapes that overlap the row above them. */
  stacked?: boolean;
  /** No shape covers another, so shapes of one colour can be gathered into one layer. */
  loose?: boolean;
}

export interface Bounds {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export const TAU = Math.PI * 2;
export const SQRT3 = Math.sqrt(3);
const rad = (degrees: number) => (degrees * Math.PI) / 180;

const PLAIN: Look = { fill: null, stroke: null, sw: 0, cap: 'butt', join: 'miter', alpha: 1, chain: null, z: 0 };

/** Collects path pieces. Each method returns the pen, so short shapes read as one line. */
export class Pen {
  ops = '';
  xy: number[] = [];

  m(x: number, y: number): this {
    this.ops += 'M';
    this.xy.push(x, y);
    return this;
  }
  l(x: number, y: number): this {
    this.ops += 'L';
    this.xy.push(x, y);
    return this;
  }
  c(x1: number, y1: number, x2: number, y2: number, x: number, y: number): this {
    this.ops += 'C';
    this.xy.push(x1, y1, x2, y2, x, y);
    return this;
  }
  /** A quadratic curve, written as the cubic it equals. */
  q(x1: number, y1: number, x: number, y: number): this {
    const x0 = this.xy[this.xy.length - 2];
    const y0 = this.xy[this.xy.length - 1];
    return this.c(x0 + ((x1 - x0) * 2) / 3, y0 + ((y1 - y0) * 2) / 3, x + ((x1 - x) * 2) / 3, y + ((y1 - y) * 2) / 3, x, y);
  }
  z(): this {
    this.ops += 'Z';
    return this;
  }
  /** Straight pieces through flat [x, y, ...] points, starting with a move. */
  poly(pts: ReadonlyArray<number>): this {
    for (let i = 0; i < pts.length; i += 2) {
      if (i === 0) this.m(pts[0], pts[1]);
      else this.l(pts[i], pts[i + 1]);
    }
    return this;
  }
  /**
   * Part of a circle. Angles are degrees, clockwise from 3 o'clock, and may run backwards.
   * `join` continues the current path with a line to the start of the arc; otherwise the arc starts a new piece.
   */
  arc(cx: number, cy: number, r: number, from: number, to: number, join = false): this {
    const a0 = rad(from);
    const sweep = rad(to - from);
    const pieces = Math.max(1, Math.ceil(Math.abs(sweep) / (Math.PI / 2) - 1e-9));
    const step = sweep / pieces;
    const k = (4 / 3) * Math.tan(step / 4) * r;
    const start: [number, number] = [cx + r * Math.cos(a0), cy + r * Math.sin(a0)];
    if (!join) this.m(start[0], start[1]);
    else if (Math.abs(this.xy[this.xy.length - 2] - start[0]) + Math.abs(this.xy[this.xy.length - 1] - start[1]) > 1e-6) this.l(start[0], start[1]);
    for (let i = 0; i < pieces; i++) {
      const p = a0 + i * step;
      const q = p + step;
      this.c(cx + r * Math.cos(p) - k * Math.sin(p), cy + r * Math.sin(p) + k * Math.cos(p), cx + r * Math.cos(q) + k * Math.sin(q), cy + r * Math.sin(q) - k * Math.cos(q), cx + r * Math.cos(q), cy + r * Math.sin(q));
    }
    return this;
  }
}

export const pen = (): Pen => new Pen();

type Extra = Partial<Look>;

/** A filled path. */
export function shape(p: Pen, fill: Role, extra: Extra = {}): Mark {
  return { ...PLAIN, t: 'path', ops: p.ops, xy: p.xy, fill, ...extra };
}

/** A stroked path. */
export function trace(p: Pen, sw: number, stroke: Role, extra: Extra = {}): Mark {
  return { ...PLAIN, t: 'path', ops: p.ops, xy: p.xy, stroke, sw, ...extra };
}

/** A filled polygon from flat corners. */
export const poly = (pts: ReadonlyArray<number>, fill: Role, extra: Extra = {}): Mark => shape(pen().poly(pts).z(), fill, extra);
/** A stroked polyline from flat points. */
export const line = (pts: ReadonlyArray<number>, sw: number, stroke: Role, extra: Extra = {}): Mark => trace(pen().poly(pts), sw, stroke, extra);
/** The outline of a polygon. */
export const outline = (pts: ReadonlyArray<number>, sw: number, stroke: Role, extra: Extra = {}): Mark => trace(pen().poly(pts).z(), sw, stroke, extra);
export const rect = (x: number, y: number, w: number, h: number, fill: Role, extra: Extra = {}): Mark => poly([x, y, x + w, y, x + w, y + h, x, y + h], fill, extra);
export const disc = (cx: number, cy: number, r: number, fill: Role, extra: Extra = {}): Mark => ({ ...PLAIN, t: 'circle', cx, cy, r, fill, ...extra });
export const ring = (cx: number, cy: number, r: number, sw: number, stroke: Role, extra: Extra = {}): Mark => ({ ...PLAIN, t: 'circle', cx, cy, r, stroke, sw, ...extra });

/** A rectangle with round corners. */
export function pill(x: number, y: number, w: number, h: number, r: number, fill: Role, extra: Extra = {}): Mark {
  const c = Math.min(r, w / 2, h / 2);
  const p = pen()
    .arc(x + c, y + c, c, 180, 270)
    .arc(x + w - c, y + c, c, 270, 360, true)
    .arc(x + w - c, y + h - c, c, 0, 90, true)
    .arc(x + c, y + h - c, c, 90, 180, true)
    .z();
  return shape(p, fill, extra);
}

/** The corners of a regular polygon. `turn` is the angle of the first corner in degrees; -90 points up. */
export function ngon(n: number, cx: number, cy: number, r: number, turn = -90): number[] {
  const out: number[] = [];
  for (let i = 0; i < n; i++) out.push(cx + r * Math.cos(rad(turn) + (i * TAU) / n), cy + r * Math.sin(rad(turn) + (i * TAU) / n));
  return out;
}

/** The corners of a star with n points. */
export function starPoints(n: number, cx: number, cy: number, outer: number, inner: number, turn = -90): number[] {
  const out: number[] = [];
  for (let i = 0; i < n * 2; i++) {
    const r = i % 2 === 0 ? outer : inner;
    out.push(cx + r * Math.cos(rad(turn) + (i * Math.PI) / n), cy + r * Math.sin(rad(turn) + (i * Math.PI) / n));
  }
  return out;
}

/** A plus sign as one twelve-corner polygon. */
export function plusPoints(cx: number, cy: number, span: number, thickness: number): number[] {
  const a = span / 2;
  const t = Math.min(thickness, span) / 2;
  return [-t, -a, t, -a, t, -t, a, -t, a, t, t, t, t, a, -t, a, -t, t, -a, t, -a, -t, -t, -t].map((v, i) => v + (i % 2 === 0 ? cx : cy));
}

/**
 * A polygon with every side moved in by d. Corners are where the moved sides meet, so shapes keep an even gap.
 * Returns the middle of the shape, as a point, when nothing is left of it.
 */
export function inset(pts: ReadonlyArray<number>, d: number): number[] {
  if (d === 0) return pts.slice();
  const n = pts.length / 2;
  let area = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    area += pts[i * 2] * pts[j * 2 + 1] - pts[j * 2] * pts[i * 2 + 1];
  }
  const side = area > 0 ? 1 : -1;
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const p = (i + n - 1) % n;
    const q = (i + 1) % n;
    const ax = pts[i * 2] - pts[p * 2];
    const ay = pts[i * 2 + 1] - pts[p * 2 + 1];
    const bx = pts[q * 2] - pts[i * 2];
    const by = pts[q * 2 + 1] - pts[i * 2 + 1];
    const al = Math.sqrt(ax * ax + ay * ay) || 1;
    const bl = Math.sqrt(bx * bx + by * by) || 1;
    const nx = (-ay / al) * side;
    const ny = (ax / al) * side;
    const mx = (-by / bl) * side;
    const my = (bx / bl) * side;
    const k = d / Math.max(0.05, 1 + nx * mx + ny * my);
    out.push(pts[i * 2] + (nx + mx) * k, pts[i * 2 + 1] + (ny + my) * k);
  }
  // Moved in too far, a side runs backwards and the shape turns inside out.
  let whole = true;
  for (let i = 0; i < n && d > 0; i++) {
    const q = (i + 1) % n;
    const along = (out[q * 2] - out[i * 2]) * (pts[q * 2] - pts[i * 2]) + (out[q * 2 + 1] - out[i * 2 + 1]) * (pts[q * 2 + 1] - pts[i * 2 + 1]);
    if (along < -1e-9) whole = false;
  }
  if (whole) return out;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < n; i++) {
    cx += pts[i * 2] / n;
    cy += pts[i * 2 + 1] / n;
  }
  return [cx, cy, cx, cy, cx, cy];
}

/** The same mark with every point moved by fn. Radii are kept, so fn must not stretch. */
export function mapMark(m: Mark, fn: (x: number, y: number) => [number, number]): Mark {
  if (m.t === 'circle') {
    const [cx, cy] = fn(m.cx, m.cy);
    return { ...m, cx, cy };
  }
  const xy = new Array<number>(m.xy.length);
  for (let i = 0; i < m.xy.length; i += 2) {
    const [x, y] = fn(m.xy[i], m.xy[i + 1]);
    xy[i] = x;
    xy[i + 1] = y;
  }
  return { ...m, xy };
}

export const moved = (m: Mark, dx: number, dy: number): Mark => mapMark(m, (x, y) => [x + dx, y + dy]);

/** Turned clockwise (y points down) about a point. */
export function turned(m: Mark, degrees: number, cx: number, cy: number): Mark {
  const cos = Math.cos(rad(degrees));
  const sin = Math.sin(rad(degrees));
  return mapMark(m, (x, y) => [cx + (x - cx) * cos - (y - cy) * sin, cy + (x - cx) * sin + (y - cy) * cos]);
}

export function scaled(m: Mark, by: number): Mark {
  const out = mapMark(m, (x, y) => [x * by, y * by]);
  if (out.t === 'circle') out.r *= by;
  out.sw *= by;
  out.z *= by;
  return out;
}

/** The box a mark paints inside, stroke included. Curves are boxed by their control points, so it can be a little large. */
export function markBounds(m: Mark): Bounds {
  if (m.t === 'circle') {
    const r = m.r + m.sw / 2;
    return { x0: m.cx - r, y0: m.cy - r, x1: m.cx + r, y1: m.cy + r };
  }
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (let i = 0; i < m.xy.length; i += 2) {
    x0 = Math.min(x0, m.xy[i]);
    x1 = Math.max(x1, m.xy[i]);
    y0 = Math.min(y0, m.xy[i + 1]);
    y1 = Math.max(y1, m.xy[i + 1]);
  }
  // A mitred corner can reach two stroke widths past its point before it is cut off.
  const pad = m.sw === 0 ? 0 : m.join === 'round' || m.ops === 'ML' ? m.sw / 2 : m.sw * 2;
  return { x0: x0 - pad, y0: y0 - pad, x1: x1 + pad, y1: y1 + pad };
}

const CIRCLE_K = 0.5522847498;

/** Path data in the spaced-out form Figma and every browser read. Circles become four curves. */
export function markPath(m: Mark): string {
  if (m.t === 'circle') {
    const { cx, cy, r } = m;
    const k = r * CIRCLE_K;
    return (
      `M ${f(cx + r)} ${f(cy)} C ${f(cx + r)} ${f(cy + k)} ${f(cx + k)} ${f(cy + r)} ${f(cx)} ${f(cy + r)} C ${f(cx - k)} ${f(cy + r)} ${f(cx - r)} ${f(cy + k)} ${f(cx - r)} ${f(cy)} ` +
      `C ${f(cx - r)} ${f(cy - k)} ${f(cx - k)} ${f(cy - r)} ${f(cx)} ${f(cy - r)} C ${f(cx + k)} ${f(cy - r)} ${f(cx + r)} ${f(cy - k)} ${f(cx + r)} ${f(cy)} Z`
    );
  }
  const out: string[] = [];
  let at = 0;
  for (const op of m.ops) {
    out.push(op);
    const count = op === 'C' ? 6 : op === 'Z' ? 0 : 2;
    for (let i = 0; i < count; i++) out.push(f(m.xy[at++]));
  }
  return out.join(' ');
}

function lookSvg(m: Mark, colors: ReadonlyArray<string>): string {
  const alpha = m.alpha < 1 ? ` ${m.fill === null ? 'stroke' : 'fill'}-opacity="${f(m.alpha)}"` : '';
  const fill = m.fill === null ? ' fill="none"' : ` fill="${colors[m.fill]}"`;
  if (m.stroke === null) return fill + alpha;
  return `${fill} stroke="${colors[m.stroke]}" stroke-width="${f(m.sw)}"${m.cap === 'round' ? ' stroke-linecap="round"' : ''}${m.join === 'round' ? ' stroke-linejoin="round"' : ''}${alpha}`;
}

/** One mark as an SVG element. `colors` holds a colour per role. */
export function markSvg(m: Mark, colors: ReadonlyArray<string>): string {
  if (m.t === 'circle') return `<circle cx="${f(m.cx)}" cy="${f(m.cy)}" r="${f(m.r)}"${lookSvg(m, colors)}/>`;
  return `<path d="${markPath(m)}"${lookSvg(m, colors)}/>`;
}

/** Several marks of one look as a single element. */
export function mergedSvg(marks: ReadonlyArray<Mark>, colors: ReadonlyArray<string>): string {
  return marks.length === 1 ? markSvg(marks[0], colors) : `<path d="${marks.map(markPath).join(' ')}"${lookSvg(marks[0], colors)}/>`;
}

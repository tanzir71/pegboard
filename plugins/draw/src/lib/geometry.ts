// Points, rectangles, splines and path strings shared by the generators. Pure: no figma and no DOM.
import { num } from '@ofp/shared';

export interface Point {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** One cubic Bézier piece: two control points and the end point. The start is the previous end. */
export interface Cubic {
  c1: Point;
  c2: Point;
  to: Point;
}

export interface Spline {
  start: Point;
  curves: Cubic[];
}

/** A coordinate for a path string: two decimals, no trailing zeros, never "-0". */
export const f = (v: number): string => num(v, 2);

/**
 * A Catmull-Rom spline through the points, written as cubic Béziers.
 * Closed splines wrap around; open ones repeat their end points. Tension 1 is the standard curve, 0 gives straight lines.
 */
export function catmullRom(points: ReadonlyArray<Point>, closed: boolean, tension = 1): Spline {
  const n = points.length;
  if (n === 0) return { start: { x: 0, y: 0 }, curves: [] };
  const at = (i: number): Point => (closed ? points[((i % n) + n) % n] : points[Math.max(0, Math.min(n - 1, i))]);
  const count = closed ? n : n - 1;
  const k = tension / 6;
  const curves: Cubic[] = [];
  for (let i = 0; i < count; i++) {
    const p0 = at(i - 1);
    const p1 = at(i);
    const p2 = at(i + 1);
    const p3 = at(i + 2);
    curves.push({
      c1: { x: p1.x + (p2.x - p0.x) * k, y: p1.y + (p2.y - p0.y) * k },
      c2: { x: p2.x - (p3.x - p1.x) * k, y: p2.y - (p3.y - p1.y) * k },
      to: { x: p2.x, y: p2.y },
    });
  }
  return { start: { x: points[0].x, y: points[0].y }, curves };
}

/** A point on a cubic Bézier at t from 0 to 1. */
export function cubicPoint(from: Point, c: Cubic, t: number): Point {
  const u = 1 - t;
  const a = u * u * u;
  const b = 3 * u * u * t;
  const d = 3 * u * t * t;
  const e = t * t * t;
  return {
    x: a * from.x + b * c.c1.x + d * c.c2.x + e * c.to.x,
    y: a * from.y + b * c.c1.y + d * c.c2.y + e * c.to.y,
  };
}

/** How far it is from a point to a closed outline in one direction, or null when the outline is not that way. */
export function reach(from: Point, way: Point, outline: ReadonlyArray<Point>): number | null {
  let best: number | null = null;
  outline.forEach((p, i) => {
    const q = outline[(i + 1) % outline.length];
    const ex = q.x - p.x;
    const ey = q.y - p.y;
    const turn = way.x * ey - way.y * ex;
    if (Math.abs(turn) < 1e-9) return;
    const far = ((p.x - from.x) * ey - (p.y - from.y) * ex) / turn;
    const along = ((p.x - from.x) * way.y - (p.y - from.y) * way.x) / turn;
    if (far >= -1e-6 && along >= -1e-6 && along <= 1 + 1e-6 && (best === null || far < best)) best = Math.max(0, far);
  });
  return best;
}

/** The part two boxes share. Its width or height is zero or less when they are apart. */
export function overlap(a: Rect, b: Rect): Rect {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  return { x, y, w: Math.min(a.x + a.w, b.x + b.w) - x, h: Math.min(a.y + a.h, b.y + b.h) - y };
}

/** The box around a spline, found by sampling each curve. Close enough to fit a shape into a frame. */
export function splineBounds(spline: Spline, samples = 24): Rect {
  let minX = spline.start.x;
  let maxX = spline.start.x;
  let minY = spline.start.y;
  let maxY = spline.start.y;
  let from = spline.start;
  for (const c of spline.curves) {
    for (let s = 1; s <= samples; s++) {
      const p = cubicPoint(from, c, s / samples);
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x);
      minY = Math.min(minY, p.y);
      maxY = Math.max(maxY, p.y);
    }
    from = c.to;
  }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

export function mapSpline(spline: Spline, fn: (p: Point) => Point): Spline {
  return { start: fn(spline.start), curves: spline.curves.map((c) => ({ c1: fn(c.c1), c2: fn(c.c2), to: fn(c.to) })) };
}

/**
 * Path data with every command and number separated by one space ("M 0 0 C 1 2 3 4 5 6 Z").
 * That is the form Figma's vectorPaths accepts, and it is valid SVG too.
 */
export function splinePath(spline: Spline, close: boolean): string {
  const parts = [`M ${f(spline.start.x)} ${f(spline.start.y)}`];
  for (const c of spline.curves) parts.push(`C ${f(c.c1.x)} ${f(c.c1.y)} ${f(c.c2.x)} ${f(c.c2.y)} ${f(c.to.x)} ${f(c.to.y)}`);
  if (close) parts.push('Z');
  return parts.join(' ');
}

/** Path data for straight segments through flat [x, y, x, y, ...] coordinates. */
export function polylinePath(flat: ReadonlyArray<number>, close: boolean): string {
  const parts: string[] = [];
  for (let i = 0; i + 1 < flat.length; i += 2) parts.push(`${i === 0 ? 'M' : 'L'} ${f(flat[i])} ${f(flat[i + 1])}`);
  if (close && parts.length > 0) parts.push('Z');
  return parts.join(' ');
}

export function distance(a: Point, b: Point): number {
  return Math.sqrt((a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y));
}

/** The point part of the way along a polyline, measured by length. Half-way unless told otherwise. */
export function polylinePoint(points: ReadonlyArray<Point>, part = 0.5): Point {
  if (points.length === 0) return { x: 0, y: 0 };
  let total = 0;
  for (let i = 1; i < points.length; i++) total += distance(points[i - 1], points[i]);
  let left = total * part;
  for (let i = 1; i < points.length; i++) {
    const len = distance(points[i - 1], points[i]);
    if (left <= len && len > 0) {
      const t = left / len;
      return { x: points[i - 1].x + (points[i].x - points[i - 1].x) * t, y: points[i - 1].y + (points[i].y - points[i - 1].y) * t };
    }
    left -= len;
  }
  return { x: points[0].x, y: points[0].y };
}

/** "#RRGGBB" from loose input, or the fallback when the text is not a hex colour. */
export function cleanHex(input: string, fallback: string): string {
  const m = /^#?([0-9a-fA-F]{6})$/.exec(input.trim());
  if (m) return `#${m[1].toUpperCase()}`;
  const s = /^#?([0-9a-fA-F]{3})$/.exec(input.trim());
  if (s) return `#${s[1].split('').map((ch) => ch + ch).join('').toUpperCase()}`;
  return fallback;
}

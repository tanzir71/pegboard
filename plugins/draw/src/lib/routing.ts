// Routes a connector between two rectangles. Pure geometry: the sandbox turns a route into a vector, the panel into a preview.
// No ES2018+ library calls here: this file is bundled into the sandbox.
import { cubicPoint, distance, f, polylinePoint, type Point, type Rect } from './geometry';

export type Side = 'top' | 'right' | 'bottom' | 'left';
export type RouteStyle = 'straight' | 'elbow' | 'curved';

export interface Route {
  style: RouteStyle;
  /** The side of the first rectangle the connector leaves from, and the side of the second it arrives at. */
  from: Side;
  to: Side;
  /** Start, any bends, end. A curved route has just start and end, plus two control points. */
  points: Point[];
  c1?: Point;
  c2?: Point;
  bends: number;
  /** Where the label sits: half-way along, or a third of the way when a connector comes back the other way. */
  mid: Point;
}

const HORIZONTAL: Record<Side, boolean> = { top: false, bottom: false, left: true, right: true };
const NORMAL: Record<Side, Point> = { top: { x: 0, y: -1 }, right: { x: 1, y: 0 }, bottom: { x: 0, y: 1 }, left: { x: -1, y: 0 } };

export function centre(r: Rect): Point {
  return { x: r.x + r.w / 2, y: r.y + r.h / 2 };
}

/**
 * The side of a rectangle that faces a point. The rectangle is cut along its diagonals into four sectors;
 * the sector the point falls in decides the side, so wide and tall shapes both behave.
 */
export function facingSide(rect: Rect, toward: Point): Side {
  const c = centre(rect);
  const dx = toward.x - c.x;
  const dy = toward.y - c.y;
  if (Math.abs(dx) * rect.h >= Math.abs(dy) * rect.w) return dx >= 0 ? 'right' : 'left';
  return dy >= 0 ? 'bottom' : 'top';
}

export function sideMidpoint(rect: Rect, side: Side): Point {
  if (side === 'top') return { x: rect.x + rect.w / 2, y: rect.y };
  if (side === 'bottom') return { x: rect.x + rect.w / 2, y: rect.y + rect.h };
  if (side === 'left') return { x: rect.x, y: rect.y + rect.h / 2 };
  return { x: rect.x + rect.w, y: rect.y + rect.h / 2 };
}

/** How far each of two opposite connectors moves to its own side, in px. */
const LANE = 12;

/** A point moved to the left of the direction of travel, by a lane but never past a quarter of the side it sits on. */
function toLane(p: Point, travel: Point, sideLength: number): Point {
  const by = Math.min(LANE, sideLength / 4);
  return { x: p.x + travel.y * by, y: p.y - travel.x * by };
}

/** How far the run between two bends moves to its left: `along` is its signed length, `gap` the room between the shapes. */
const lean = (along: number, gap: number) => (along === 0 ? 0 : (along > 0 ? 1 : -1) * Math.min(LANE, Math.abs(gap) / 4));

/** Drop repeated points and points that sit on a straight run between their neighbours. */
function simplify(points: Point[]): Point[] {
  const out: Point[] = [];
  for (const p of points) {
    const last = out[out.length - 1];
    if (last && Math.abs(last.x - p.x) < 0.01 && Math.abs(last.y - p.y) < 0.01) continue;
    out.push(p);
  }
  for (let i = out.length - 2; i >= 1; i--) {
    const a = out[i - 1];
    const b = out[i];
    const c = out[i + 1];
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (Math.abs(cross) < 0.01) out.splice(i, 1);
  }
  return out;
}

/**
 * Route a connector from rectangle a to rectangle b. Each end attaches at the midpoint of the side facing the other
 * rectangle. Elbow routes are orthogonal: two bends between sides that face each other, one bend between sides at
 * a right angle, none when the two midpoints line up.
 *
 * With `twoWay`, for a pair that is also connected in the other direction, the route keeps to its left. The one coming
 * back keeps to its own left, which is the other side, so the lines and labels of the two do not cover each other.
 */
export function route(a: Rect, b: Rect, style: RouteStyle, twoWay = false): Route {
  const from = facingSide(a, centre(b));
  const to = facingSide(b, centre(a));
  let start = sideMidpoint(a, from);
  let end = sideMidpoint(b, to);
  const outward = NORMAL[from];
  const inward = { x: -NORMAL[to].x, y: -NORMAL[to].y };
  if (twoWay) {
    start = toLane(start, outward, HORIZONTAL[from] ? a.h : a.w);
    end = toLane(end, inward, HORIZONTAL[to] ? b.h : b.w);
  }
  const labelAt = twoWay ? 1 / 3 : 0.5;

  if (style === 'curved') {
    const reach = Math.max(16, distance(start, end) * 0.4);
    const c1 = { x: start.x + NORMAL[from].x * reach, y: start.y + NORMAL[from].y * reach };
    const c2 = { x: end.x + NORMAL[to].x * reach, y: end.y + NORMAL[to].y * reach };
    return { style, from, to, points: [start, end], c1, c2, bends: 0, mid: cubicPoint(start, { c1, c2, to: end }, labelAt) };
  }

  let points: Point[];
  if (style === 'straight') {
    points = [start, end];
  } else if (HORIZONTAL[from] && HORIZONTAL[to]) {
    // The run between the bends has a side to keep to as well.
    const x = (start.x + end.x) / 2 + (twoWay ? lean(end.y - start.y, end.x - start.x) : 0);
    points = [start, { x, y: start.y }, { x, y: end.y }, end];
  } else if (!HORIZONTAL[from] && !HORIZONTAL[to]) {
    const y = (start.y + end.y) / 2 - (twoWay ? lean(end.x - start.x, end.y - start.y) : 0);
    points = [start, { x: start.x, y }, { x: end.x, y }, end];
  } else if (HORIZONTAL[from]) {
    points = [start, { x: end.x, y: start.y }, end];
  } else {
    points = [start, { x: start.x, y: end.y }, end];
  }
  points = simplify(points);
  // Two shapes that touch can collapse to a single point. A vector still needs two.
  if (points.length < 2) points = [start, end];
  return { style, from, to, points, bends: points.length - 2, mid: polylinePoint(points, labelAt) };
}

/** The route as path data: "M x y L x y" or "M x y C ...". */
export function routePath(r: Route): string {
  const p = r.points;
  if (r.style === 'curved' && r.c1 && r.c2) {
    return `M ${f(p[0].x)} ${f(p[0].y)} C ${f(r.c1.x)} ${f(r.c1.y)} ${f(r.c2.x)} ${f(r.c2.y)} ${f(p[1].x)} ${f(p[1].y)}`;
  }
  return p.map((pt, i) => `${i === 0 ? 'M' : 'L'} ${f(pt.x)} ${f(pt.y)}`).join(' ');
}

/** The unit direction a route is travelling at its start (pointing away from the shape) and at its end (pointing into the shape). */
export function endDirections(r: Route): { start: Point; end: Point } {
  const unit = (from: Point, to: Point): Point => {
    const d = distance(from, to);
    return d === 0 ? { x: 1, y: 0 } : { x: (to.x - from.x) / d, y: (to.y - from.y) / d };
  };
  const p = r.points;
  if (r.style === 'curved' && r.c1 && r.c2) return { start: unit(p[0], r.c1), end: unit(r.c2, p[1]) };
  return { start: unit(p[0], p[1]), end: unit(p[p.length - 2], p[p.length - 1]) };
}

/** Which pairs to connect: each layer to the next, or the first layer to every other one. */
export function pairs(count: number, mode: 'chain' | 'hub'): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (let i = 1; i < count; i++) out.push(mode === 'hub' ? [0, i] : [i - 1, i]);
  return out;
}

/** True when two rectangles differ by more than a hair. Used to find connectors whose ends moved. */
export function rectChanged(a: ReadonlyArray<number>, b: Rect): boolean {
  return Math.abs(a[0] - b.x) > 0.01 || Math.abs(a[1] - b.y) > 0.01 || Math.abs(a[2] - b.w) > 0.01 || Math.abs(a[3] - b.h) > 0.01;
}

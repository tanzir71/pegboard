// Routes connectors between rectangles. Pure geometry: the sandbox turns a route into a vector, the panel into a preview.
// All connectors are laid out together, so the ones that share a side can be spaced apart instead of drawn on top of
// each other. No ES2018+ library calls here: this file is bundled into the sandbox.
import { CLEARANCE, NORMAL, clearances, crosses, findDetour, gapBetween, type Port, type Side } from './detour';
import { cubicPoint, distance, f, overlap, polylinePoint, reach, type Point, type Rect } from './geometry';

export type { Side } from './detour';
export type SideChoice = Side | 'auto';
export type RouteStyle = 'straight' | 'elbow' | 'curved';
export type LabelSpot = 'start' | 'middle' | 'end';
export type ConnectMode = 'chain' | 'hub' | 'converge';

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
  /** Where the label sits. Half-way unless asked, or a third of the way when a connector comes back the other way. */
  mid: Point;
  /** How round the bends are, in px. */
  radius: number;
  /** It had to leave the usual path to get past something. */
  around: boolean;
}

/** One connector to lay out: two named rectangles and how to join them. */
export interface Link {
  from: string;
  to: string;
  a: Rect;
  b: Rect;
  style: RouteStyle;
  fromSide?: SideChoice;
  toSide?: SideChoice;
  radius?: number;
  /** Keep apart from other connectors on the same side. On unless false. */
  spread?: boolean;
  /** Boxes to go around. */
  avoid?: ReadonlyArray<Rect>;
  labelAt?: LabelSpot;
}

const HORIZONTAL: Record<Side, boolean> = { top: false, bottom: false, left: true, right: true };
const SIDES: Side[] = ['right', 'left', 'bottom', 'top'];
/** The distance between two connectors on one side, in px, where there is room for it. */
const LANE = 24;
/** A curve that has to go around a box becomes a right-angled path with bends this round. */
const SOFT = 40;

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

/**
 * The two sides a connector joins when neither is chosen. Each faces the other rectangle; when that gives a corner
 * although the two stand well apart, both take the axis with the larger gap, so a column of targets is entered evenly.
 */
function facingSides(a: Rect, b: Rect): { from: Side; to: Side } {
  const from = facingSide(a, centre(b));
  const to = facingSide(b, centre(a));
  if (HORIZONTAL[from] === HORIZONTAL[to]) return { from, to };
  const across = Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w));
  const down = Math.max(b.y - (a.y + a.h), a.y - (b.y + b.h));
  if (Math.max(across, down) < CLEARANCE * 2) return { from, to };
  if (across >= down) return b.x > a.x ? { from: 'right', to: 'left' } : { from: 'left', to: 'right' };
  return b.y > a.y ? { from: 'bottom', to: 'top' } : { from: 'top', to: 'bottom' };
}

export function sideMidpoint(rect: Rect, side: Side): Point {
  if (side === 'top') return { x: rect.x + rect.w / 2, y: rect.y };
  if (side === 'bottom') return { x: rect.x + rect.w / 2, y: rect.y + rect.h };
  if (side === 'left') return { x: rect.x, y: rect.y + rect.h / 2 };
  return { x: rect.x + rect.w, y: rect.y + rect.h / 2 };
}

/** Drop repeated points and points that sit on a straight run between their neighbours. */
function simplify(points: ReadonlyArray<Point>): Point[] {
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

/** An elbow without looking at anything else: two bends between parallel sides, one between sides at a right angle. */
function plainElbow(start: Point, end: Point, from: Side, to: Side, mid?: number): Point[] {
  if (HORIZONTAL[from] && HORIZONTAL[to]) {
    const x = mid ?? (start.x + end.x) / 2;
    return [start, { x, y: start.y }, { x, y: end.y }, end];
  }
  if (!HORIZONTAL[from] && !HORIZONTAL[to]) {
    const y = mid ?? (start.y + end.y) / 2;
    return [start, { x: start.x, y }, { x: end.x, y }, end];
  }
  return HORIZONTAL[from] ? [start, { x: end.x, y: start.y }, end] : [start, { x: start.x, y: end.y }, end];
}

/** The two control points of a curve: straight out of each side, as far as the ends are apart allows. */
function curveHandles(start: Point, end: Point, from: Side, to: Side): { c1: Point; c2: Point } {
  const reach = Math.max(16, distance(start, end) * 0.4);
  return {
    c1: { x: start.x + NORMAL[from].x * reach, y: start.y + NORMAL[from].y * reach },
    c2: { x: end.x + NORMAL[to].x * reach, y: end.y + NORMAL[to].y * reach },
  };
}

/** Whether a right-angled path leaves and arrives the right way, stays off its own two rectangles and clears the boxes. */
function isClear(points: ReadonlyArray<Point>, from: Side, to: Side, a: Rect, b: Rect, boxes: ReadonlyArray<Rect>, room: ReadonlyArray<number>): boolean {
  // Rectangles that touch or overlap leave no room for rules.
  if (gapBetween(a, b) <= 0) return true;
  const path = simplify(points);
  if (path.length < 2) return true;
  const along = (p: Point, q: Point, n: Point) => (q.x - p.x) * n.x + (q.y - p.y) * n.y;
  if (along(path[0], path[1], NORMAL[from]) < -0.01 || along(path[path.length - 1], path[path.length - 2], NORMAL[to]) < -0.01) return false;
  for (let i = 1; i < path.length; i++) {
    const p = path[i - 1];
    const q = path[i];
    if (crosses(p, q, a, -0.5) || crosses(p, q, b, -0.5)) return false;
    for (let k = 0; k < boxes.length; k++) if (crosses(p, q, boxes[k], Math.min(4, room[k] / 2))) return false;
  }
  return true;
}

/** Whether a curve stays out of the boxes and its own rectangles, tested at points along it. */
function curveIsClear(start: Point, end: Point, h: { c1: Point; c2: Point }, boxes: ReadonlyArray<Rect>): boolean {
  if (boxes.length === 0) return true;
  let last = start;
  for (let i = 1; i <= 32; i++) {
    const p = cubicPoint(start, { c1: h.c1, c2: h.c2, to: end }, i / 32);
    for (const box of boxes) if (crosses(last, p, box, 2)) return false;
    last = p;
  }
  return true;
}

interface Slot {
  link: number;
  start: boolean;
  /** Where the other end lies along this side, so lines leave in the order they fan out. */
  toward: number;
  /** Between the same two layers, each direction keeps to its left. */
  left: number;
}

/** Where every connector meets its two sides: the middle, or spaced apart around it when a side has several. */
function placeEnds(links: ReadonlyArray<Link>, sides: ReadonlyArray<{ from: Side; to: Side }>): Array<{ start: Point; end: Point }> {
  const ends = links.map((l, i) => ({ start: sideMidpoint(l.a, sides[i].from), end: sideMidpoint(l.b, sides[i].to) }));
  const bySide: Record<string, Slot[]> = {};
  links.forEach((l, i) => {
    if (l.spread === false) return;
    const add = (id: string, side: Side, start: boolean) => {
      const other = centre(start ? l.b : l.a);
      const travel = start ? NORMAL[side] : { x: -NORMAL[side].x, y: -NORMAL[side].y };
      const slot: Slot = { link: i, start, toward: HORIZONTAL[side] ? other.y : other.x, left: HORIZONTAL[side] ? -travel.x : travel.y };
      const key = `${side} ${id}`;
      (bySide[key] = bySide[key] || []).push(slot);
    };
    add(l.from, sides[i].from, true);
    add(l.to, sides[i].to, false);
  });
  for (const key of Object.keys(bySide)) {
    const slots = bySide[key];
    if (slots.length < 2) continue;
    slots.sort((p, q) => (Math.abs(p.toward - q.toward) > 0.01 ? p.toward - q.toward : p.left - q.left || p.link - q.link));
    slots.forEach((slot, k) => {
      const l = links[slot.link];
      const side = slot.start ? sides[slot.link].from : sides[slot.link].to;
      const box = slot.start ? l.a : l.b;
      const gap = Math.min(LANE, (HORIZONTAL[side] ? box.h : box.w) / slots.length);
      const by = (k - (slots.length - 1) / 2) * gap;
      const at = slot.start ? ends[slot.link].start : ends[slot.link].end;
      if (HORIZONTAL[side]) at.y += by;
      else at.x += by;
    });
  }
  return ends;
}

interface Run {
  link: number;
  /** The line the middle run lies on, and the stretch of it that is used. */
  at: number;
  lo: number;
  hi: number;
  /** Room between the two sides. */
  gap: number;
  /** Order across the gap that keeps the runs from crossing: a run that goes down turns before the ones above it. */
  order: number;
}

/** Middle runs that would lie on top of each other move to lanes of their own. Returns the line for each link that moved. */
function placeRuns(links: ReadonlyArray<Link>, sides: ReadonlyArray<{ from: Side; to: Side }>, ends: ReadonlyArray<{ start: Point; end: Point }>): Record<number, number> {
  const out: Record<number, number> = {};
  for (const flat of [true, false]) {
    const runs: Run[] = [];
    links.forEach((l, i) => {
      const s = sides[i];
      if (l.style !== 'elbow' || l.spread === false || HORIZONTAL[s.from] !== flat || HORIZONTAL[s.to] !== flat) return;
      // Read sideways routes left to right and upright ones top to bottom, whichever way the arrow points.
      const across = (p: Point) => (flat ? p.x : p.y);
      const along = (p: Point) => (flat ? p.y : p.x);
      const { start, end } = ends[i];
      const first = across(start) <= across(end) ? start : end;
      const last = first === start ? end : start;
      const drop = along(last) - along(first);
      if (Math.abs(drop) < 0.01) return;
      runs.push({
        link: i,
        at: (across(start) + across(end)) / 2,
        lo: Math.min(along(first), along(last)),
        hi: Math.max(along(first), along(last)),
        gap: across(last) - across(first),
        order: drop > 0 ? -along(first) : along(first),
      });
    });
    runs.sort((p, q) => p.at - q.at);
    const group = runs.map((_, i) => i);
    const root = (i: number): number => {
      let r = i;
      while (group[r] !== r) r = group[r];
      return r;
    };
    for (let i = 0; i < runs.length; i++) {
      for (let j = i + 1; j < runs.length && runs[j].at - runs[i].at < LANE; j++) {
        if (runs[i].lo < runs[j].hi - 0.01 && runs[j].lo < runs[i].hi - 0.01) group[root(j)] = root(i);
      }
    }
    const sets: Record<number, Run[]> = {};
    runs.forEach((run, i) => (sets[root(i)] = sets[root(i)] || []).push(run));
    for (const key of Object.keys(sets)) {
      const set = sets[Number(key)];
      if (set.length < 2) continue;
      set.sort((p, q) => p.order - q.order || p.link - q.link);
      const middle = set.reduce((sum, run) => sum + run.at, 0) / set.length;
      const gap = Math.min(LANE, set.reduce((least, run) => Math.min(least, run.gap), Infinity) / set.length);
      set.forEach((run, k) => {
        const at = middle + (k - (set.length - 1) / 2) * gap;
        const slack = Math.max(0, run.gap / 2 - 2);
        out[run.link] = Math.min(run.at + slack, Math.max(run.at - slack, at));
      });
    }
  }
  return out;
}

const PART: Record<LabelSpot, number> = { start: 0.18, middle: 0.5, end: 0.82 };

/**
 * Lay out a set of connectors together. Each end attaches to the side facing the other rectangle unless a side is
 * chosen, ends that share a side are spaced apart, and a path that runs into a box goes around it when it is told to.
 * A straight line stays straight: it has no way around anything.
 */
export function layoutLinks(links: ReadonlyArray<Link>): Route[] {
  const ways: Record<string, boolean> = {};
  for (const l of links) ways[`${l.from}>${l.to}`] = true;
  const rooms = links.map((l) => (l.avoid && l.avoid.length > 0 ? clearances(l.a, l.b, l.avoid, CLEARANCE) : []));

  const sides = links.map((l, i) => {
    const open = (choice: SideChoice | undefined) => !choice || choice === 'auto';
    const facing = facingSides(l.a, l.b);
    const from = l.fromSide && l.fromSide !== 'auto' ? l.fromSide : open(l.toSide) ? facing.from : facingSide(l.a, centre(l.b));
    const to = l.toSide && l.toSide !== 'auto' ? l.toSide : open(l.fromSide) ? facing.to : facingSide(l.b, centre(l.a));
    const picked = { from, to };
    const boxes = l.avoid || [];
    if (l.style === 'straight' || boxes.length === 0 || (!open(l.fromSide) && !open(l.toSide))) return picked;
    const start = sideMidpoint(l.a, from);
    const end = sideMidpoint(l.b, to);
    const clear = l.style === 'curved' ? curveIsClear(start, end, curveHandles(start, end, from, to), boxes) : isClear(plainElbow(start, end, from, to), from, to, l.a, l.b, boxes, rooms[i]);
    if (clear) return picked;
    // Something is in the way: look for the best way around over every side that is still open.
    const ports = (rect: Rect, choice: SideChoice | undefined, side: Side): Port[] => (open(choice) ? SIDES : [side]).map((s) => ({ point: sideMidpoint(rect, s), side: s }));
    const found = findDetour(l.a, l.b, ports(l.a, l.fromSide, from), ports(l.b, l.toSide, to), boxes);
    return found ? { from: found.from, to: found.to } : picked;
  });

  const ends = placeEnds(links, sides);
  const lanes = placeRuns(links, sides, ends);
  let detours = 0;

  return links.map((l, i) => {
    const { from, to } = sides[i];
    const { start, end } = ends[i];
    const boxes = l.avoid || [];
    const twoWay = l.spread !== false && !!ways[`${l.to}>${l.from}`] && l.from !== l.to;
    const spot = l.labelAt || 'middle';
    const part = spot === 'middle' && twoWay ? 1 / 3 : PART[spot];
    const radius = Math.max(0, l.radius || 0);

    let points: Point[] = [start, end];
    let around = false;
    let round = l.style === 'elbow' ? radius : 0;
    if (l.style === 'curved') {
      const h = curveHandles(start, end, from, to);
      if (curveIsClear(start, end, h, boxes)) {
        return { style: 'curved', from, to, points, c1: h.c1, c2: h.c2, bends: 0, mid: cubicPoint(start, { c1: h.c1, c2: h.c2, to: end }, part), radius: 0, around: false };
      }
    }
    if (l.style !== 'straight') {
      const plain = plainElbow(start, end, from, to, lanes[i]);
      points = plain;
      if (l.style === 'curved' || !isClear(plain, from, to, l.a, l.b, boxes, rooms[i])) {
        // Every next detour keeps a little further off, so two that pass the same box do not merge.
        const found = findDetour(l.a, l.b, [{ point: start, side: from }], [{ point: end, side: to }], boxes, CLEARANCE + (detours % 4) * 8);
        if (found) {
          points = found.points;
          around = true;
          detours++;
        }
        if (l.style === 'curved') round = SOFT;
      }
      points = simplify(points);
    }
    // Two shapes that touch can collapse to a single point. A vector still needs two.
    if (points.length < 2) points = [start, end];
    return { style: l.style, from, to, points, bends: points.length - 2, mid: polylinePoint(points, part), radius: round, around };
  });
}

/** Route a single connector, with nothing in its way. With `twoWay`, as one of a pair that runs in both directions. */
export function route(a: Rect, b: Rect, style: RouteStyle, twoWay = false): Route {
  const links: Link[] = [{ from: 'a', to: 'b', a, b, style }];
  if (twoWay) links.push({ from: 'b', to: 'a', a: b, b: a, style });
  return layoutLinks(links)[0];
}

/** The radius at each point of a path: never more than half of the shorter run beside the bend, none at the two ends. */
export function cornerRadii(points: ReadonlyArray<Point>, radius: number): number[] {
  return points.map((p, i) => (i === 0 || i === points.length - 1 ? 0 : Math.min(radius, distance(points[i - 1], p) / 2, distance(p, points[i + 1]) / 2)));
}

/** The route as path data: "M x y L x y", "M x y C ...", or lines with a curve at each rounded bend. */
export function routePath(r: Route): string {
  const p = r.points;
  if (r.style === 'curved' && r.c1 && r.c2) {
    return `M ${f(p[0].x)} ${f(p[0].y)} C ${f(r.c1.x)} ${f(r.c1.y)} ${f(r.c2.x)} ${f(r.c2.y)} ${f(p[1].x)} ${f(p[1].y)}`;
  }
  const radii = cornerRadii(p, r.radius);
  // Control points of a quarter circle sit this share of the radius away from the corner.
  const k = 1 - 0.5523;
  const toward = (from: Point, to: Point, by: number): Point => {
    const d = distance(from, to) || 1;
    return { x: from.x + ((to.x - from.x) * by) / d, y: from.y + ((to.y - from.y) * by) / d };
  };
  return p
    .map((pt, i) => {
      if (i === 0) return `M ${f(pt.x)} ${f(pt.y)}`;
      const by = radii[i];
      if (by < 0.01) return `L ${f(pt.x)} ${f(pt.y)}`;
      const into = toward(pt, p[i - 1], by);
      const out = toward(pt, p[i + 1], by);
      const c1 = toward(pt, p[i - 1], by * k);
      const c2 = toward(pt, p[i + 1], by * k);
      return `L ${f(into.x)} ${f(into.y)} C ${f(c1.x)} ${f(c1.y)} ${f(c2.x)} ${f(c2.y)} ${f(out.x)} ${f(out.y)}`;
    })
    .join(' ');
}

/**
 * Where to put a label of a known size. One that is asked for near an end slides towards the middle until it covers
 * neither the layer nor the arrowhead there. `heads` is the length of the two heads.
 */
export function labelPoint(r: Route, spot: LabelSpot, size: { w: number; h: number }, ends: ReadonlyArray<Rect>, heads: ReadonlyArray<number>): Point {
  if (spot === 'middle') return r.mid;
  const curve = r.style === 'curved' && r.c1 && r.c2 ? { c1: r.c1, c2: r.c2, to: r.points[1] } : null;
  const at = (part: number): Point => (curve ? cubicPoint(r.points[0], curve, part) : polylinePoint(r.points, part));
  const tips = [r.points[0], r.points[r.points.length - 1]];
  const clear = (p: Point): boolean =>
    ends.every((box) => {
      const both = overlap(box, { x: p.x - size.w / 2 - 4, y: p.y - size.h / 2 - 4, w: size.w + 8, h: size.h + 8 });
      return both.w <= 0 || both.h <= 0;
    }) && tips.every((tip, i) => Math.abs(p.x - tip.x) >= size.w / 2 + heads[i] || Math.abs(p.y - tip.y) >= size.h / 2 + heads[i]);
  for (let step = 0; step <= 32; step++) {
    const p = at(spot === 'start' ? PART.start + step / 100 : PART.end - step / 100);
    if (clear(p)) return p;
  }
  return at(0.5);
}

/** A turned or round layer does not fill its box, so a line that ends on the box goes on to the layer itself. */
export function touchShapes(r: Route, a: ReadonlyArray<Point> | null, b: ReadonlyArray<Point> | null): Route {
  const points = r.points.slice();
  const extend = (i: number, side: Side, outline: ReadonlyArray<Point> | null): void => {
    if (!outline) return;
    const way = { x: -NORMAL[side].x, y: -NORMAL[side].y };
    const gap = reach(points[i], way, outline);
    if (gap) points[i] = { x: points[i].x + way.x * gap, y: points[i].y + way.y * gap };
  };
  extend(0, r.from, a);
  extend(points.length - 1, r.to, b);
  return Object.assign({}, r, { points });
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

/** Which pairs to connect: each layer to the next, the first to every other one, or every other one to the last. */
export function pairs(count: number, mode: ConnectMode): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (let i = 1; i < count; i++) out.push(mode === 'hub' ? [0, i] : mode === 'converge' ? [i - 1, count - 1] : [i - 1, i]);
  return out;
}

/** True when two rectangles differ by more than a hair. Used to find connectors whose ends moved. */
export function rectChanged(a: ReadonlyArray<number>, b: Rect): boolean {
  return Math.abs(a[0] - b.x) > 0.01 || Math.abs(a[1] - b.y) > 0.01 || Math.abs(a[2] - b.w) > 0.01 || Math.abs(a[3] - b.h) > 0.01;
}

// Finds a right-angled path between two rectangles that goes around the boxes in between.
// The search runs on the few lines that matter (box edges plus some clearance), not on a pixel grid.
// No ES2018+ library calls here: this file is bundled into the sandbox.
import type { Point, Rect } from './geometry';

export type Side = 'top' | 'right' | 'bottom' | 'left';

export const NORMAL: Record<Side, Point> = { top: { x: 0, y: -1 }, right: { x: 1, y: 0 }, bottom: { x: 0, y: 1 }, left: { x: -1, y: 0 } };

/** A place a path can leave from or arrive at: a point on a side of a rectangle. */
export interface Port {
  point: Point;
  side: Side;
}

export interface Detour {
  points: Point[];
  from: Side;
  to: Side;
}

/** The room a path likes to keep from a box, in px. It gets less where two boxes stand closer together. */
export const CLEARANCE = 24;
/** What one more bend costs, in px of length. */
const BEND = 40;
/** The most boxes one search looks at. */
const MAX_BOXES = 40;

/** The distance between two rectangles, 0 when they touch or overlap. */
export function gapBetween(a: Rect, b: Rect): number {
  const dx = Math.max(a.x - (b.x + b.w), b.x - (a.x + a.w));
  const dy = Math.max(a.y - (b.y + b.h), b.y - (a.y + a.h));
  return Math.max(0, dx, dy);
}

/** Whether a horizontal or vertical segment passes through the inside of a rectangle grown by `by` (or shrunk, below 0). */
export function crosses(p: Point, q: Point, r: Rect, by: number): boolean {
  return Math.max(p.x, q.x) > r.x - by && Math.min(p.x, q.x) < r.x + r.w + by && Math.max(p.y, q.y) > r.y - by && Math.min(p.y, q.y) < r.y + r.h + by;
}

/**
 * The boxes a connector between a and b has to mind: near the two ends, and not touching either of them. A backdrop
 * that lies behind an end is not in the way of it.
 */
export function boxesBetween(a: Rect, b: Rect, candidates: ReadonlyArray<Rect>, reach = 200): Rect[] {
  const x0 = Math.min(a.x, b.x) - reach;
  const y0 = Math.min(a.y, b.y) - reach;
  const x1 = Math.max(a.x + a.w, b.x + b.w) + reach;
  const y1 = Math.max(a.y + a.h, b.y + b.h) + reach;
  const near: Rect[] = [];
  for (const r of candidates) {
    if (r.x > x1 || r.x + r.w < x0 || r.y > y1 || r.y + r.h < y0) continue;
    if (gapBetween(r, a) <= 0 || gapBetween(r, b) <= 0) continue;
    near.push(r);
  }
  if (near.length <= MAX_BOXES) return near;
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  const far = (r: Rect) => Math.abs(r.x + r.w / 2 - cx) + Math.abs(r.y + r.h / 2 - cy);
  return near.sort((p, q) => far(p) - far(q)).slice(0, MAX_BOXES);
}

/** How much room each box can have without closing the lane between it and its neighbours or an end. */
export function clearances(a: Rect, b: Rect, boxes: ReadonlyArray<Rect>, want: number): number[] {
  return boxes.map((box, i) => {
    let room = want;
    const limit = (other: Rect) => {
      const gap = gapBetween(box, other);
      if (gap > 1) room = Math.min(room, gap / 2);
    };
    limit(a);
    limit(b);
    boxes.forEach((other, j) => {
      if (j !== i) limit(other);
    });
    return Math.max(0.5, room);
  });
}

const DIRECTIONS: Point[] = [
  { x: 1, y: 0 },
  { x: 0, y: 1 },
  { x: -1, y: 0 },
  { x: 0, y: -1 },
];
const directionOf = (n: Point): number => (n.x > 0 ? 0 : n.y > 0 ? 1 : n.x < 0 ? 2 : 3);

/** A small binary heap of [cost, state] pairs, lowest cost first. */
class Heap {
  private costs: number[] = [];
  private states: number[] = [];

  get size(): number {
    return this.costs.length;
  }

  push(cost: number, state: number): void {
    const { costs, states } = this;
    let i = costs.length;
    costs.push(cost);
    states.push(state);
    while (i > 0) {
      const up = (i - 1) >> 1;
      if (costs[up] <= cost) break;
      costs[i] = costs[up];
      states[i] = states[up];
      i = up;
    }
    costs[i] = cost;
    states[i] = state;
  }

  pop(): [number, number] {
    const { costs, states } = this;
    const top: [number, number] = [costs[0], states[0]];
    const cost = costs.pop() as number;
    const state = states.pop() as number;
    const n = costs.length;
    if (n > 0) {
      let i = 0;
      for (;;) {
        let kid = i * 2 + 1;
        if (kid >= n) break;
        if (kid + 1 < n && costs[kid + 1] < costs[kid]) kid++;
        if (costs[kid] >= cost) break;
        costs[i] = costs[kid];
        states[i] = states[kid];
        i = kid;
      }
      costs[i] = cost;
      states[i] = state;
    }
    return top;
  }
}

function lines(values: number[]): number[] {
  const sorted = values.slice().sort((p, q) => p - q);
  const out: number[] = [];
  for (const v of sorted) if (out.length === 0 || v - out[out.length - 1] > 0.01) out.push(v);
  return out;
}

const indexOf = (sorted: number[], value: number): number => {
  for (let i = 0; i < sorted.length; i++) if (Math.abs(sorted[i] - value) <= 0.011) return i;
  return -1;
};

/**
 * The shortest right-angled path from one of the sources to one of the targets, with few bends, around every box.
 * Returns null when there is no way through.
 */
export function findDetour(a: Rect, b: Rect, sources: ReadonlyArray<Port>, targets: ReadonlyArray<Port>, boxes: ReadonlyArray<Rect>, want = CLEARANCE): Detour | null {
  const room = clearances(a, b, boxes, want);
  const apart = gapBetween(a, b);
  // How far a path runs straight out of a side before it may turn.
  let stub = apart > 1 ? Math.min(want, apart / 2) : want;
  for (const box of boxes) {
    const gap = Math.min(gapBetween(box, a), gapBetween(box, b));
    if (gap > 1) stub = Math.min(stub, gap / 2);
  }
  const out = (p: Port): Point => ({ x: p.point.x + NORMAL[p.side].x * stub, y: p.point.y + NORMAL[p.side].y * stub });

  const xv: number[] = [];
  const yv: number[] = [];
  for (const p of sources.concat(targets)) {
    const s = out(p);
    xv.push(s.x);
    yv.push(s.y);
  }
  for (const r of [a, b]) {
    xv.push(r.x - stub, r.x + r.w + stub);
    yv.push(r.y - stub, r.y + r.h + stub);
  }
  if (apart > 1) {
    // Half-way between the ends, where a connector with nothing in its way turns.
    const mid = (p0: number, p1: number, q0: number, q1: number) => (q0 > p1 ? (p1 + q0) / 2 : p0 > q1 ? (q1 + p0) / 2 : NaN);
    const mx = mid(a.x, a.x + a.w, b.x, b.x + b.w);
    const my = mid(a.y, a.y + a.h, b.y, b.y + b.h);
    if (!isNaN(mx)) xv.push(mx);
    if (!isNaN(my)) yv.push(my);
  }
  boxes.forEach((r, i) => {
    xv.push(r.x - room[i], r.x + r.w + room[i]);
    yv.push(r.y - room[i], r.y + r.h + room[i]);
  });
  const xs = lines(xv);
  const ys = lines(yv);
  const cols = xs.length;
  const rows = ys.length;

  const free = (p: Point, q: Point): boolean => {
    if (crosses(p, q, a, stub - 0.05) || crosses(p, q, b, stub - 0.05)) return false;
    for (let i = 0; i < boxes.length; i++) if (crosses(p, q, boxes[i], room[i] - 0.05)) return false;
    return true;
  };

  // A state is a crossing of two lines plus the direction the path arrived in.
  const total = cols * rows * 4;
  const cost = new Float64Array(total);
  const from = new Int32Array(total);
  const origin = new Int16Array(total);
  for (let i = 0; i < total; i++) {
    cost[i] = Infinity;
    from[i] = -1;
    origin[i] = -1;
  }
  const heap = new Heap();
  sources.forEach((p, i) => {
    const s = out(p);
    if (!free(s, s)) return;
    const state = (indexOf(ys, s.y) * cols + indexOf(xs, s.x)) * 4 + directionOf(NORMAL[p.side]);
    cost[state] = 0;
    origin[state] = i;
    heap.push(0, state);
  });
  const goals: Record<number, number[]> = {};
  targets.forEach((p, i) => {
    const s = out(p);
    if (!free(s, s)) return;
    const cell = indexOf(ys, s.y) * cols + indexOf(xs, s.x);
    (goals[cell] = goals[cell] || []).push(i);
  });

  let best = Infinity;
  let bestState = -1;
  let bestTarget = -1;
  while (heap.size > 0) {
    const [spent, state] = heap.pop();
    if (spent >= best) break;
    if (spent > cost[state]) continue;
    const direction = state % 4;
    const cell = (state - direction) / 4;
    const col = cell % cols;
    const row = (cell - col) / cols;
    for (const i of goals[cell] || []) {
      const inward = (directionOf(NORMAL[targets[i].side]) + 2) % 4;
      if ((direction + 2) % 4 === inward) continue;
      const end = spent + (direction === inward ? 0 : BEND);
      if (end < best) {
        best = end;
        bestState = state;
        bestTarget = i;
      }
    }
    for (let d = 0; d < 4; d++) {
      if (d === (direction + 2) % 4) continue;
      const c = col + DIRECTIONS[d].x;
      const r = row + DIRECTIONS[d].y;
      if (c < 0 || c >= cols || r < 0 || r >= rows) continue;
      const step = Math.abs(xs[c] - xs[col]) + Math.abs(ys[r] - ys[row]);
      const next = (r * cols + c) * 4 + d;
      const spend = spent + step + (d === direction ? 0 : BEND);
      if (spend >= cost[next] - 1e-9) continue;
      if (!free({ x: xs[col], y: ys[row] }, { x: xs[c], y: ys[r] })) continue;
      cost[next] = spend;
      from[next] = state;
      heap.push(spend, next);
    }
  }
  if (bestState === -1) return null;

  const back: Point[] = [targets[bestTarget].point];
  let at = bestState;
  let source = -1;
  while (at !== -1) {
    const cell = (at - (at % 4)) / 4;
    back.push({ x: xs[cell % cols], y: ys[Math.floor(cell / cols)] });
    source = origin[at];
    at = from[at];
  }
  back.push(sources[source].point);
  return { points: back.reverse(), from: sources[source].side, to: targets[bestTarget].side };
}

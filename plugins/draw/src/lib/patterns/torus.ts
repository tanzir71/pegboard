// Random things that repeat: points, Voronoi cells and height fields on a cell whose left edge meets its right and
// whose top meets its bottom. Everything here wraps around, so nothing has to be patched at the edges afterwards.
import type { Point } from '../geometry';
import { TAU, pen, type Pen } from './marks';

const mod = (v: number, n: number): number => ((v % n) + n) % n;

/** Shortest distance between two points when both axes wrap. */
export function wrapDistance(a: Point, b: Point, w: number, h: number): number {
  const dx = Math.abs(mod(a.x - b.x + w / 2, w) - w / 2);
  const dy = Math.abs(mod(a.y - b.y + h / 2, h) - h / 2);
  return Math.sqrt(dx * dx + dy * dy);
}

/** n points kept well apart: each new one is the best of several tries. */
export function spreadPoints(n: number, w: number, h: number, rand: () => number, tries = 12): Point[] {
  const out: Point[] = [];
  for (let i = 0; i < n; i++) {
    let best: Point = { x: rand() * w, y: rand() * h };
    let far = -1;
    for (let t = 0; t < tries; t++) {
      const p = { x: rand() * w, y: rand() * h };
      let near = Infinity;
      for (const q of out) near = Math.min(near, wrapDistance(p, q, w, h));
      if (near > far) {
        far = near;
        best = p;
      }
    }
    out.push(best);
  }
  return out;
}

/** The corners of the area nearest to each point, less a gap to the neighbours. Corners may lie outside the cell. */
export function voronoi(points: ReadonlyArray<Point>, w: number, h: number, gap = 0): Point[][] {
  return points.map((p) => {
    let cell: Point[] = [{ x: p.x - w, y: p.y - h }, { x: p.x + w, y: p.y - h }, { x: p.x + w, y: p.y + h }, { x: p.x - w, y: p.y + h }];
    const near: Array<{ dx: number; dy: number; d: number }> = [];
    for (const q of points) {
      for (let i = -1; i <= 1; i++) {
        for (let j = -1; j <= 1; j++) {
          const dx = q.x + i * w - p.x;
          const dy = q.y + j * h - p.y;
          const d = Math.sqrt(dx * dx + dy * dy);
          if (d > 1e-9) near.push({ dx, dy, d });
        }
      }
    }
    near.sort((a, b) => a.d - b.d);
    for (const { dx, dy, d } of near) {
      // Cut the cell halfway to the neighbour. side() is how far a corner sticks out past that cut.
      const side = (c: Point) => ((c.x - p.x) * dx + (c.y - p.y) * dy) / d - d / 2 + gap / 2;
      const next: Point[] = [];
      for (let i = 0; i < cell.length; i++) {
        const a = cell[i];
        const b = cell[(i + 1) % cell.length];
        const sa = side(a);
        const sb = side(b);
        if (sa <= 0) next.push(a);
        if (sa <= 0 !== sb <= 0) next.push({ x: a.x + ((b.x - a.x) * sa) / (sa - sb), y: a.y + ((b.y - a.y) * sa) / (sa - sb) });
      }
      cell = next;
      if (cell.length === 0) break;
    }
    return cell;
  });
}

/** Points moved to the middle of their own area a few times, which evens out the sizes. */
export function relaxed(points: Point[], w: number, h: number, rounds: number): Point[] {
  let out = points;
  for (let r = 0; r < rounds; r++) {
    out = voronoi(out, w, h).map((cell, i) => {
      let area = 0;
      let x = 0;
      let y = 0;
      for (let k = 0; k < cell.length; k++) {
        const a = cell[k];
        const b = cell[(k + 1) % cell.length];
        const cross = a.x * b.y - b.x * a.y;
        area += cross;
        x += (a.x + b.x) * cross;
        y += (a.y + b.y) * cross;
      }
      return Math.abs(area) < 1e-9 ? out[i] : { x: mod(x / (3 * area), w), y: mod(y / (3 * area), h) };
    });
  }
  return out;
}

export const flat = (cell: ReadonlyArray<Point>): number[] => {
  const out: number[] = [];
  for (const p of cell) out.push(p.x, p.y);
  return out;
};

/** A closed shape with its corners rounded away. `amount` 1 bends the whole of every side. */
export function rounded(cell: ReadonlyArray<Point>, amount: number): Pen {
  const n = cell.length;
  const p = pen();
  const between = (a: Point, b: Point, t: number) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  for (let i = 0; i < n; i++) {
    const from = between(cell[i], cell[(i + n - 1) % n], amount / 2);
    const to = between(cell[i], cell[(i + 1) % n], amount / 2);
    if (i === 0) p.m(from.x, from.y);
    else p.l(from.x, from.y);
    p.q(cell[i].x, cell[i].y, to.x, to.y);
  }
  return p.z();
}

/** Closed or repeating points joined by one smooth curve. `shift` is how far the end is from the start. */
export function smooth(pts: ReadonlyArray<Point>, closed: boolean, shift: Point = { x: 0, y: 0 }): Pen {
  const n = pts.length;
  const at = (i: number): Point => {
    const k = mod(i, n);
    const turns = Math.floor(i / n);
    return { x: pts[k].x + turns * shift.x, y: pts[k].y + turns * shift.y };
  };
  const p = pen().m(pts[0].x, pts[0].y);
  for (let i = 0; i < n; i++) {
    const a = at(i - 1);
    const b = at(i);
    const c = at(i + 1);
    const d = at(i + 2);
    p.c(b.x + (c.x - a.x) / 6, b.y + (c.y - a.y) / 6, c.x - (d.x - b.x) / 6, c.y - (d.y - b.y) / 6, c.x, c.y);
  }
  return closed ? p.z() : p;
}

/** A random height field that repeats: waves that fit the cell a whole number of times. Runs from about -1 to 1. */
export function field(rand: () => number, detail: number, waves = 14): (u: number, v: number) => number {
  const parts: Array<{ i: number; j: number; phase: number; size: number }> = [];
  let sum = 0;
  while (parts.length < waves) {
    const i = Math.floor(rand() * (detail * 2 + 1)) - detail;
    const j = Math.floor(rand() * (detail * 2 + 1)) - detail;
    const len = Math.sqrt(i * i + j * j);
    if (len === 0 || len > detail + 0.3) continue;
    const size = (0.5 + rand()) / len ** 0.8;
    parts.push({ i, j, phase: rand() * TAU, size });
    sum += size * size;
  }
  const by = 1 / Math.sqrt(sum * 1.6);
  return (u, v) => {
    let out = 0;
    for (const p of parts) out += p.size * Math.cos(TAU * (p.i * u + p.j * v) + p.phase);
    return out * by;
  };
}

export interface Contour {
  /** Points in cell units (0 to 1 is one repeat). They run on past the edges instead of jumping back. */
  pts: Point[];
  /** How many repeats the line has moved when it meets itself again. [0, 0] is a closed loop. */
  turn: [number, number];
  /** Signed size of the loop. Loops around high ground are positive, holes in it are negative. */
  area: number;
}

/** The lines where a repeating field passes a level, followed around the edges of the cell. */
export function contours(fn: (u: number, v: number) => number, level: number, n = 36): Contour[] {
  const val: number[] = [];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) val.push(fn(i / n, j / n) - level + 1e-9);
  const at = (i: number, j: number) => val[mod(j, n) * n + mod(i, n)];
  // An edge is a grid step to the right (side 0) or down (side 1) from (i, j).
  const key = (i: number, j: number, side: number) => (mod(j, n) * n + mod(i, n)) * 2 + side;
  const crosses = (i: number, j: number, side: number) => at(i, j) > 0 !== (side === 0 ? at(i + 1, j) : at(i, j + 1)) > 0;
  const point = (i: number, j: number, side: number): Point => {
    const a = at(i, j);
    const b = side === 0 ? at(i + 1, j) : at(i, j + 1);
    // Kept off the grid corners, so no two points of a line fall together.
    const t = Math.min(0.96, Math.max(0.04, a / (a - b)));
    return { x: (i + (side === 0 ? t : 0)) / n, y: (j + (side === 1 ? t : 0)) / n };
  };
  const done = new Set<number>();
  const out: Contour[] = [];
  for (let j0 = 0; j0 < n; j0++) {
    for (let i0 = 0; i0 < n; i0++) {
      for (let s0 = 0; s0 < 2; s0++) {
        if (!crosses(i0, j0, s0) || done.has(key(i0, j0, s0))) continue;
        const pts: Point[] = [];
        let [i, j, s] = [i0, j0, s0];
        // High ground stays on the right of the walk, which gives loops around hills a positive area with y down.
        do {
          done.add(key(i, j, s));
          pts.push(point(i, j, s));
          const first = at(i, j) > 0;
          // The square the walk enters next: below or above a step to the right, right or left of a step down.
          const ci = s === 0 ? i : first ? i : i - 1;
          const cj = s === 1 ? j : first ? j - 1 : j;
          const from = s === 0 ? (first ? 'b' : 't') : first ? 'l' : 'r';
          const hit = { t: crosses(ci, cj, 0), b: crosses(ci, cj + 1, 0), l: crosses(ci, cj, 1), r: crosses(ci + 1, cj, 1) };
          const count = (hit.t ? 1 : 0) + (hit.b ? 1 : 0) + (hit.l ? 1 : 0) + (hit.r ? 1 : 0);
          let to: 't' | 'b' | 'l' | 'r';
          if (count === 4) {
            // A saddle: the height in the middle decides which corners belong together.
            const middle = at(ci, cj) + at(ci + 1, cj) + at(ci, cj + 1) + at(ci + 1, cj + 1) > 0;
            const high = at(ci, cj) > 0;
            const pair = high === middle ? { t: 'r', r: 't', b: 'l', l: 'b' } : { t: 'l', l: 't', b: 'r', r: 'b' };
            to = pair[from as 't'] as 't';
          } else to = (['t', 'b', 'l', 'r'] as const).filter((e) => e !== from && hit[e])[0];
          if (to === 't') [i, j, s] = [ci, cj, 0];
          else if (to === 'b') [i, j, s] = [ci, cj + 1, 0];
          else if (to === 'l') [i, j, s] = [ci, cj, 1];
          else [i, j, s] = [ci + 1, cj, 1];
        } while (key(i, j, s) !== key(i0, j0, s0) && pts.length < n * n * 2);
        const turn: [number, number] = [Math.round((i - i0) / n), Math.round((j - j0) / n)];
        let area = 0;
        for (let k = 0; k < pts.length; k++) {
          const a = pts[k];
          const b = pts[(k + 1) % pts.length];
          area -= (a.x * b.y - b.x * a.y) / 2;
        }
        out.push({ pts, turn, area });
      }
    }
  }
  return out;
}

/** Fewer points: every `step`th, but never so few that the loop loses its shape. */
export const thinned = (pts: ReadonlyArray<Point>, step: number): Point[] => (pts.length < step * 6 ? pts.slice() : pts.filter((_, i) => i % step === 0 && (i === 0 || pts.length - i >= step / 2)));

const inside = (p: Point, poly: ReadonlyArray<Point>): boolean => {
  let odd = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) odd = !odd;
  }
  return odd;
};

/**
 * Patches where a field is above a level, each as one path with its holes. Returns null when a patch runs all the way
 * around the cell and has no closed edge, so the caller can try another level or seed.
 */
export function patches(fn: (u: number, v: number) => number, level: number, w: number, h: number, n = 36, step = 2): Pen[] | null {
  const loops = contours(fn, level, n);
  if (loops.some((c) => c.turn[0] !== 0 || c.turn[1] !== 0)) return null;
  const outer = loops.filter((c) => c.area > 0);
  const holes = loops.filter((c) => c.area <= 0);
  const pens = outer.map((c) => smooth(thinned(c.pts, step).map((p) => ({ x: p.x * w, y: p.y * h })), true));
  for (const hole of holes) {
    let home = -1;
    let shift: Point = { x: 0, y: 0 };
    let small = Infinity;
    outer.forEach((c, k) => {
      for (let i = -2; i <= 2; i++) {
        for (let j = -2; j <= 2; j++) {
          if (c.area < small && inside({ x: hole.pts[0].x + i, y: hole.pts[0].y + j }, c.pts)) {
            home = k;
            small = c.area;
            shift = { x: i, y: j };
          }
        }
      }
    });
    if (home < 0) return null;
    const p = smooth(thinned(hole.pts, step).map((q) => ({ x: (q.x + shift.x) * w, y: (q.y + shift.y) * h })), true);
    pens[home].ops += p.ops;
    pens[home].xy = pens[home].xy.concat(p.xy);
  }
  return pens;
}

/** Patches that cover about the wanted share of the cell. Tries other fields until one has closed edges. */
export function patchesFor(share: number, detail: number, w: number, h: number, rand: () => number, n = 36, step = 2): Pen[] {
  for (let t = 0; t < 14; t++) {
    const fn = field(rand, detail);
    const all: number[] = [];
    for (let j = 0; j < 24; j++) for (let i = 0; i < 24; i++) all.push(fn(i / 24, j / 24));
    all.sort((a, b) => b - a);
    // Each failed try aims a little smaller, because small patches close sooner.
    const found = patches(fn, all[Math.floor(all.length * share * (1 - t * 0.05))], w, h, n, step);
    if (found && found.length > 0) return found;
  }
  return [];
}

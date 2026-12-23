// Triangles over a set of points, such that no point lies inside the circle through any triangle's corners.
// Points go in one at a time: find the triangle under the new point, clear every triangle whose circle holds it, and
// fan the hole out from the point. Taking points in short rows keeps each search a few steps long.

/** Twice the signed area of a, b, c. Positive when they turn from the x axis towards the y axis. */
function turn(ax: number, ay: number, bx: number, by: number, cx: number, cy: number): number {
  return (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
}

/** Positive when p lies inside the circle through a, b, c. */
function inCircle(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, px: number, py: number): number {
  const adx = ax - px;
  const ady = ay - py;
  const bdx = bx - px;
  const bdy = by - py;
  const cdx = cx - px;
  const cdy = cy - py;
  const ad = adx * adx + ady * ady;
  const bd = bdx * bdx + bdy * bdy;
  const cd = cdx * cdx + cdy * cdy;
  return adx * (bdy * cd - bd * cdy) - ady * (bdx * cd - bd * cdx) + ad * (bdx * cdy - bdy * cdx);
}

/** A number from -0.5 to 0.5 that depends only on `i`. */
function noise(i: number): number {
  const v = Math.sin(i * 12.9898 + 4.1414) * 43758.5453;
  return v - Math.floor(v) - 0.5;
}

/** Points in rows of buckets, every other row backwards, so each is close to the one before it. */
function rowOrder(xs: ReadonlyArray<number>, ys: ReadonlyArray<number>, minX: number, minY: number, span: number): number[] {
  const n = xs.length;
  const side = Math.max(1, Math.ceil(Math.sqrt(n / 4)));
  const size = span / side || 1;
  const key = xs.map((x, i) => {
    const row = Math.min(side - 1, Math.floor((ys[i] - minY) / size));
    const col = Math.min(side - 1, Math.floor((x - minX) / size));
    return row * side + (row % 2 === 0 ? col : side - 1 - col);
  });
  return xs.map((_, i) => i).sort((a, b) => key[a] - key[b] || a - b);
}

/** The triangles over flat [x, y, x, y, …] points, as point numbers in threes, all turning the same way. */
export function delaunay(xy: ReadonlyArray<number>): number[] {
  const n = Math.floor(xy.length / 2);
  if (n < 3) return [];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < n; i++) {
    minX = Math.min(minX, xy[2 * i]);
    maxX = Math.max(maxX, xy[2 * i]);
    minY = Math.min(minY, xy[2 * i + 1]);
    maxY = Math.max(maxY, xy[2 * i + 1]);
  }
  const span = Math.max(maxX - minX, maxY - minY) || 1;
  // Points in perfect rows and rings have many right answers. A slant far too small to see picks the same diagonal in
  // every square, and an even smaller nudge settles what is left.
  const slant = 1e-6;
  const xs: number[] = [];
  const ys: number[] = [];
  for (let i = 0; i < n; i++) {
    xs.push(xy[2 * i] + (xy[2 * i + 1] - minY) * slant + noise(i) * span * 1e-9);
    ys.push(xy[2 * i + 1] + noise(i + n) * span * 1e-9);
  }
  const order = rowOrder(xs, ys, minX, minY, span);

  // Three far corners hold everything. Triangles that still touch them at the end are dropped.
  const far = span * 1000;
  xs.push(minX - far, minX + far, minX);
  ys.push(minY - far, minY - far, minY + far);
  // Corners, and the triangle across from each corner (-1 for none), both in threes.
  const v: number[] = [n, n + 1, n + 2];
  const next: number[] = [-1, -1, -1];
  const seen: number[] = [0];
  const free: number[] = [];
  let last = 0;

  const holds = (t: number, p: number): boolean => inCircle(xs[v[3 * t]], ys[v[3 * t]], xs[v[3 * t + 1]], ys[v[3 * t + 1]], xs[v[3 * t + 2]], ys[v[3 * t + 2]], xs[p], ys[p]) > 0;

  const under = (p: number): number => {
    let t = last;
    for (let step = 0; step < 4 * n + 16; step++) {
      let moved = false;
      for (let i = 0; i < 3; i++) {
        const a = v[3 * t + ((i + 1) % 3)];
        const b = v[3 * t + ((i + 2) % 3)];
        if (turn(xs[a], ys[a], xs[b], ys[b], xs[p], ys[p]) < 0 && next[3 * t + i] >= 0) {
          t = next[3 * t + i];
          moved = true;
          break;
        }
      }
      if (!moved) return t;
    }
    return t;
  };

  for (let k = 0; k < n; k++) {
    const p = order[k];
    const start = under(p);
    if (!holds(start, p)) continue;
    const mark = k + 1;
    const hole = [start];
    seen[start] = mark;
    // The rim of the hole: from, to, and the triangle outside.
    const rim: number[] = [];
    for (let h = 0; h < hole.length; h++) {
      const t = hole[h];
      for (let i = 0; i < 3; i++) {
        const o = next[3 * t + i];
        if (o >= 0 && seen[o] === mark) continue;
        if (o >= 0 && holds(o, p)) {
          seen[o] = mark;
          hole.push(o);
        } else rim.push(v[3 * t + ((i + 1) % 3)], v[3 * t + ((i + 2) % 3)], o);
      }
    }
    // Rounding can leave a rim the point does not see all of, as with two points in one place. Such a point is left out.
    let clean = true;
    for (let r = 0; r < rim.length; r += 3) if (!(turn(xs[rim[r]], ys[rim[r]], xs[rim[r + 1]], ys[rim[r + 1]], xs[p], ys[p]) > 0)) clean = false;
    if (!clean || rim.length / 3 !== hole.length + 2) {
      for (const t of hole) seen[t] = 0;
      continue;
    }
    for (const t of hole) free.push(t);
    const from = new Map<number, number>();
    const made: number[] = [];
    for (let r = 0; r < rim.length; r += 3) {
      const reused = free.pop();
      const t = reused === undefined ? v.length / 3 : reused;
      const [a, b, o] = [rim[r], rim[r + 1], rim[r + 2]];
      v[3 * t] = a;
      v[3 * t + 1] = b;
      v[3 * t + 2] = p;
      next[3 * t + 2] = o;
      seen[t] = 0;
      if (o >= 0) for (let i = 0; i < 3; i++) if (v[3 * o + ((i + 1) % 3)] === b && v[3 * o + ((i + 2) % 3)] === a) next[3 * o + i] = t;
      from.set(a, t);
      made.push(t);
    }
    for (const t of made) {
      const after = from.get(v[3 * t + 1]) as number;
      next[3 * t] = after;
      next[3 * after + 1] = t;
    }
    last = made[0];
  }

  const out: number[] = [];
  for (let t = 0; t < v.length / 3; t++) {
    const [a, b, c] = [v[3 * t], v[3 * t + 1], v[3 * t + 2]];
    if (a < n && b < n && c < n) out.push(a, b, c);
  }
  return out;
}

/** The points each point shares a triangle side with. */
export function neighbours(count: number, triangles: ReadonlyArray<number>): number[][] {
  const sets: Array<Set<number>> = [];
  for (let i = 0; i < count; i++) sets.push(new Set());
  for (let t = 0; t < triangles.length; t += 3)
    for (let i = 0; i < 3; i++) {
      const a = triangles[t + i];
      const b = triangles[t + ((i + 1) % 3)];
      sets[a].add(b);
      sets[b].add(a);
    }
  return sets.map((s) => Array.from(s));
}

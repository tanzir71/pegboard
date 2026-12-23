// Centre lines: drawn strokes become single lines with a width, instead of shapes with two edges.
// The mark is thinned to one pixel (Zhang and Suen, 1984), followed into chains, joined where they run on through a
// crossing, smoothed and written as curves.

export interface CentreLine {
  points: Array<{ x: number; y: number }>;
  closed: boolean;
  /** Average width of the stroke it came from, in px. */
  width: number;
}

export interface CentreOptions {
  /** Lines shorter than this many px are left out. */
  shortest: number;
  /** How far a line may stray from the thinned pixels, in px. */
  tolerance: number;
}

/** The eight neighbours, clockwise from straight above. */
const around = (row: number) => [-row, 1 - row, 1, 1 + row, row, row - 1, -1, -row - 1];

/** How far each marked pixel lies from the nearest unmarked one, in px (a 3-4 chamfer, within 6% of the true distance). */
export function edgeDistance(mask: Uint8Array, width: number, height: number): Float32Array {
  const out = new Float32Array(mask.length);
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= width || y >= height ? 0 : out[y * width + x]);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (mask[i]) out[i] = Math.min(at(x - 1, y) + 3, at(x, y - 1) + 3, at(x - 1, y - 1) + 4, at(x + 1, y - 1) + 4);
    }
  }
  for (let y = height - 1; y >= 0; y--) {
    for (let x = width - 1; x >= 0; x--) {
      const i = y * width + x;
      if (mask[i]) out[i] = Math.min(out[i], at(x + 1, y) + 3, at(x, y + 1) + 3, at(x + 1, y + 1) + 4, at(x - 1, y + 1) + 4);
    }
  }
  for (let i = 0; i < out.length; i++) out[i] /= 3;
  return out;
}

/** Peel the mark from outside until one pixel is left along its middle. The outermost ring of the picture must be empty. */
export function thin(mask: Uint8Array, width: number): Uint8Array {
  const out = mask.slice();
  const steps = around(width);
  let live: number[] = [];
  for (let i = 0; i < out.length; i++) if (out[i]) live.push(i);
  for (;;) {
    let gone = 0;
    for (let half = 0; half < 2; half++) {
      const drop: number[] = [];
      for (const i of live) {
        let count = 0;
        let turns = 0;
        let before = out[i + steps[7]];
        for (let k = 0; k < 8; k++) {
          const now = out[i + steps[k]];
          count += now;
          if (!before && now) turns++;
          before = now;
        }
        if (count < 2 || count > 6 || turns !== 1) continue;
        const up = out[i + steps[0]];
        const right = out[i + steps[2]];
        const down = out[i + steps[4]];
        const left = out[i + steps[6]];
        if (half === 0 ? (up && right && down) || (right && down && left) : (up && right && left) || (up && down && left)) continue;
        drop.push(i);
      }
      // The last pixel of a blob stays: a dot is a mark too.
      for (const i of drop) if (steps.some((s) => out[i + s])) out[i] = 0;
      const before = live.length;
      if (drop.length > 0) live = live.filter((i) => out[i]);
      gone += before - live.length;
    }
    if (gone === 0) break;
  }
  // The peeling leaves stairs two pixels thick on slopes. Take out every pixel its neighbours reach past without it.
  for (const i of live) {
    const n = steps.map((s) => out[i + s]);
    const corner = (n[0] && n[2] && !n[5] && !n[4] && !n[6]) || (n[2] && n[4] && !n[7] && !n[6] && !n[0]) || (n[4] && n[6] && !n[1] && !n[0] && !n[2]) || (n[6] && n[0] && !n[3] && !n[2] && !n[4]);
    if (corner) out[i] = 0;
  }
  return out;
}

interface Chain {
  /** Pixel positions, first to last. */
  at: number[];
  /** The junction each end stands on, or -1 for a loose end. */
  from: number;
  to: number;
  closed: boolean;
}

/** Follow the thinned pixels from every end and junction. */
function chainsOf(skeleton: Uint8Array, width: number): { chains: Chain[]; centres: number[] } {
  const steps = around(width);
  // Side neighbours come first, so a chain does not cut a corner it could walk round.
  const order = [0, 2, 4, 6, 1, 3, 5, 7];
  const degree = new Uint8Array(skeleton.length);
  const pixels: number[] = [];
  for (let i = 0; i < skeleton.length; i++) {
    if (!skeleton[i]) continue;
    pixels.push(i);
    for (const s of steps) degree[i] += skeleton[i + s];
  }
  // Junction pixels that touch are one junction.
  const junction = new Int32Array(skeleton.length).fill(-1);
  const centres: number[] = [];
  for (const start of pixels) {
    if (degree[start] < 3 || junction[start] >= 0) continue;
    const group = [start];
    junction[start] = centres.length;
    for (let k = 0; k < group.length; k++) {
      for (const s of steps) {
        const next = group[k] + s;
        if (skeleton[next] && degree[next] >= 3 && junction[next] < 0) {
          junction[next] = centres.length;
          group.push(next);
        }
      }
    }
    const mx = group.reduce((sum, i) => sum + (i % width), 0) / group.length;
    const my = group.reduce((sum, i) => sum + Math.floor(i / width), 0) / group.length;
    let best = start;
    let near = Infinity;
    for (const i of group) {
      const d = Math.pow((i % width) - mx, 2) + Math.pow(Math.floor(i / width) - my, 2);
      if (d < near) {
        near = d;
        best = i;
      }
    }
    centres.push(best);
  }

  const used = new Uint8Array(skeleton.length);
  const chains: Chain[] = [];
  const follow = (first: number, from: number): Chain => {
    const at = from >= 0 ? [centres[from], first] : [first];
    used[first] = 1;
    let here = first;
    for (;;) {
      let next = -1;
      let end = -1;
      for (const k of order) {
        const i = here + steps[k];
        if (!skeleton[i]) continue;
        // Back at the junction it left on the first step is not an arrival.
        if (junction[i] >= 0) {
          if (end < 0 && !(junction[i] === from && at.length <= 2)) end = junction[i];
        } else if (!used[i] && next < 0) next = i;
      }
      if (end >= 0) {
        at.push(centres[end]);
        return { at, from, to: end, closed: false };
      }
      if (next < 0) return { at, from, to: -1, closed: false };
      used[next] = 1;
      at.push(next);
      here = next;
    }
  };
  for (const i of pixels) {
    if (junction[i] < 0) continue;
    for (const s of steps) {
      const next = i + s;
      if (skeleton[next] && junction[next] < 0 && !used[next]) chains.push(follow(next, junction[i]));
    }
  }
  for (const i of pixels) if (junction[i] < 0 && !used[i] && degree[i] <= 1) chains.push(follow(i, -1));
  // What is left goes round in rings.
  for (const i of pixels) if (junction[i] < 0 && !used[i]) chains.push({ ...follow(i, -1), closed: true });
  return { chains, centres };
}

/** Which way a chain leaves the junction at one of its ends. */
function heading(chain: Chain, start: boolean, width: number): { x: number; y: number } {
  const { at } = chain;
  const reach = Math.min(at.length - 1, 8);
  const a = start ? at[0] : at[at.length - 1];
  const b = start ? at[reach] : at[at.length - 1 - reach];
  const x = (b % width) - (a % width);
  const y = Math.floor(b / width) - Math.floor(a / width);
  const long = Math.hypot(x, y) || 1;
  return { x: x / long, y: y / long };
}

/** Join chains that run on through a junction, straightest pairs first. A stroke through a crossing stays one line. */
function joinThrough(chains: Chain[], junctions: number, width: number): Chain[] {
  const list: Array<Chain | null> = chains.slice();
  for (let j = 0; j < junctions; j++) {
    for (;;) {
      const ends: Array<{ index: number; start: boolean }> = [];
      list.forEach((chain, index) => {
        if (!chain || chain.closed) return;
        if (chain.from === j) ends.push({ index, start: true });
        if (chain.to === j) ends.push({ index, start: false });
      });
      let best = -0.7; // within about 45 degrees of straight on
      let pair: [number, number] | null = null;
      for (let a = 0; a < ends.length; a++) {
        const ha = heading(list[ends[a].index] as Chain, ends[a].start, width);
        for (let b = a + 1; b < ends.length; b++) {
          if (ends[a].index === ends[b].index) continue;
          const hb = heading(list[ends[b].index] as Chain, ends[b].start, width);
          const dot = ha.x * hb.x + ha.y * hb.y;
          if (dot < best) {
            best = dot;
            pair = [a, b];
          }
        }
      }
      if (!pair) break;
      const [a, b] = [ends[pair[0]], ends[pair[1]]];
      const first = list[a.index] as Chain;
      const second = list[b.index] as Chain;
      const lead = a.start ? { at: first.at.slice().reverse(), from: first.to } : { at: first.at, from: first.from };
      const tail = b.start ? { at: second.at, to: second.to } : { at: second.at.slice().reverse(), to: second.from };
      list[a.index] = { at: lead.at.concat(tail.at.slice(1)), from: lead.from, to: tail.to, closed: false };
      list[b.index] = null;
    }
  }
  return list.filter((c): c is Chain => c !== null);
}

type Point = { x: number; y: number };

/** Average each point with its neighbours, `rounds` times. Ends stay where they are. */
function smooth(points: Point[], closed: boolean, rounds: number): Point[] {
  let list = points;
  const n = points.length;
  for (let r = 0; r < rounds; r++) {
    const from = list;
    list = from.map((p, i) => {
      if (!closed && (i === 0 || i === n - 1)) return p;
      const a = from[(i + n - 1) % n];
      const b = from[(i + 1) % n];
      return { x: (a.x + 2 * p.x + b.x) / 4, y: (a.y + 2 * p.y + b.y) / 4 };
    });
  }
  return list;
}

/** The fewest points that keep the line within `tolerance` (Ramer, Douglas and Peucker). */
export function simplify(points: Point[], tolerance: number): Point[] {
  if (points.length < 3) return points.slice();
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const todo: Array<[number, number]> = [[0, points.length - 1]];
  while (todo.length > 0) {
    const [a, b] = todo.pop() as [number, number];
    const dx = points[b].x - points[a].x;
    const dy = points[b].y - points[a].y;
    const long = Math.hypot(dx, dy);
    let far = -1;
    let most = tolerance;
    for (let i = a + 1; i < b; i++) {
      const px = points[i].x - points[a].x;
      const py = points[i].y - points[a].y;
      const off = long < 1e-9 ? Math.hypot(px, py) : Math.abs(px * dy - py * dx) / long;
      if (off > most) {
        most = off;
        far = i;
      }
    }
    if (far > 0) {
      keep[far] = 1;
      todo.push([a, far], [far, b]);
    }
  }
  return points.filter((_p, i) => keep[i]);
}

/** The middle lines of everything marked in `mask` (1 is ink). */
export function centreLines(mask: Uint8Array, width: number, height: number, options: CentreOptions): CentreLine[] {
  // An empty ring outside the picture lets strokes run up to its edge.
  const w = width + 2;
  const h = height + 2;
  const padded = new Uint8Array(w * h);
  for (let y = 0; y < height; y++) padded.set(mask.subarray(y * width, (y + 1) * width), (y + 1) * w + 1);
  const depth = edgeDistance(padded, w, h);
  const { chains, centres } = chainsOf(thin(padded, w), w);
  // A short branch that ends inside the stroke it grew from is a dent in the edge, not a line.
  const real = chains.filter((c) => {
    if (c.closed || (c.from >= 0 && c.to >= 0) || (c.from < 0 && c.to < 0)) return true;
    return c.at.length > depth[centres[c.from >= 0 ? c.from : c.to]] * 1.5 + 1;
  });
  const out: CentreLine[] = [];
  for (const chain of joinThrough(real, centres.length, w)) {
    let width2 = 0;
    for (const i of chain.at) width2 += depth[i];
    const strokeWidth = Math.max(1, (2 * width2) / chain.at.length - 1);
    // A dot has no length but is still a mark: its width makes up for it.
    if (chain.at.length + strokeWidth < options.shortest) continue;
    const pixels = chain.at.map((i) => ({ x: (i % w) - 0.5, y: Math.floor(i / w) - 0.5 }));
    const soft = smooth(pixels, chain.closed, 4);
    let points: Point[];
    if (chain.closed) {
      // Cut the ring in two, or its start would be the only point sure to stay.
      const half = Math.floor(soft.length / 2);
      points = simplify(soft.slice(0, half + 1), options.tolerance).slice(0, -1).concat(simplify(soft.slice(half).concat([soft[0]]), options.tolerance).slice(0, -1));
    } else {
      points = simplify(soft, options.tolerance);
      if (points.length === 1) points.push({ x: points[0].x + 0.01, y: points[0].y });
    }
    out.push({ points, closed: chain.closed && points.length > 2, width: strokeWidth });
  }
  return out;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/** A line as SVG path data: curves through its points, with a corner kept wherever it turns by more than 50 degrees. */
export function linePath(line: CentreLine): string {
  const { points, closed } = line;
  const n = points.length;
  const at = (i: number) => points[((i % n) + n) % n];
  /** The direction of travel at a point, or null at a corner or an end. */
  const along = (i: number): Point | null => {
    if (!closed && (i <= 0 || i >= n - 1)) return null;
    const a = at(i - 1);
    const p = at(i);
    const b = at(i + 1);
    const inn = Math.hypot(p.x - a.x, p.y - a.y) || 1;
    const outt = Math.hypot(b.x - p.x, b.y - p.y) || 1;
    const ux = (p.x - a.x) / inn;
    const uy = (p.y - a.y) / inn;
    const vx = (b.x - p.x) / outt;
    const vy = (b.y - p.y) / outt;
    if (ux * vx + uy * vy < 0.64) return null;
    // The shorter side pulls harder, which keeps the curve from swinging wide before a long straight.
    const x = ux * outt + vx * inn;
    const y = uy * outt + vy * inn;
    const long = Math.hypot(x, y) || 1;
    return { x: x / long, y: y / long };
  };
  let d = `M ${r2(at(0).x)} ${r2(at(0).y)}`;
  const last = closed ? n : n - 1;
  for (let i = 0; i < last; i++) {
    const a = at(i);
    const b = at(i + 1);
    const ta = along(i);
    const tb = along(closed ? (i + 1) % n : i + 1);
    if (!ta && !tb) {
      d += ` L ${r2(b.x)} ${r2(b.y)}`;
      continue;
    }
    const long = Math.hypot(b.x - a.x, b.y - a.y);
    // A handle is no longer than the side beyond its point, so a straight that ends in a small bend stays straight.
    const ha = Math.min(long / 3, Math.hypot(a.x - at(i - 1).x, a.y - at(i - 1).y) / 2);
    const hb = Math.min(long / 3, Math.hypot(at(i + 2).x - b.x, at(i + 2).y - b.y) / 2);
    const c1 = ta ? { x: a.x + ta.x * ha, y: a.y + ta.y * ha } : { x: a.x + (b.x - a.x) / 3, y: a.y + (b.y - a.y) / 3 };
    const c2 = tb ? { x: b.x - tb.x * hb, y: b.y - tb.y * hb } : { x: b.x - (b.x - a.x) / 3, y: b.y - (b.y - a.y) / 3 };
    d += ` C ${r2(c1.x)} ${r2(c1.y)} ${r2(c2.x)} ${r2(c2.y)} ${r2(b.x)} ${r2(b.y)}`;
  }
  return closed ? `${d} Z` : d;
}

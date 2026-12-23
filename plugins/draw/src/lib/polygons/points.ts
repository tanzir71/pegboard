// Ways to spread points over a frame. Each spreads them past the frame too, so the shapes at its edges look like a cut
// through a larger field and not like a border.
import type { Cover, EdgeMap } from './picture';

/** Points no closer to each other than they allow, kept in buckets so a check only looks nearby. */
class Spread {
  readonly xy: number[] = [];
  private readonly reach: number[] = [];
  private readonly buckets = new Map<number, number[]>();
  constructor(
    private readonly size: number,
    private readonly most: number,
  ) {}

  private key(cx: number, cy: number): number {
    return (cy + 4096) * 16384 + cx + 4096;
  }

  get full(): boolean {
    return this.reach.length >= this.most;
  }

  /** How far the nearest point is, up to one bucket away. */
  nearest(x: number, y: number): number {
    const cx = Math.floor(x / this.size);
    const cy = Math.floor(y / this.size);
    let best = this.size;
    for (let j = cy - 1; j <= cy + 1; j++)
      for (let i = cx - 1; i <= cx + 1; i++) for (const p of this.buckets.get(this.key(i, j)) || []) best = Math.min(best, Math.hypot(this.xy[2 * p] - x, this.xy[2 * p + 1] - y));
    return best;
  }

  /** Add a point unless another is closer than `gap`, or than that point's own gap where it is smaller. */
  add(x: number, y: number, gap: number): boolean {
    if (this.full) return false;
    const cx = Math.floor(x / this.size);
    const cy = Math.floor(y / this.size);
    for (let j = cy - 1; j <= cy + 1; j++)
      for (let i = cx - 1; i <= cx + 1; i++)
        for (const p of this.buckets.get(this.key(i, j)) || []) if (Math.hypot(this.xy[2 * p] - x, this.xy[2 * p + 1] - y) < Math.min(gap, this.reach[p])) return false;
    const key = this.key(cx, cy);
    const here = this.buckets.get(key);
    if (here) here.push(this.reach.length);
    else this.buckets.set(key, [this.reach.length]);
    this.xy.push(x, y);
    this.reach.push(gap);
    return true;
  }
}

export interface Field {
  width: number;
  height: number;
  /** About how far apart neighbours are. */
  cell: number;
  /** 0 is as even as this spread gets, 1 as uneven. */
  variance: number;
  random: () => number;
  /** The most points to make. */
  most: number;
}

/** Points around the frame, a cell and a half outside it, so that shapes always reach past its edges. */
function guards(f: Field, spread: Spread): void {
  const m = f.cell * 1.5;
  const [w, h] = [f.width + 2 * m, f.height + 2 * m];
  const nx = Math.max(1, Math.round(w / f.cell));
  const ny = Math.max(1, Math.round(h / f.cell));
  const put = (x: number, y: number) => spread.add(x - m, y - m, f.cell * 0.5);
  for (let i = 0; i < nx; i++) {
    put((w * i) / nx, 0);
    put((w * (i + 1)) / nx, h);
  }
  for (let i = 0; i < ny; i++) {
    put(w, (h * i) / ny);
    put(0, (h * (i + 1)) / ny);
  }
}

const inside = (f: Field, x: number, y: number): boolean => x > -f.cell * 1.2 && y > -f.cell * 1.2 && x < f.width + f.cell * 1.2 && y < f.height + f.cell * 1.2;

function start(f: Field): Spread {
  const spread = new Spread(f.cell * 1.7, f.most);
  guards(f, spread);
  return spread;
}

/** Rows and columns, each point pushed off its place by the variance. */
export function jitterPoints(f: Field): number[] {
  const spread = start(f);
  const nx = Math.max(1, Math.round(f.width / f.cell));
  const ny = Math.max(1, Math.round(f.height / f.cell));
  const [sx, sy] = [f.width / nx, f.height / ny];
  for (let j = -1; j <= ny + 1; j++)
    for (let i = -1; i <= nx + 1; i++) {
      const x = i * sx + (f.random() - 0.5) * sx * f.variance * 0.95;
      const y = j * sy + (f.random() - 0.5) * sy * f.variance * 0.95;
      if (inside(f, x, y)) spread.add(x, y, f.cell * 0.04);
    }
  return spread.xy;
}

/** Anywhere at all. Less variance picks the emptiest of several places for each point, which evens them out. */
export function randomPoints(f: Field): number[] {
  const spread = start(f);
  const [w, h] = [f.width + 2.4 * f.cell, f.height + 2.4 * f.cell];
  const count = Math.round((w * h) / (f.cell * f.cell));
  const tries = 1 + Math.round((1 - f.variance) * 9);
  for (let i = 0; i < count && !spread.full; i++) {
    let best: [number, number] = [0, 0];
    let room = -1;
    for (let t = 0; t < tries; t++) {
      const [x, y] = [f.random() * w - 1.2 * f.cell, f.random() * h - 1.2 * f.cell];
      const d = tries === 1 ? 0 : spread.nearest(x, y);
      if (d > room) {
        room = d;
        best = [x, y];
      }
    }
    spread.add(best[0], best[1], f.cell * 0.04);
  }
  return spread.xy;
}

/** Fill what is empty, each new point one to two gaps from an earlier one and never closer than the gap there. */
function fill(f: Field, spread: Spread, gapAt: (x: number, y: number) => number): number[] {
  spread.add(f.random() * f.width, f.random() * f.height, f.cell * 0.9);
  const open: number[] = [];
  for (let i = 0; i < spread.xy.length / 2; i++) open.push(i);
  while (open.length > 0 && !spread.full) {
    const at = Math.floor(f.random() * open.length);
    const p = open[at];
    const [px, py] = [spread.xy[2 * p], spread.xy[2 * p + 1]];
    const gap = gapAt(px, py);
    let found = false;
    for (let t = 0; t < 18; t++) {
      const a = f.random() * Math.PI * 2;
      const d = gap * (1 + f.random());
      const [x, y] = [px + Math.cos(a) * d, py + Math.sin(a) * d];
      if (inside(f, x, y) && spread.add(x, y, gapAt(x, y))) {
        open.push(spread.xy.length / 2 - 1);
        found = true;
        break;
      }
    }
    if (!found) {
      open[at] = open[open.length - 1];
      open.pop();
    }
  }
  return spread.xy;
}

/** Slow hills from -1 to 1, for a spread that is loose in some places and tight in others. */
function hills(random: () => number): (x: number, y: number) => number {
  const waves = [0, 1, 2].map(() => ({ a: random() * Math.PI * 2, k: 4 + random() * 5, p: random() * Math.PI * 2 }));
  return (x, y) => waves.reduce((sum, w) => sum + Math.sin((x * Math.cos(w.a) + y * Math.sin(w.a)) * w.k + w.p), 0) / 3;
}

/** No two points closer than the cell size. Variance makes some parts of the frame finer than others. */
export function evenPoints(f: Field): number[] {
  const hill = hills(f.random);
  const long = Math.max(f.width, f.height);
  return fill(f, start(f), (x, y) => f.cell * 0.86 * (1 + f.variance * (0.55 * hill(x / long, y / long) - 0.2)));
}

/** Rings around a centre. Every ring holds as many points as fit a cell apart, and starts at its own angle. */
export function ringPoints(f: Field, cx: number, cy: number): number[] {
  const spread = start(f);
  spread.add(cx, cy, f.cell * 0.04);
  const reach = Math.hypot(Math.max(cx, f.width - cx), Math.max(cy, f.height - cy)) + f.cell * 1.5;
  for (let ring = 1; ring * f.cell < reach && !spread.full; ring++) {
    const n = Math.max(5, Math.round(Math.PI * 2 * ring));
    const turned = f.random() * Math.PI * 2;
    for (let i = 0; i < n; i++) {
      const a = turned + ((i + (f.random() - 0.5) * f.variance * 0.8) / n) * Math.PI * 2;
      const r = (ring + (f.random() - 0.5) * f.variance * 0.8) * f.cell;
      const [x, y] = [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
      if (inside(f, x, y)) spread.add(x, y, f.cell * 0.04);
    }
  }
  return spread.xy;
}

/** Along the outlines of a picture, closer together the stronger the outline, and evenly over the rest. */
export function edgePoints(f: Field, map: EdgeMap, cover: Cover): number[] {
  const spread = start(f);
  const finest = 1 - 0.82 * f.variance;
  const gapAt = (x: number, y: number): number => {
    const px = Math.floor(x * cover.scale + cover.dx);
    const py = Math.floor(y * cover.scale + cover.dy);
    if (px < 0 || py < 0 || px >= map.w || py >= map.h) return f.cell;
    return f.cell * (1 - (1 - finest) * map.strength[py * map.w + px]);
  };
  // Two thirds of the points at most go to outlines, so a busy picture still has its quiet parts covered.
  const budget = f.most * 0.66;
  for (const i of map.ridge) {
    if (spread.xy.length / 2 > budget) break;
    const x = ((i % map.w) + f.random() - cover.dx) / cover.scale;
    const y = (Math.floor(i / map.w) + f.random() - cover.dy) / cover.scale;
    if (inside(f, x, y)) spread.add(x, y, gapAt(x, y));
  }
  return fill(f, spread, (x, y) => Math.max(gapAt(x, y), f.cell * Math.min(1, finest * 1.6)));
}

// Repeats a cell over an area at any angle. The stage, the frame of vectors and the tile of a fill all come from here,
// so what is shown is what lands, and a tile is seamless because it is a window onto the endless pattern.
import { markBounds, moved, scaled, turned, type Bounds, type Cell, type Mark } from './marks';

const EPS = 1e-6;

export interface Placed {
  mark: Mark;
  /** Marks with the same number can share a layer. */
  base: number;
}

export interface Cover {
  marks: Placed[];
  /** How many marks the area needs. An estimate once the cap was hit. */
  total: number;
  capped: boolean;
}

/** Drop points that sit on a straight run, so a long line is two points and not one per cell. */
function straighten(m: Mark): Mark {
  if (m.t !== 'path' || /[CZ]/.test(m.ops)) return m;
  const xy = [m.xy[0], m.xy[1]];
  for (let i = 2; i < m.xy.length; i += 2) {
    const n = xy.length;
    const x = m.xy[i];
    const y = m.xy[i + 1];
    if (Math.abs(xy[n - 2] - x) + Math.abs(xy[n - 1] - y) < EPS) continue;
    if (n >= 4) {
      const ax = xy[n - 2] - xy[n - 4];
      const ay = xy[n - 1] - xy[n - 3];
      const bx = x - xy[n - 2];
      const by = y - xy[n - 1];
      if (Math.abs(ax * by - ay * bx) < 1e-7 * (Math.abs(ax) + Math.abs(ay)) * (Math.abs(bx) + Math.abs(by)) && ax * bx + ay * by > 0) {
        xy[n - 2] = x;
        xy[n - 1] = y;
        continue;
      }
    }
    xy.push(x, y);
  }
  return { ...m, ops: `M${'L'.repeat(xy.length / 2 - 1)}`, xy };
}

const hits = (b: Bounds, w: number, h: number) => b.x1 > EPS && b.x0 < w - EPS && b.y1 > EPS && b.y0 < h - EPS;

/**
 * The marks that cover a width by height box, with the pattern turned clockwise about (cx, cy).
 * Stops collecting at `cap` marks, or at `maxPoints` corners and curve handles, and says so.
 */
export function cover(cell: Cell, width: number, height: number, rotation: number, cx: number, cy: number, cap = Infinity, maxPoints = Infinity): Cover {
  const { w, h } = cell;
  const spun = rotation % 360 !== 0;
  const numbers = layerNumbers(cell);
  // The box as seen from the pattern before it is turned.
  let area: Bounds = { x0: 0, y0: 0, x1: width, y1: height };
  if (spun) {
    area = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
    const a = (-rotation * Math.PI) / 180;
    for (const [x, y] of [[0, 0], [width, 0], [width, height], [0, height]]) {
      const px = cx + (x - cx) * Math.cos(a) - (y - cy) * Math.sin(a);
      const py = cy + (x - cx) * Math.sin(a) + (y - cy) * Math.cos(a);
      area = { x0: Math.min(area.x0, px), y0: Math.min(area.y0, py), x1: Math.max(area.x1, px), y1: Math.max(area.y1, py) };
    }
  }

  const found: Array<Placed & { key: number }> = [];
  let total = 0;
  let points = 0;
  let full = false;
  const cos = Math.cos((rotation * Math.PI) / 180);
  const sin = Math.sin((rotation * Math.PI) / 180);
  const keep = (m: Mark, base: number, key: number): void => {
    total++;
    if (full || found.length >= cap || points >= maxPoints) {
      full = true;
      return;
    }
    points += m.t === 'circle' ? 13 : m.xy.length / 2;
    found.push({ mark: spun ? turned(m, rotation, cx, cy) : m, base, key });
  };

  cell.marks.forEach((m, index) => {
    const base = numbers[index];
    const b = markBounds(m);
    // The box of the turned mark is worked out once. For every copy it only has to move along.
    const box = spun ? markBounds(turned(m, rotation, cx, cy)) : b;
    const seen = (dx: number, dy: number): boolean => {
      const x = spun ? dx * cos - dy * sin : dx;
      const y = spun ? dx * sin + dy * cos : dy;
      return hits({ x0: box.x0 + x, y0: box.y0 + y, x1: box.x1 + x, y1: box.y1 + y }, width, height);
    };
    if (m.chain && m.t === 'path') {
      // One long line per row (or per column), built from the copies that touch the box.
      const [i, j] = m.chain;
      const across = i === 0;
      const t0 = across ? Math.floor((area.y0 - b.y1) / h) : Math.floor((area.x0 - b.x1) / w);
      const t1 = across ? Math.ceil((area.y1 - b.y0) / h) : Math.ceil((area.x1 - b.x0) / w);
      const drift = [Math.min(t0 * j, t1 * j) * h, Math.max(t0 * j, t1 * j) * h];
      const k0 = across ? Math.floor((area.x0 - b.x1) / w) : Math.floor((area.y0 - b.y1 - drift[1]) / h);
      const k1 = across ? Math.ceil((area.x1 - b.x0) / w) : Math.ceil((area.y1 - b.y0 - drift[0]) / h);
      for (let k = k0; k <= k1 && !full; k++) {
        let first: number | null = null;
        let last = 0;
        const step = (t: number): [number, number] => [across ? k * w : t * w, across ? t * h : (k + t * j) * h];
        for (let t = t0; t <= t1; t++) {
          if (!seen(...step(t))) continue;
          if (first === null) first = t;
          last = t;
        }
        if (first === null) continue;
        let ops = '';
        const xy: number[] = [];
        // One more piece at each end keeps the ends of the line outside the box.
        for (let t = first - 1; t <= last + 1; t++) {
          const piece = moved(m, ...step(t)) as Mark & { t: 'path' };
          ops += t === first - 1 ? piece.ops : piece.ops.slice(1);
          for (let n = t === first - 1 ? 0 : 2; n < piece.xy.length; n++) xy.push(piece.xy[n]);
        }
        keep(straighten({ ...m, ops, xy, chain: null }), base, m.z + (across ? 0 : k * h));
      }
      return;
    }
    const row0 = Math.ceil((area.y0 - b.y1) / h - EPS);
    const row1 = Math.floor((area.y1 - b.y0) / h + EPS);
    const col0 = Math.ceil((area.x0 - b.x1) / w - EPS);
    const col1 = Math.floor((area.x1 - b.x0) / w + EPS);
    // Counting every mark of a huge area would take seconds, so past the cap the rest is worked out from the area.
    if (full) {
      total += Math.round((width * height) / (w * h));
      return;
    }
    for (let row = row0; row <= row1; row++) {
      if (full) {
        total = Math.max(total, found.length + Math.round(((width * height) / (w * h)) * ((row1 - row) / Math.max(1, row1 - row0 + 1))));
        break;
      }
      for (let col = col0; col <= col1; col++) {
        if (seen(col * w, row * h)) keep(col === 0 && row === 0 ? m : moved(m, col * w, row * h), base, m.z + row * h);
      }
    }
  });

  // Array sorting is stable, so marks of one layer keep the order of the cell.
  if (cell.stacked) found.sort((p, q) => (Math.abs(p.key - q.key) < 1e-4 ? p.base - q.base : p.key - q.key));
  else if (cell.loose) found.sort((p, q) => p.base - q.base);
  return { marks: found.map(({ mark, base }) => ({ mark, base })), total, capped: full };
}

/** Neighbours in the painting order that share a layer, gathered. */
export function layers(placed: ReadonlyArray<Placed>): Mark[][] {
  const out: Mark[][] = [];
  let base = -1;
  for (const p of placed) {
    if (p.base === base) out[out.length - 1].push(p.mark);
    else out.push([p.mark]);
    base = p.base;
  }
  return out;
}

/** Which way round the outline of a mark runs: 1 or -1. */
function winding(m: Mark): number {
  if (m.t === 'circle') return 1;
  let area = 0;
  let from = 0;
  let at = 0;
  // Each piece of the path is closed on its own.
  const close = () => {
    for (let i = from; i < at; i += 2) {
      const j = i + 2 < at ? i + 2 : from;
      area += m.xy[i] * m.xy[j + 1] - m.xy[j] * m.xy[i + 1];
    }
    from = at;
  };
  for (const op of m.ops) {
    if (op === 'M') close();
    at += op === 'C' ? 6 : op === 'Z' ? 0 : 2;
  }
  close();
  return area < 0 ? -1 : 1;
}

/**
 * A layer number for every mark of a cell. Marks that look alike and follow each other share one. Filled shapes also
 * have to run the same way round, or one would cut a hole into another where they meet.
 */
function layerNumbers(cell: Cell): number[] {
  const seen = new Map<string, number>();
  let last = '';
  let n = -1;
  return cell.marks.map((m) => {
    const look = [m.fill, m.stroke, m.sw.toFixed(3), m.cap, m.join, m.alpha, m.fill === null ? 0 : winding(m), cell.stacked ? m.z : 0].join();
    if (m.alpha < 1) return ++n;
    if (cell.loose) {
      const old = seen.get(look);
      if (old !== undefined) return old;
      seen.set(look, ++n);
      return n;
    }
    if (look !== last) n++;
    last = look;
    return n;
  });
}

export interface Upright {
  w: number;
  h: number;
  /** The angle the tile really has. */
  angle: number;
  /** How many cells it holds. */
  cells: number;
}

/**
 * The upright box that repeats a turned pattern. A fill or a CSS background can only repeat an upright box, and a
 * turned grid has one only at certain angles, so this looks for the box with the closest angle that is not too large.
 */
export function uprightBox(w: number, h: number, rotation: number, maxCells: number): Upright {
  const want = ((rotation % 360) + 360) % 360;
  const quarter = Math.round(want / 90) % 4;
  let best: Upright = { w: quarter % 2 === 0 ? w : h, h: quarter % 2 === 0 ? h : w, angle: quarter * 90, cells: 1 };
  const away = (angle: number) => Math.abs(((angle - want + 540) % 360) - 180);
  let cost = away(best.angle);
  if (cost < 1e-6) return best;
  const ratio = (h * h) / (w * w);
  for (let p = 1; p <= 9; p++) {
    for (let q = -9; q <= 9; q++) {
      if (q === 0) continue;
      const ux = p * w;
      const uy = q * h;
      const slope = (Math.atan2(uy, ux) * 180) / Math.PI;
      for (let t = 1; t <= 12; t++) {
        // The other side of the box has to be square to this one: p·r·w² + q·t·h² = 0.
        const r = Math.round((-q * t * ratio) / p);
        const cells = Math.abs(p * t - q * r);
        if (cells > maxCells) break;
        if (Math.abs(p * r + q * t * ratio) > 1e-6 * Math.max(1, ratio) * 12) continue;
        for (let k = 0; k < 4; k++) {
          const angle = (((k * 90 - slope) % 360) + 360) % 360;
          const now = away(angle) + cells * 0.04;
          if (now >= cost - 1e-9) continue;
          const u = Math.sqrt(ux * ux + uy * uy);
          const v = Math.sqrt(r * w * r * w + t * h * t * h);
          cost = now;
          best = { w: k % 2 === 0 ? u : v, h: k % 2 === 0 ? v : u, angle, cells };
        }
        break;
      }
    }
  }
  return best;
}

/** One upright tile of a pattern at an angle, or as near to the angle as a tile can be. */
export function tileOf(cell: Cell, rotation: number, maxMarks = 3000): { w: number; h: number; angle: number; placed: Placed[] } {
  const box = uprightBox(cell.w, cell.h, rotation, Math.max(1, Math.min(60, Math.floor(maxMarks / Math.max(1, cell.marks.length)))));
  return { w: box.w, h: box.h, angle: box.angle, placed: cover(cell, box.w, box.h, box.angle, 0, 0).marks };
}

/** A cell with every measure multiplied. */
export const zoomed = (cell: Cell, by: number): Cell => (by === 1 ? cell : { w: cell.w * by, h: cell.h * by, stacked: cell.stacked, loose: cell.loose, marks: cell.marks.map((m) => scaled(m, by)) });

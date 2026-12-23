// Long shadows: the whole area a shape passes over when it is pushed in one direction, as one vector path.
// Figma keeps at most eight shadow effects on a layer, so a long, solid shadow has to be a shape of its own.

export interface LongSettings {
  /** How far the shadow reaches, in px. */
  length: number;
  /** Where the light comes from, in degrees clockwise from straight above. */
  angle: number;
  /** "#RRGGBB". */
  color: string;
  /** 0 to 100. */
  opacity: number;
  /** Thin out towards the far end. */
  fade: boolean;
}

export const DEFAULT_LONG: LongSettings = { length: 320, angle: 315, color: '#12181F', opacity: 28, fade: true };
export const MAX_LENGTH = 1200;

export interface Point {
  x: number;
  y: number;
}

/** Above this many corners a shape is left alone: the path would be too heavy to edit. */
export const MAX_CORNERS = 20000;

/** The way the shadow falls: away from the light. */
export function fall(settings: Pick<LongSettings, 'length' | 'angle'>): Point {
  const turn = (settings.angle * Math.PI) / 180;
  return { x: -Math.sin(turn) * settings.length, y: Math.cos(turn) * settings.length };
}

/** The outlines in SVG path data, with curves cut into short straight sides. Reads the commands Figma writes: M, L, Q, C and Z. */
export function outlines(data: string): Point[][] {
  const out: Point[][] = [];
  const parts = data.match(/[MLQCZ]|-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) || [];
  let line: Point[] = [];
  let command = '';
  let i = 0;
  const number = () => Number(parts[i++]);
  const close = () => {
    const first = line[0];
    const last = line[line.length - 1];
    if (line.length > 1 && Math.abs(first.x - last.x) < 1e-6 && Math.abs(first.y - last.y) < 1e-6) line.pop();
    if (line.length > 2) out.push(line);
    line = [];
  };
  while (i < parts.length) {
    if (/[a-z]/i.test(parts[i].charAt(0))) {
      command = parts[i++].toUpperCase();
      if (command === 'Z') {
        close();
        continue;
      }
      if (command === 'M') close();
    }
    const from = line[line.length - 1];
    if (command === 'M' || command === 'L') {
      line.push({ x: number(), y: number() });
      if (command === 'M') command = 'L';
    } else if (command === 'Q' || command === 'C') {
      const c1 = { x: number(), y: number() };
      const c2 = command === 'C' ? { x: number(), y: number() } : c1;
      const to = { x: number(), y: number() };
      if (!from) continue;
      const reach = Math.hypot(c1.x - from.x, c1.y - from.y) + Math.hypot(c2.x - c1.x, c2.y - c1.y) + Math.hypot(to.x - c2.x, to.y - c2.y);
      const steps = Math.min(24, Math.max(3, Math.ceil(Math.sqrt(reach) * 0.9)));
      for (let k = 1; k <= steps; k++) {
        const t = k / steps;
        const u = 1 - t;
        if (command === 'Q') line.push({ x: u * u * from.x + 2 * u * t * c1.x + t * t * to.x, y: u * u * from.y + 2 * u * t * c1.y + t * t * to.y });
        else line.push({ x: u * u * u * from.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * to.x, y: u * u * u * from.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * to.y });
      }
    } else i++; // not something this reads
  }
  close();
  return out;
}

const area = (points: Point[]) => {
  let sum = 0;
  points.forEach((p, i) => {
    const q = points[(i + 1) % points.length];
    sum += p.x * q.y - q.x * p.y;
  });
  return sum / 2;
};

/**
 * What `shapes` pass over when pushed by (dx, dy), not counting where they start. Every piece runs the same way round,
 * so with the nonzero rule they add up to one solid area however they overlap.
 */
export function sweep(shapes: Point[][], dx: number, dy: number): Point[][] {
  const pieces: Point[][] = [];
  if (Math.hypot(dx, dy) < 1e-6) return pieces;
  for (const shape of shapes) {
    const n = shape.length;
    // Which side of the push each edge faces. Edges in a row that face the same way sweep out one piece together.
    const side = shape.map((p, i) => {
      const q = shape[(i + 1) % n];
      const cross = (q.x - p.x) * dy - (q.y - p.y) * dx;
      return Math.abs(cross) < 1e-9 ? 0 : cross > 0 ? 1 : -1;
    });
    const start = side.findIndex((s, i) => s !== 0 && s !== side[(i + n - 1) % n]);
    if (start < 0) continue; // flat along the push
    for (let k = 0; k < n; ) {
      const facing = side[(start + k) % n];
      const run: Point[] = [shape[(start + k) % n]];
      while (k < n && side[(start + k) % n] === facing) {
        k++;
        run.push(shape[(start + k) % n]);
      }
      if (facing === 0) continue;
      const piece = run.concat(run.map((p) => ({ x: p.x + dx, y: p.y + dy })).reverse());
      pieces.push(area(piece) < 0 ? piece.reverse() : piece);
    }
  }
  return pieces;
}

const r2 = (n: number) => Math.round(n * 100) / 100 + 0;

/** Closed outlines as path data, moved by (-left, -top). */
export const toPath = (shapes: Point[][], left = 0, top = 0): string => shapes.map((s) => `M ${s.map((p) => `${r2(p.x - left)} ${r2(p.y - top)}`).join(' L ')} Z`).join(' ');

export function boundsOf(shapes: Point[][]): { left: number; top: number; width: number; height: number } {
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const shape of shapes) {
    for (const p of shape) {
      left = Math.min(left, p.x);
      top = Math.min(top, p.y);
      right = Math.max(right, p.x);
      bottom = Math.max(bottom, p.y);
    }
  }
  return left <= right ? { left, top, width: right - left, height: bottom - top } : { left: 0, top: 0, width: 0, height: 0 };
}

/** Where the fading starts and ends: from the middle of the shape to the far end of the shadow. */
export function fadeLine(shapes: Point[][], dx: number, dy: number): { from: Point; to: Point } {
  const long = Math.hypot(dx, dy) || 1;
  const ux = dx / long;
  const uy = dy / long;
  const box = boundsOf(shapes);
  const mid = { x: box.left + box.width / 2, y: box.top + box.height / 2 };
  let far = 0;
  for (const shape of shapes) for (const p of shape) far = Math.max(far, (p.x - mid.x) * ux + (p.y - mid.y) * uy);
  return { from: mid, to: { x: mid.x + ux * (far + long), y: mid.y + uy * (far + long) } };
}

/** Stored settings, checked and held inside the ranges the panel offers. */
export function cleanLong(value: unknown): LongSettings {
  const base = DEFAULT_LONG;
  if (!value || typeof value !== 'object') return base;
  const v = value as Partial<LongSettings>;
  const n = (raw: unknown, lo: number, hi: number, fallback: number) => (typeof raw === 'number' && isFinite(raw) ? Math.round(Math.min(hi, Math.max(lo, raw))) : fallback);
  return {
    length: n(v.length, 4, MAX_LENGTH, base.length),
    angle: n(v.angle, 0, 359, base.angle),
    color: typeof v.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(v.color) ? v.color.toUpperCase() : base.color,
    opacity: n(v.opacity, 1, 100, base.opacity),
    fade: typeof v.fade === 'boolean' ? v.fade : base.fade,
  };
}

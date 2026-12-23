// Works out which colours a drawing has at a point, so tests can compare edges without a browser.
import { markBounds, type Mark } from '../lib/patterns/marks';

type Flat = Array<{ pts: number[]; closed: boolean }>;
const cache = new WeakMap<Mark, Flat>();

function flatten(m: Mark): Flat {
  const old = cache.get(m);
  if (old) return old;
  const out: Flat = [];
  if (m.t === 'circle') {
    const pts: number[] = [];
    for (let i = 0; i < 96; i++) pts.push(m.cx + m.r * Math.cos((i * Math.PI) / 48), m.cy + m.r * Math.sin((i * Math.PI) / 48));
    out.push({ pts, closed: true });
  } else {
    let at = 0;
    let now: { pts: number[]; closed: boolean } = { pts: [], closed: false };
    for (const op of m.ops) {
      if (op === 'M') {
        now = { pts: [m.xy[at], m.xy[at + 1]], closed: false };
        out.push(now);
        at += 2;
      } else if (op === 'L') {
        now.pts.push(m.xy[at], m.xy[at + 1]);
        at += 2;
      } else if (op === 'C') {
        const x0 = now.pts[now.pts.length - 2];
        const y0 = now.pts[now.pts.length - 1];
        for (let k = 1; k <= 12; k++) {
          const t = k / 12;
          const s = 1 - t;
          const mix = (a: number, b: number, c: number, d: number) => s * s * s * a + 3 * s * s * t * b + 3 * s * t * t * c + t * t * t * d;
          now.pts.push(mix(x0, m.xy[at], m.xy[at + 2], m.xy[at + 4]), mix(y0, m.xy[at + 1], m.xy[at + 3], m.xy[at + 5]));
        }
        at += 6;
      } else now.closed = true;
    }
  }
  cache.set(m, out);
  return out;
}

function covers(m: Mark, x: number, y: number): { fill: boolean; stroke: boolean } {
  let turns = 0;
  let near = Infinity;
  for (const { pts, closed } of flatten(m)) {
    const n = pts.length;
    for (let i = 0; i < n; i += 2) {
      const last = i + 2 >= n;
      const j = last ? 0 : i + 2;
      const [ax, ay, bx, by] = [pts[i], pts[i + 1], pts[j], pts[j + 1]];
      if (ay <= y !== by <= y) {
        const cross = (bx - ax) * (y - ay) - (x - ax) * (by - ay);
        if (by > ay && cross > 0) turns++;
        if (by < ay && cross < 0) turns--;
      }
      if (last && !closed) continue;
      const len = (bx - ax) ** 2 + (by - ay) ** 2;
      const raw = len === 0 ? 0 : ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / len;
      // Past a flat end of an open line there is no paint.
      if (m.cap === 'butt' && !closed && ((i === 0 && raw < 0) || (i + 4 >= n && raw > 1))) continue;
      const t = Math.min(1, Math.max(0, raw));
      near = Math.min(near, Math.sqrt((x - ax - t * (bx - ax)) ** 2 + (y - ay - t * (by - ay)) ** 2));
    }
  }
  return { fill: m.fill !== null && turns !== 0, stroke: m.stroke !== null && near <= m.sw / 2 };
}

/** The colour roles that show at a point, from the last solid one up. See-through ones keep what is under them. */
export function paintAt(marks: ReadonlyArray<Mark>, x: number, y: number): string {
  let seen = ['0'];
  for (const m of marks) {
    const b = markBounds(m);
    if (x < b.x0 || x > b.x1 || y < b.y0 || y > b.y1) continue;
    const hit = covers(m, x, y);
    for (const role of [hit.fill ? m.fill : null, hit.stroke ? m.stroke : null]) {
      if (role === null) continue;
      if (m.alpha < 1) seen.push(`${role}:${m.alpha}`);
      else seen = [`${role}`];
    }
  }
  return seen.sort().join('+');
}

// How far apart two colours look. CIE Lab for a D65 white and the CIEDE2000 difference, from their published formulas.
import type { RGB } from '@ofp/shared';

export interface Lab {
  L: number;
  a: number;
  b: number;
}

const linear = (v: number) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
const EPS = 216 / 24389;
const KAPPA = 24389 / 27;
const pivot = (t: number) => (t > EPS ? Math.pow(t, 1 / 3) : (KAPPA * t + 16) / 116);

export function rgbToLab(c: RGB): Lab {
  const r = linear(c.r);
  const g = linear(c.g);
  const b = linear(c.b);
  // Dividing by the matrix's own white keeps greys at exactly a = b = 0.
  const x = pivot((0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047);
  const y = pivot(0.2126729 * r + 0.7151522 * g + 0.072175 * b);
  const z = pivot((0.0193339 * r + 0.119192 * g + 0.9503041 * b) / 1.08883);
  return { L: 116 * y - 16, a: 500 * (x - y), b: 200 * (y - z) };
}

const RAD = Math.PI / 180;
const POW25 = Math.pow(25, 7);
const cosDeg = (d: number) => Math.cos(d * RAD);
const sinDeg = (d: number) => Math.sin(d * RAD);

/** CIEDE2000. About 1 is the smallest difference a trained eye sees side by side; under 5 is easy to miss in a design. */
export function deltaE2000(p: Lab, q: Lab): number {
  const c1 = Math.sqrt(p.a * p.a + p.b * p.b);
  const c2 = Math.sqrt(q.a * q.a + q.b * q.b);
  const mean7 = Math.pow((c1 + c2) / 2, 7);
  const g = 0.5 * (1 - Math.sqrt(mean7 / (mean7 + POW25)));
  const a1 = p.a * (1 + g);
  const a2 = q.a * (1 + g);
  const C1 = Math.sqrt(a1 * a1 + p.b * p.b);
  const C2 = Math.sqrt(a2 * a2 + q.b * q.b);
  const hue = (a: number, b: number) => {
    if (a === 0 && b === 0) return 0;
    const h = Math.atan2(b, a) / RAD;
    return h < 0 ? h + 360 : h;
  };
  const h1 = hue(a1, p.b);
  const h2 = hue(a2, q.b);
  const grey = C1 * C2 === 0;
  let dh = grey ? 0 : h2 - h1;
  if (dh > 180) dh -= 360;
  else if (dh < -180) dh += 360;
  const dL = q.L - p.L;
  const dC = C2 - C1;
  const dH = 2 * Math.sqrt(C1 * C2) * sinDeg(dh / 2);
  const Lm = (p.L + q.L) / 2;
  const Cm = (C1 + C2) / 2;
  let hm = h1 + h2;
  if (!grey) {
    if (Math.abs(h1 - h2) <= 180) hm = (h1 + h2) / 2;
    else hm = h1 + h2 < 360 ? (h1 + h2 + 360) / 2 : (h1 + h2 - 360) / 2;
  }
  const T = 1 - 0.17 * cosDeg(hm - 30) + 0.24 * cosDeg(2 * hm) + 0.32 * cosDeg(3 * hm + 6) - 0.2 * cosDeg(4 * hm - 63);
  const turn = 30 * Math.exp(-Math.pow((hm - 275) / 25, 2));
  const Cm7 = Math.pow(Cm, 7);
  const Rc = 2 * Math.sqrt(Cm7 / (Cm7 + POW25));
  const Sl = 1 + (0.015 * Math.pow(Lm - 50, 2)) / Math.sqrt(20 + Math.pow(Lm - 50, 2));
  const Sc = 1 + 0.045 * Cm;
  const Sh = 1 + 0.015 * Cm * T;
  const Rt = -sinDeg(2 * turn) * Rc;
  return Math.sqrt(Math.pow(dL / Sl, 2) + Math.pow(dC / Sc, 2) + Math.pow(dH / Sh, 2) + Rt * (dC / Sc) * (dH / Sh));
}

export function colourDistance(a: RGB, b: RGB): number {
  return deltaE2000(rgbToLab(a), rgbToLab(b));
}

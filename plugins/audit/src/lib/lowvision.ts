// Low-vision simulations over raw pixels: blur, faded contrast, cataract, glare and lost parts of the field.
// Everything works in linear light, where blur and stray light add up the way they do in an eye.
// They are illustrations of a condition, not a model of one person's sight, and the panel says so.
import { linearToSrgb, srgbToLinear, type LowSim } from './vision';

export interface LowOptions {
  /** 0 to 1. */
  strength: number;
  /** Image pixels per pixel of the design, so a blur of 4 px is the same blur on a thumbnail and on a full export. */
  scale: number;
  /** Where the person looks, 0 to 1 across and down. */
  gaze: { x: number; y: number };
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

/** 0 below `a`, 1 above `b`, smooth between. */
export function smoothstep(a: number, b: number, v: number): number {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
}

/** The blur of the low-acuity view in design pixels, as a standard deviation. */
export function blurSize(strength: number): number {
  return lerp(0.5, 8, clamp01(strength));
}

/** Three box widths whose passes come close to a Gaussian of the given standard deviation. */
export function boxSizes(sigma: number): number[] {
  const ideal = Math.sqrt((12 * sigma * sigma) / 3 + 1);
  let low = Math.floor(ideal);
  if (low % 2 === 0) low--;
  low = Math.max(1, low);
  const m = Math.round((12 * sigma * sigma - 3 * low * low - 12 * low - 9) / (-4 * low - 4));
  return [0, 1, 2].map((i) => (i < m ? low : low + 2));
}

/** One box blur of a plane along rows (`step` 1) or columns (`step` = width). Edges repeat the last pixel. */
function boxPass(src: Float32Array, out: Float32Array, lines: number, length: number, lineStep: number, step: number, size: number): void {
  const r = (size - 1) / 2;
  if (r <= 0) {
    out.set(src);
    return;
  }
  const k = 1 / size;
  for (let line = 0; line < lines; line++) {
    const start = line * lineStep;
    const end = start + (length - 1) * step;
    const first = src[start];
    const last = src[end];
    let sum = first * (r + 1);
    for (let i = 0; i < r; i++) sum += i < length ? src[start + i * step] : last;
    for (let i = 0; i < length; i++) {
      sum += (i + r < length ? src[start + (i + r) * step] : last) - (i - r - 1 >= 0 ? src[start + (i - r - 1) * step] : first);
      out[start + i * step] = sum * k;
    }
  }
}

/** Blur four planes in place. Yields after each plane so a long image does not freeze the panel. */
function* blurPlanes(planes: Float32Array[], width: number, height: number, sigma: number): Generator<number> {
  if (sigma < 0.3) return;
  const spare = new Float32Array(width * height);
  const sizes = boxSizes(sigma);
  for (let p = 0; p < planes.length; p++) {
    for (const size of sizes) {
      boxPass(planes[p], spare, height, width, width, 1, size);
      boxPass(spare, planes[p], width, height, 1, width, size);
    }
    yield (p + 1) / planes.length;
  }
}

interface Spot {
  x: number;
  y: number;
  r: number;
}

const scattered: Record<number, Spot[]> = {};

/** Repeatable scatter, so the same patches come back on the thumbnail, the preview and the placed copy. */
function scatter(count: number): Spot[] {
  const known = scattered[count];
  if (known) return known;
  const out: Spot[] = [];
  let seed = 7;
  const next = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  for (let i = 0; i < count; i++) out.push({ x: next(), y: next(), r: lerp(0.025, 0.075, next()) });
  scattered[count] = out;
  return out;
}

/** How much of the picture is lost at a point, 0 to 1, for the simulations that lose part of the field. */
export function fieldLoss(id: LowSim, strength: number, x: number, y: number, width: number, height: number, gaze: { x: number; y: number }): number {
  const size = Math.sqrt(width * height);
  const dx = x - gaze.x * width;
  const dy = y - gaze.y * height;
  const s = clamp01(strength);
  if (id === 'tunnel') {
    const open = lerp(0.62, 0.14, s) * size;
    return 0.96 * smoothstep(open * 0.75, open * 1.35, Math.sqrt(dx * dx + dy * dy));
  }
  if (id === 'central') {
    const lost = lerp(0.07, 0.3, s) * size;
    return 0.94 * (1 - smoothstep(lost * 0.55, lost * 1.1, Math.sqrt(dx * dx + dy * dy)));
  }
  if (id === 'halffield') {
    const edge = 0.04 * size;
    return lerp(0.5, 0.97, s) * smoothstep(-edge, edge, dx);
  }
  if (id === 'patchy') {
    let keep = 1;
    for (const spot of scatter(Math.round(lerp(8, 34, s)))) {
      const px = x - spot.x * width;
      const py = y - spot.y * height;
      const r = spot.r * size;
      const d = Math.sqrt(px * px + py * py);
      if (d < r * 1.2) keep *= 1 - 0.85 * (1 - smoothstep(r * 0.4, r * 1.2, d));
    }
    return 1 - keep;
  }
  return 0;
}

/**
 * Simulate a whole RGBA image into `out`. A generator: each step yields progress from 0 to 1, so the caller can let the
 * panel draw in between. Run it to the end; `out` is only complete then.
 */
export function* simulateLow(src: ArrayLike<number>, out: Uint8ClampedArray | Uint8Array, width: number, height: number, id: LowSim, options: LowOptions): Generator<number> {
  const total = width * height;
  const s = clamp01(options.strength);
  const lin = new Float32Array(256);
  for (let i = 0; i < 256; i++) lin[i] = srgbToLinear(i / 255);

  // Colour is multiplied by alpha before any blur, so see-through corners do not bleed black into the picture.
  const r = new Float32Array(total);
  const g = new Float32Array(total);
  const b = new Float32Array(total);
  const a = new Float32Array(total);
  let mr = 0;
  let mg = 0;
  let mb = 0;
  let ma = 0;
  for (let i = 0, p = 0; i < total; i++, p += 4) {
    const alpha = src[p + 3] / 255;
    a[i] = alpha;
    r[i] = lin[src[p]] * alpha;
    g[i] = lin[src[p + 1]] * alpha;
    b[i] = lin[src[p + 2]] * alpha;
    mr += r[i];
    mg += g[i];
    mb += b[i];
    ma += alpha;
  }
  yield 0.1;

  const share = id === 'glare' ? 0.7 : 0.6;
  if (id === 'blur' || id === 'cataract' || id === 'patchy') {
    const sigma = (id === 'blur' ? blurSize(s) : id === 'cataract' ? lerp(0.5, 3, s) : lerp(0.2, 1, s)) * options.scale;
    for (const part of blurPlanes([r, g, b, a], width, height, sigma)) yield 0.1 + share * part;
  }
  // Glare keeps the picture sharp and lays a wide blur of its bright parts over it.
  let halo: Float32Array | null = null;
  if (id === 'glare') {
    halo = new Float32Array(total);
    for (let i = 0; i < total; i++) halo[i] = Math.pow(0.2126 * r[i] + 0.7152 * g[i] + 0.0722 * b[i], 1.5);
    for (const part of blurPlanes([halo], width, height, 0.03 * Math.sqrt(total))) yield 0.1 + share * part;
  }

  const meanR = ma > 0 ? mr / ma : 0;
  const meanG = ma > 0 ? mg / ma : 0;
  const meanB = ma > 0 ? mb / ma : 0;
  const ENC = 4096;
  const enc = new Uint8Array(ENC + 1);
  for (let i = 0; i <= ENC; i++) enc[i] = Math.round(linearToSrgb(i / ENC) * 255);
  const byte = (v: number) => enc[v <= 0 ? 0 : v >= 1 ? ENC : (v * ENC + 0.5) | 0];
  const lossy = id === 'tunnel' || id === 'central' || id === 'halffield' || id === 'patchy';
  // Lost areas are not pure black: the centre fills in grey, the edges fall away dark.
  const dark = id === 'central' ? 0.1 : id === 'patchy' ? 0.02 : 0.01;
  // Blending happens on what the eye reads as lightness, so half a loss looks like half.
  const fade = (v: number, k: number) => {
    const m = lerp(Math.sqrt(v), Math.sqrt(dark), k);
    return m * m;
  };

  const rowsPerStep = Math.max(1, Math.floor(262144 / width));
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const alpha = a[i];
      let vr = alpha > 0 ? r[i] / alpha : 0;
      let vg = alpha > 0 ? g[i] / alpha : 0;
      let vb = alpha > 0 ? b[i] / alpha : 0;
      if (id === 'lowcontrast') {
        const k = 0.9 * s;
        vr = lerp(vr, meanR, k);
        vg = lerp(vg, meanG, k);
        vb = lerp(vb, meanB, k);
      } else if (id === 'cataract') {
        // A milky veil first, then the brown-yellow of an aged lens.
        const veil = 0.4 * s;
        vr = lerp(vr, 0.75, veil) * lerp(1, 0.95, s);
        vg = lerp(vg, 0.7, veil) * lerp(1, 0.82, s);
        vb = lerp(vb, 0.5, veil) * lerp(1, 0.48, s);
      } else if (halo) {
        const spill = clamp01(1.1 * s * halo[i]);
        vr += (1 - vr) * spill;
        vg += (1 - vg) * spill;
        vb += (1 - vb) * spill;
      }
      if (lossy) {
        const lost = fieldLoss(id, s, x + 0.5, y + 0.5, width, height, options.gaze);
        if (lost > 0) {
          vr = fade(vr, lost);
          vg = fade(vg, lost);
          vb = fade(vb, lost);
        }
      }
      const p = i * 4;
      out[p] = byte(vr);
      out[p + 1] = byte(vg);
      out[p + 2] = byte(vb);
      out[p + 3] = Math.round(alpha * 255);
    }
    if (y % rowsPerStep === rowsPerStep - 1) yield 0.7 + (0.3 * (y + 1)) / height;
  }
  yield 1;
}

// Vision simulation over raw pixels, plus the sizing and placing sums around it. No DOM and no Figma here.
// Full dichromacy uses the matrices behind simulateVision in @ofp/shared: they are read out of it rather than copied,
// so this fast path can never drift from the single-colour version. Partial forms use the table published by
// Machado, Oliveira and Fernandes (2009). Low vision (blur, glare, lost field) lives in lowvision.ts.
import { simulateVision, type RGB, type VisionType } from '@ofp/shared';

export type ColourSim = VisionType | 'protanomaly' | 'deuteranomaly' | 'tritanomaly' | 'achromatomaly';
export type LowSim = 'blur' | 'lowcontrast' | 'cataract' | 'glare' | 'tunnel' | 'central' | 'patchy' | 'halffield';
export type SimId = ColourSim | LowSim;

export interface SimInfo {
  value: SimId;
  /** Short label for a tile. */
  short: string;
  name: string;
  note: string;
  group: 'colour' | 'low';
  /** Strength in percent to start from, or null when the condition is all or nothing. */
  strength: number | null;
  /** The loss sits around the point the person looks at, which can be moved. */
  gaze?: boolean;
}

export const SIMULATIONS: ReadonlyArray<SimInfo> = [
  { value: 'protanopia', short: 'Protan', name: 'Protanopia', group: 'colour', strength: null, note: 'No working red cones. Reds turn dark, and red, orange and green drift together.' },
  { value: 'deuteranopia', short: 'Deutan', name: 'Deuteranopia', group: 'colour', strength: null, note: 'No working green cones. Red and green are hard to tell apart.' },
  { value: 'tritanopia', short: 'Tritan', name: 'Tritanopia', group: 'colour', strength: null, note: 'No working blue cones. Blue and green drift together, and so do yellow and pink.' },
  { value: 'achromatopsia', short: 'Mono', name: 'Achromatopsia', group: 'colour', strength: null, note: 'No colour vision at all. Only lightness is left.' },
  { value: 'protanomaly', short: 'Protan mild', name: 'Protanomaly', group: 'colour', strength: 60, note: 'Red cones respond to the wrong light. Reds look weaker and closer to green.' },
  { value: 'deuteranomaly', short: 'Deutan mild', name: 'Deuteranomaly', group: 'colour', strength: 60, note: 'Green cones respond to the wrong light. The most common form of all.' },
  { value: 'tritanomaly', short: 'Tritan mild', name: 'Tritanomaly', group: 'colour', strength: 60, note: 'Blue cones respond weakly. Blue and green, and yellow and pink, move closer.' },
  { value: 'achromatomaly', short: 'Mono mild', name: 'Achromatomaly', group: 'colour', strength: 60, note: 'Most colour is lost. There is no published table for it, so this fades towards grey.' },
  { value: 'blur', short: 'Blur', name: 'Low acuity', group: 'low', strength: 40, note: 'Fine detail is lost. Thin type and small icons go first.' },
  { value: 'lowcontrast', short: 'Contrast', name: 'Low contrast', group: 'low', strength: 60, note: 'Light greys and hairlines sink into the background.' },
  { value: 'cataract', short: 'Cataract', name: 'Cataract', group: 'low', strength: 60, note: 'A cloudy, yellowed lens: softer, warmer and washed out.' },
  { value: 'glare', short: 'Glare', name: 'Glare', group: 'low', strength: 60, note: 'Bright areas spill over the text beside them.' },
  { value: 'tunnel', short: 'Tunnel', name: 'Tunnel vision', group: 'low', strength: 60, gaze: true, note: 'Late glaucoma. Only the middle of the view is left. Click the picture to look elsewhere.' },
  { value: 'central', short: 'Central loss', name: 'Central loss', group: 'low', strength: 60, gaze: true, note: 'Macular degeneration. Whatever is looked at is what goes missing. Click to look elsewhere.' },
  { value: 'patchy', short: 'Patches', name: 'Patchy loss', group: 'low', strength: 60, note: 'Diabetic retinopathy. Scattered dark patches over the whole view.' },
  { value: 'halffield', short: 'Half field', name: 'Half field', group: 'low', strength: 80, gaze: true, note: 'One side of the view is gone, often after a stroke. Click to look elsewhere.' },
];

/** The kinds of colour vision, full forms first. */
export const COLOUR_SIMS = SIMULATIONS.filter((s) => s.group === 'colour') as ReadonlyArray<SimInfo & { value: ColourSim }>;
export const LOW_SIMS = SIMULATIONS.filter((s) => s.group === 'low') as ReadonlyArray<SimInfo & { value: LowSim }>;

export function simInfo(id: SimId): SimInfo {
  return SIMULATIONS.find((s) => s.value === id) as SimInfo;
}

export const isColourSim = (id: SimId): id is ColourSim => simInfo(id).group === 'colour';

/** Strengths the person has set, in percent. Anything missing or out of range takes the simulation's own start value. */
export function strengthOf(id: SimId, saved: Partial<Record<SimId, number>> | null | undefined): number {
  const info = simInfo(id);
  if (info.strength === null) return 100;
  const v = saved ? saved[id] : undefined;
  return typeof v === 'number' && v >= 5 && v <= 100 ? v : info.strength;
}

/** "Deuteranomaly, 60%" for a caption on the canvas. */
export function simLabel(id: SimId, strength: number): string {
  const info = simInfo(id);
  return info.strength === null ? info.name : `${info.name}, ${Math.round(strength)}%`;
}

// sRGB transfer functions (IEC 61966-2-1).
export const srgbToLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
export const linearToSrgb = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055);

const matrices: Partial<Record<VisionType, number[]>> = {};

/**
 * The 3 x 3 linear-RGB matrix of a full deficiency, row by row.
 * simulateVision is linear between its gamma steps, so three probes around a mid grey give its columns exactly.
 * Mid grey keeps every probe inside 0 to 1, where simulateVision does not clamp.
 */
export function visionMatrix(type: VisionType): number[] {
  const cached = matrices[type];
  if (cached) return cached;
  const BASE = 0.4;
  const STEP = 0.2;
  const probe = (r: number, g: number, b: number): number[] => {
    const out = simulateVision({ r: linearToSrgb(r), g: linearToSrgb(g), b: linearToSrgb(b) }, type);
    return [srgbToLinear(out.r), srgbToLinear(out.g), srgbToLinear(out.b)];
  };
  const base = probe(BASE, BASE, BASE);
  const cols = [probe(BASE + STEP, BASE, BASE), probe(BASE, BASE + STEP, BASE), probe(BASE, BASE, BASE + STEP)];
  const m: number[] = [];
  for (let row = 0; row < 3; row++) for (let col = 0; col < 3; col++) m.push((cols[col][row] - base[row]) / STEP);
  matrices[type] = m;
  return m;
}

// Brettel, Vienot and Mollon (1997) project tritan vision onto two half planes that meet along the greys.
// The shared matrix is the half on the red and yellow side; this is the other half and the plane between them.
const TRITAN_SECOND = [0.93678, 0.18979, -0.12657, 0.06154, 0.81526, 0.1232, -0.37562, 1.12767, 0.24796];
const TRITAN_SIDE = [0.03901, -0.02788, -0.01113];

type Partials = 'protanomaly' | 'deuteranomaly' | 'tritanomaly';

// Machado, Oliveira and Fernandes 2009, table of linear-RGB matrices for severity 0.1 to 1.0. Severity 0 is no change.
const MACHADO: Record<Partials, ReadonlyArray<ReadonlyArray<number>>> = {
  protanomaly: [
    [0.856167, 0.182038, -0.038205, 0.029342, 0.955115, 0.015544, -0.00288, -0.001563, 1.004443],
    [0.734766, 0.334872, -0.069637, 0.05184, 0.919198, 0.028963, -0.004928, -0.004209, 1.009137],
    [0.630323, 0.465641, -0.095964, 0.069181, 0.890046, 0.040773, -0.006308, -0.007724, 1.014032],
    [0.539009, 0.579343, -0.118352, 0.082546, 0.866121, 0.051332, -0.007136, -0.011959, 1.019095],
    [0.458064, 0.679578, -0.137642, 0.092785, 0.846313, 0.060902, -0.007494, -0.016807, 1.024301],
    [0.38545, 0.769005, -0.154455, 0.100526, 0.829802, 0.069673, -0.007442, -0.02219, 1.029632],
    [0.319627, 0.849633, -0.169261, 0.106241, 0.815969, 0.07779, -0.007025, -0.028051, 1.035076],
    [0.259411, 0.923008, -0.18242, 0.110296, 0.80434, 0.085364, -0.006276, -0.034346, 1.040622],
    [0.203876, 0.990338, -0.194214, 0.112975, 0.794542, 0.092483, -0.005222, -0.041043, 1.046265],
    [0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998],
  ],
  deuteranomaly: [
    [0.866435, 0.177704, -0.044139, 0.049567, 0.939063, 0.01137, -0.003453, 0.007233, 0.99622],
    [0.760729, 0.319078, -0.079807, 0.090568, 0.889315, 0.020117, -0.006027, 0.013325, 0.992702],
    [0.675425, 0.43385, -0.109275, 0.125303, 0.847755, 0.026942, -0.00795, 0.018572, 0.989378],
    [0.605511, 0.52856, -0.134071, 0.155318, 0.812366, 0.032316, -0.009376, 0.023176, 0.9862],
    [0.547494, 0.607765, -0.155259, 0.181692, 0.781742, 0.036566, -0.01041, 0.027275, 0.983136],
    [0.498864, 0.674741, -0.173604, 0.205199, 0.754872, 0.039929, -0.011131, 0.030969, 0.980162],
    [0.457771, 0.731899, -0.18967, 0.226409, 0.731012, 0.042579, -0.011595, 0.034333, 0.977261],
    [0.422823, 0.781057, -0.203881, 0.245752, 0.709602, 0.044646, -0.011843, 0.037423, 0.974421],
    [0.392952, 0.82361, -0.216562, 0.263559, 0.69021, 0.046232, -0.01191, 0.040281, 0.97163],
    [0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.01182, 0.04294, 0.968881],
  ],
  tritanomaly: [
    [0.92667, 0.092514, -0.019184, 0.021191, 0.964503, 0.014306, 0.008437, 0.054813, 0.93675],
    [0.89572, 0.13333, -0.02905, 0.029997, 0.9454, 0.024603, 0.013027, 0.104707, 0.882266],
    [0.905871, 0.127791, -0.033662, 0.026856, 0.941251, 0.031893, 0.01341, 0.148296, 0.838294],
    [0.948035, 0.08949, -0.037526, 0.014364, 0.946792, 0.038844, 0.010853, 0.193991, 0.795156],
    [1.017277, 0.027029, -0.044306, -0.006113, 0.958479, 0.047634, 0.006379, 0.248708, 0.744913],
    [1.104996, -0.046633, -0.058363, -0.032137, 0.971635, 0.060503, 0.001336, 0.317922, 0.680742],
    [1.193214, -0.109812, -0.083402, -0.058496, 0.97941, 0.079086, -0.002346, 0.403492, 0.598854],
    [1.257728, -0.139648, -0.118081, -0.078003, 0.975409, 0.102594, -0.003316, 0.501214, 0.502102],
    [1.278864, -0.125333, -0.153531, -0.084748, 0.957674, 0.127074, -0.000989, 0.601151, 0.399838],
    [1.255528, -0.076749, -0.178779, -0.078411, 0.930809, 0.147602, 0.004733, 0.691367, 0.3039],
  ],
};

const IDENTITY = [1, 0, 0, 0, 1, 0, 0, 0, 1];
const mix = (a: ReadonlyArray<number>, b: ReadonlyArray<number>, k: number) => a.map((v, i) => v + (b[i] - v) * k);

/** The matrix of any kind of colour vision. `strength` is 0 to 1 and only counts for the partial forms. */
export function simMatrix(type: ColourSim, strength = 1): number[] {
  const s = Math.min(1, Math.max(0, strength));
  if (type === 'achromatomaly') return mix(IDENTITY, visionMatrix('achromatopsia'), s);
  if (type !== 'protanomaly' && type !== 'deuteranomaly' && type !== 'tritanomaly') return visionMatrix(type);
  // Between two published severities the authors interpolate, so this does too.
  const at = s * 10;
  const low = Math.floor(at);
  const table = MACHADO[type];
  const from = low === 0 ? IDENTITY : table[low - 1];
  return low >= 10 ? table[9].slice() : mix(from, table[low], at - low);
}

const LUT_SIZE = 16384;
let toLinear: Float32Array | null = null;
let toSrgb: Uint8Array | null = null;

function tables(): { lin: Float32Array; enc: Uint8Array } {
  if (!toLinear || !toSrgb) {
    toLinear = new Float32Array(256);
    for (let i = 0; i < 256; i++) toLinear[i] = srgbToLinear(i / 255);
    toSrgb = new Uint8Array(LUT_SIZE + 1);
    for (let i = 0; i <= LUT_SIZE; i++) toSrgb[i] = Math.round(linearToSrgb(i / LUT_SIZE) * 255);
  }
  return { lin: toLinear, enc: toSrgb };
}

/**
 * Simulate pixels `from` (inclusive) to `to` (exclusive) of an RGBA buffer into `out`. Alpha is copied.
 * `src` and `out` may be the same buffer. Call it in slices to keep the UI thread free.
 */
export function simulatePixels(src: ArrayLike<number>, out: Uint8ClampedArray | Uint8Array, type: ColourSim, from: number, to: number, strength = 1): void {
  const one = simMatrix(type, strength);
  const two = type === 'tritanopia' ? TRITAN_SECOND : null;
  const [s0, s1, s2] = TRITAN_SIDE;
  const { lin, enc } = tables();
  const end = Math.min(to, Math.floor(src.length / 4)) * 4;
  for (let i = Math.max(0, from) * 4; i < end; i += 4) {
    const r = lin[src[i]];
    const g = lin[src[i + 1]];
    const b = lin[src[i + 2]];
    const m = two !== null && s0 * r + s1 * g + s2 * b < 0 ? two : one;
    const nr = m[0] * r + m[1] * g + m[2] * b;
    const ng = m[3] * r + m[4] * g + m[5] * b;
    const nb = m[6] * r + m[7] * g + m[8] * b;
    out[i] = enc[nr <= 0 ? 0 : nr >= 1 ? LUT_SIZE : (nr * LUT_SIZE + 0.5) | 0];
    out[i + 1] = enc[ng <= 0 ? 0 : ng >= 1 ? LUT_SIZE : (ng * LUT_SIZE + 0.5) | 0];
    out[i + 2] = enc[nb <= 0 ? 0 : nb >= 1 ? LUT_SIZE : (nb * LUT_SIZE + 0.5) | 0];
    out[i + 3] = src[i + 3];
  }
}

/** One colour through the same fast path, for tests and swatches. Channels 0 to 1. */
export function simulateColor(c: RGB, type: ColourSim, strength = 1): RGB {
  const px = new Uint8ClampedArray([Math.round(c.r * 255), Math.round(c.g * 255), Math.round(c.b * 255), 255]);
  simulatePixels(px, px, type, 0, 1, strength);
  return { r: px[0] / 255, g: px[1] / 255, b: px[2] / 255 };
}

/** Pixel ranges that cover `total` pixels in slices of at most `size`. */
export function slices(total: number, size: number): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  const step = Math.max(1, Math.floor(size));
  for (let from = 0; from < total; from += step) out.push([from, Math.min(total, from + step)]);
  return out;
}

export const MAX_SIDE = 2048;

export interface ExportFit {
  scale: number;
  /** Pixel size of the exported image. Neither side passes the cap. */
  width: number;
  height: number;
}

/** The export size for a layer: `baseScale` when it fits, less when a side would pass `maxSide`. */
export function fitExport(width: number, height: number, maxSide = MAX_SIDE, baseScale = 2): ExportFit {
  const w = Math.max(1, width);
  const h = Math.max(1, height);
  const scale = Math.min(baseScale, maxSide / w, maxSide / h);
  const pxW = Math.max(1, Math.min(maxSide, Math.floor(w * scale)));
  const pxH = Math.max(1, Math.min(maxSide, Math.round((h * pxW) / w)));
  return { scale: pxW / w, width: pxW, height: pxH };
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

// Two rects collide when they overlap, or sit side by side with less than `gap` between them.
const collides = (a: Rect, b: Rect, gap: number) => a.x < b.x + b.width + gap && b.x < a.x + a.width + gap && a.y < b.y + b.height && b.y < a.y + a.height;

/**
 * Where a strip of the given size can sit to the right of `origin` without covering anything.
 * Starts one gap right of the origin and hops past whatever is in the way.
 */
export function freeSpotRight(origin: Rect, size: { width: number; height: number }, obstacles: ReadonlyArray<Rect>, gap: number): { x: number; y: number } {
  const spot: Rect = { x: origin.x + origin.width + gap, y: origin.y, width: size.width, height: size.height };
  // Each hop moves strictly right past one obstacle, so the loop ends after at most one pass per obstacle.
  for (let guard = 0; guard <= obstacles.length; guard++) {
    let moved = false;
    for (const o of obstacles) {
      if (collides(spot, o, gap)) {
        spot.x = o.x + o.width + gap;
        moved = true;
      }
    }
    if (!moved) break;
  }
  return { x: spot.x, y: spot.y };
}

/** A caption size that stays readable next to frames of very different sizes. */
export function captionSize(frameWidth: number): number {
  return Math.max(12, Math.min(32, Math.round(frameWidth / 40)));
}

/** Where each of `count` copies goes when they are laid out in rows of up to `perRow`, and how much room they take in all. */
export function placeGrid(count: number, cell: { width: number; height: number }, gap: number, captionHeight: number, perRow = 4): { spots: Array<{ x: number; y: number }>; width: number; height: number } {
  const columns = Math.max(1, Math.min(perRow, count));
  const rows = Math.max(1, Math.ceil(count / columns));
  const spots: Array<{ x: number; y: number }> = [];
  const stepX = cell.width + gap;
  const stepY = cell.height + gap + captionHeight;
  // The first row starts level with the original; its caption sits above that line.
  for (let i = 0; i < count; i++) spots.push({ x: (i % columns) * stepX, y: Math.floor(i / columns) * stepY });
  return { spots, width: columns * stepX - gap, height: rows * stepY - gap };
}

// Mesh gradients: a handful of colour points, blended across an image.
// Each pixel is the average of every point's colour, weighted by 1 / distance^power, mixed in linear light.
import { cellValue, createRandom } from './random';
import { byteToLinear, hexToBytes } from './raster';
import { cleanNamed, saveNamed, type Named } from './saved';

export interface MeshPoint {
  /** 0 (left) to 1 (right). */
  x: number;
  /** 0 (top) to 1 (bottom). */
  y: number;
  /** "#RRGGBB". */
  color: string;
}

export const MIN_POINTS = 4;
export const MAX_POINTS = 8;
export const MAX_OUTPUT = 4096;

/** Softness 0 to 100 becomes the falloff power: soft blends widely (1.5), hard keeps each colour to itself (6). */
export function softnessToPower(softness: number): number {
  const s = Math.min(100, Math.max(0, softness));
  return 1.5 + ((100 - s) / 100) * 4.5;
}

// Linear light (0 to 1, in 4096 steps) back to an sRGB byte.
const toByte = new Uint8Array(4096);
for (let i = 0; i < 4096; i++) {
  const v = i / 4095;
  toByte[i] = Math.round((v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055) * 255);
}

export interface MeshPlan {
  width: number;
  height: number;
  power: number;
  count: number;
  /** Point positions in pixels. */
  px: Float64Array;
  py: Float64Array;
  /** Point colours as bytes and in linear light. */
  bytes: Uint8Array;
  linear: Float64Array;
}

export function planMesh(points: MeshPoint[], width: number, height: number, power: number): MeshPlan {
  const count = points.length;
  const plan: MeshPlan = { width, height, power, count, px: new Float64Array(count), py: new Float64Array(count), bytes: new Uint8Array(count * 3), linear: new Float64Array(count * 3) };
  points.forEach((point, i) => {
    plan.px[i] = point.x * width;
    plan.py[i] = point.y * height;
    const rgb = hexToBytes(point.color);
    for (let c = 0; c < 3; c++) {
      plan.bytes[i * 3 + c] = rgb[c];
      plan.linear[i * 3 + c] = byteToLinear(rgb[c]);
    }
  });
  return plan;
}

/** Fill rows y0 (inclusive) to y1 (exclusive) of `out`, an RGBA buffer for the whole image. */
export function renderMeshRows(plan: MeshPlan, out: Uint8ClampedArray, y0: number, y1: number): void {
  const { width, count, px, py, bytes, linear } = plan;
  const exponent = -plan.power / 2;
  for (let y = y0; y < y1; y++) {
    const cy = y + 0.5;
    for (let x = 0, o = y * width * 4; x < width; x++, o += 4) {
      const cx = x + 0.5;
      let r = 0;
      let g = 0;
      let b = 0;
      let total = 0;
      let exact = -1;
      for (let i = 0; i < count; i++) {
        const dx = cx - px[i];
        const dy = cy - py[i];
        const d2 = dx * dx + dy * dy;
        if (d2 < 1e-9) {
          exact = i;
          break;
        }
        const w = Math.pow(d2, exponent);
        r += linear[i * 3] * w;
        g += linear[i * 3 + 1] * w;
        b += linear[i * 3 + 2] * w;
        total += w;
      }
      if (exact >= 0) {
        // Standing on a point: its colour exactly, with no rounding through linear light.
        out[o] = bytes[exact * 3];
        out[o + 1] = bytes[exact * 3 + 1];
        out[o + 2] = bytes[exact * 3 + 2];
      } else if (total > 0) {
        out[o] = toByte[Math.round((r / total) * 4095)];
        out[o + 1] = toByte[Math.round((g / total) * 4095)];
        out[o + 2] = toByte[Math.round((b / total) * 4095)];
      }
      out[o + 3] = 255;
    }
  }
}

/** The whole gradient as RGBA bytes. */
export function renderMesh(points: MeshPoint[], width: number, height: number, power: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(width * height * 4);
  renderMeshRows(planMesh(points, width, height, power), out, 0, height);
  return out;
}

/**
 * Even, fine grain over rows y0 to y1, in place. It hides the steps an 8-bit gradient shows, and gives it some tooth.
 * `amount` is 0 to 100; `cell` is how many px a grain measures.
 */
export function grainRows(data: Uint8ClampedArray, width: number, y0: number, y1: number, amount: number, seed: number, cell = 1): void {
  if (amount <= 0) return;
  const reach = (Math.min(100, amount) / 100) * 72;
  for (let y = y0; y < y1; y++) {
    const cy = Math.floor(y / cell);
    let last = -1;
    let push = 0;
    for (let x = 0, o = y * width * 4; x < width; x++, o += 4) {
      const cx = Math.floor(x / cell);
      if (cx !== last) {
        // Two draws from one number: added together they crowd around zero, as film grain does.
        const u = cellValue(cx, cy, 7, seed) * 4096;
        const high = Math.floor(u);
        push = (high / 4096 + (u - high) - 1) * reach;
        last = cx;
      }
      data[o] += push;
      data[o + 1] += push;
      data[o + 2] += push;
    }
  }
}

/** The colour of the gradient at a place, for a point dropped there. */
export function colourAt(points: MeshPoint[], x: number, y: number, power: number, ratio: number): string {
  const size = ratio >= 1 ? { width: 64, height: Math.max(1, Math.round(64 / ratio)) } : { width: Math.max(1, Math.round(64 * ratio)), height: 64 };
  const row = Math.min(size.height - 1, Math.floor(y * size.height));
  const data = new Uint8ClampedArray(size.width * size.height * 4);
  renderMeshRows(planMesh(points, size.width, size.height, power), data, row, row + 1);
  const at = (row * size.width + Math.min(size.width - 1, Math.floor(x * size.width))) * 4;
  return `#${[0, 1, 2].map((c) => data[at + c].toString(16).padStart(2, '0')).join('')}`.toUpperCase();
}

/** `list` in a random order, as a new list. */
function shuffled<T>(list: ReadonlyArray<T>, rand: () => number): T[] {
  const out = list.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const swap = out[i];
    out[i] = out[j];
    out[j] = swap;
  }
  return out;
}

/** A random gradient that repeats for the same seed: the colours of one palette, spread over a jittered grid. */
export function randomMesh(seed: number, count: number, palettes: ReadonlyArray<ReadonlyArray<string>>): MeshPoint[] {
  const n = Math.min(MAX_POINTS, Math.max(MIN_POINTS, Math.round(count)));
  const rand = createRandom(seed);
  const palette = palettes[Math.floor(rand() * palettes.length) % palettes.length];
  const colours = shuffled(palette.filter((c, i) => palette.indexOf(c) === i), rand);
  const cols = Math.ceil(Math.sqrt(n));
  const rows = Math.ceil(n / cols);
  // Shuffle the grid cells so points do not always fill the top rows first.
  const cells = shuffled(Array.from({ length: cols * rows }, (_, i) => i), rand);
  return cells.slice(0, n).map((cell, i) => {
    const x = ((cell % cols) + 0.2 + rand() * 0.6) / cols;
    const y = (Math.floor(cell / cols) + 0.2 + rand() * 0.6) / rows;
    return { x: Math.round(x * 1000) / 1000, y: Math.round(y * 1000) / 1000, color: colours[i % colours.length] };
  });
}

/** A new point in the emptiest part of the canvas, coloured like its nearest neighbour. */
export function suggestPoint(points: MeshPoint[]): MeshPoint {
  let best = { x: 0.5, y: 0.5, gap: -1, nearest: 0 };
  for (let gy = 0; gy < 9; gy++) {
    for (let gx = 0; gx < 9; gx++) {
      const x = 0.1 + gx * 0.1;
      const y = 0.1 + gy * 0.1;
      let gap = Infinity;
      let nearest = 0;
      points.forEach((p, i) => {
        const d = (p.x - x) * (p.x - x) + (p.y - y) * (p.y - y);
        if (d < gap) {
          gap = d;
          nearest = i;
        }
      });
      if (gap > best.gap) best = { x, y, gap, nearest };
    }
  }
  return { x: Math.round(best.x * 1000) / 1000, y: Math.round(best.y * 1000) / 1000, color: points.length > 0 ? points[best.nearest].color : '#FFFFFF' };
}

/** Keep stored points usable: positions inside the canvas, colours valid, between 4 and 8 points. */
export function cleanPoints(value: unknown, fallback: MeshPoint[]): MeshPoint[] {
  if (!Array.isArray(value)) return fallback;
  const out: MeshPoint[] = [];
  for (const item of value as Array<Partial<MeshPoint> | null>) {
    if (!item || typeof item.x !== 'number' || typeof item.y !== 'number' || typeof item.color !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(item.color)) continue;
    out.push({ x: Math.min(1, Math.max(0, item.x)), y: Math.min(1, Math.max(0, item.y)), color: item.color.toUpperCase() });
  }
  return out.length >= MIN_POINTS ? out.slice(0, MAX_POINTS) : fallback;
}

/**
 * The image size for a layer: twice the layer's size so it stays sharp when exported at 2x,
 * at least 64 px on the long side and never past 4096 px. The proportions are kept.
 */
export function outputSize(layerWidth: number, layerHeight: number): { width: number; height: number } {
  const w = Math.max(1, layerWidth);
  const h = Math.max(1, layerHeight);
  const long = Math.max(w, h);
  const factor = Math.min(MAX_OUTPUT, Math.max(64, long * 2)) / long;
  return { width: Math.min(MAX_OUTPUT, Math.max(1, Math.round(w * factor))), height: Math.min(MAX_OUTPUT, Math.max(1, Math.round(h * factor))) };
}

/** Everything the Mesh panel remembers. */
export interface MeshSettings {
  points: MeshPoint[];
  /** 0 to 100. */
  softness: number;
  /** 0 to 100. */
  grain: number;
  seed: number;
  /** Size the image to the selected layer, or to `width` by `height`. */
  sizeMode: 'match' | 'custom';
  width: number;
  height: number;
  /** Fill the selected layers, or make a new rectangle. */
  target: 'fill' | 'rect';
}

/** What a new panel starts from: bands of sandstone with one pale layer. */
export const DEFAULT_POINTS: MeshPoint[] = [
  { x: 0, y: 0, color: '#B14311' },
  { x: 0.45, y: 0, color: '#CD622E' },
  { x: 1, y: 0, color: '#F0AC7D' },
  { x: 0.55, y: 0.5, color: '#F0AC7D' },
  { x: 0, y: 0.65, color: '#F2F2F2' },
  { x: 0.3, y: 1, color: '#F0AC7D' },
  { x: 1, y: 0.6, color: '#CD622E' },
  { x: 0.85, y: 1, color: '#832B0F' },
];

export const DEFAULT_MESH: MeshSettings = { points: DEFAULT_POINTS, softness: 78, grain: 0, seed: 1, sizeMode: 'match', width: 1600, height: 1000, target: 'fill' };

/** A gradient worth keeping. */
export interface MeshRecipe {
  points: MeshPoint[];
  softness: number;
  grain: number;
}
export type SavedMesh = MeshRecipe & Named;

export const cleanSavedMeshes = (value: unknown): SavedMesh[] =>
  cleanNamed<MeshRecipe>(value, (item) => {
    const v = item as Partial<MeshRecipe> | null;
    const points = v ? cleanPoints(v.points, []) : [];
    const { softness, grain } = cleanMesh(v);
    return points.length > 0 ? { points, softness, grain } : null;
  });

export const saveMesh = (list: ReadonlyArray<SavedMesh>, name: string, { points, softness, grain }: MeshRecipe): SavedMesh[] => saveNamed<MeshRecipe>(list, name, { points, softness, grain });

/** Stored settings, checked and held inside the ranges the panel offers. */
export function cleanMesh(value: unknown): MeshSettings {
  const base = DEFAULT_MESH;
  if (!value || typeof value !== 'object') return base;
  const v = value as Partial<MeshSettings>;
  const n = (raw: unknown, lo: number, hi: number, fallback: number) => (typeof raw === 'number' && isFinite(raw) ? Math.round(Math.min(hi, Math.max(lo, raw))) : fallback);
  return {
    points: cleanPoints(v.points, base.points),
    softness: n(v.softness, 0, 100, base.softness),
    grain: n(v.grain, 0, 100, base.grain),
    seed: n(v.seed, 0, 99999, base.seed),
    sizeMode: v.sizeMode === 'custom' ? 'custom' : 'match',
    width: n(v.width, 16, MAX_OUTPUT, base.width),
    height: n(v.height, 16, MAX_OUTPUT, base.height),
    target: v.target === 'rect' ? 'rect' : 'fill',
  };
}

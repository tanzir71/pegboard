// Mesh gradients: a handful of colour points, blended across an image.
// Each pixel is the average of every point's colour, weighted by 1 / distance^power, mixed in linear light.
import { hslToRgb, rgbToHex } from '@ofp/shared';
import { createRandom } from './random';
import { byteToLinear, hexToBytes } from './raster';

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

export interface MeshPreset {
  id: string;
  label: string;
  points: MeshPoint[];
}

export const MESH_PRESETS: MeshPreset[] = [
  {
    id: 'dusk',
    label: 'Dusk',
    points: [
      { x: 0.12, y: 0.18, color: '#C7A4D6' },
      { x: 0.76, y: 0.26, color: '#F0BFD0' },
      { x: 0.36, y: 0.7, color: '#E9B7C9' },
      { x: 0.88, y: 0.8, color: '#F8D8B0' },
    ],
  },
  {
    id: 'tide',
    label: 'Tide',
    points: [
      { x: 0.15, y: 0.2, color: '#0B3C5D' },
      { x: 0.8, y: 0.15, color: '#1D7A8C' },
      { x: 0.5, y: 0.55, color: '#5FB7B5' },
      { x: 0.2, y: 0.85, color: '#D9F0E6' },
      { x: 0.85, y: 0.85, color: '#F3E9C6' },
    ],
  },
  {
    id: 'ember',
    label: 'Ember',
    points: [
      { x: 0.1, y: 0.15, color: '#2A0F3D' },
      { x: 0.7, y: 0.2, color: '#8E1F4F' },
      { x: 0.35, y: 0.6, color: '#E0533A' },
      { x: 0.85, y: 0.7, color: '#F7A441' },
      { x: 0.15, y: 0.9, color: '#FBE0A1' },
    ],
  },
  {
    id: 'meadow',
    label: 'Meadow',
    points: [
      { x: 0.15, y: 0.15, color: '#F4F1C9' },
      { x: 0.8, y: 0.2, color: '#B8E0A8' },
      { x: 0.4, y: 0.55, color: '#6FBF8E' },
      { x: 0.85, y: 0.8, color: '#2F7F73' },
      { x: 0.1, y: 0.85, color: '#A7D8D0' },
      { x: 0.55, y: 0.9, color: '#3E9A6D' },
    ],
  },
  {
    id: 'paper',
    label: 'Paper',
    points: [
      { x: 0.2, y: 0.2, color: '#F6EFE6' },
      { x: 0.8, y: 0.25, color: '#E8DFF0' },
      { x: 0.3, y: 0.8, color: '#F3E2D3' },
      { x: 0.75, y: 0.75, color: '#DDE7EE' },
    ],
  },
];

/** Hue offsets, in degrees from a base hue, that sit well together. One set is picked per seed. */
export const HARMONIES: number[][] = [
  [-40, -20, 0, 20, 40],
  [-30, 0, 30, 180],
  [0, 20, 160, 180],
  [0, 30, 60, 90],
];

/** How far a point's hue may wander from its harmony hue, in degrees. */
export const HUE_JITTER = 8;

export interface MeshRecipe {
  baseHue: number;
  offsets: number[];
  points: MeshPoint[];
}

/** A random gradient that repeats for the same seed: related hues, spread over a jittered grid. */
export function randomMesh(seed: number, count = 5): MeshRecipe {
  const n = Math.min(MAX_POINTS, Math.max(MIN_POINTS, Math.round(count)));
  const rand = createRandom(seed);
  const baseHue = rand() * 360;
  const offsets = HARMONIES[Math.floor(rand() * HARMONIES.length) % HARMONIES.length];
  const cols = Math.ceil(Math.sqrt(n));
  const rows = Math.ceil(n / cols);
  // Shuffle the grid cells so points do not always fill the top rows first.
  const cells: number[] = [];
  for (let i = 0; i < cols * rows; i++) cells.push(i);
  for (let i = cells.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const swap = cells[i];
    cells[i] = cells[j];
    cells[j] = swap;
  }
  const points: MeshPoint[] = [];
  for (let i = 0; i < n; i++) {
    const cell = cells[i];
    const x = ((cell % cols) + 0.2 + rand() * 0.6) / cols;
    const y = (Math.floor(cell / cols) + 0.2 + rand() * 0.6) / rows;
    const hue = (((baseHue + offsets[i % offsets.length] + (rand() * 2 - 1) * HUE_JITTER) % 360) + 360) % 360;
    const saturation = 0.55 + rand() * 0.35;
    const lightness = 0.52 + rand() * 0.3;
    points.push({ x: Math.round(x * 1000) / 1000, y: Math.round(y * 1000) / 1000, color: rgbToHex(hslToRgb(hue, saturation, lightness)) });
  }
  return { baseHue, offsets, points };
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
  seed: number;
  /** Size the image to the selected layer, or to `width` by `height`. */
  sizeMode: 'match' | 'custom';
  width: number;
  height: number;
  /** Fill the selected layers, or make a new rectangle. */
  target: 'fill' | 'rect';
}

export const DEFAULT_MESH: MeshSettings = { points: MESH_PRESETS[0].points, softness: 60, seed: 1, sizeMode: 'match', width: 1600, height: 1000, target: 'fill' };

/** Stored settings, checked and held inside the ranges the panel offers. */
export function cleanMesh(value: unknown): MeshSettings {
  const base = DEFAULT_MESH;
  if (!value || typeof value !== 'object') return base;
  const v = value as Partial<MeshSettings>;
  const n = (raw: unknown, lo: number, hi: number, fallback: number) => (typeof raw === 'number' && isFinite(raw) ? Math.round(Math.min(hi, Math.max(lo, raw))) : fallback);
  return {
    points: cleanPoints(v.points, base.points),
    softness: n(v.softness, 0, 100, base.softness),
    seed: n(v.seed, 0, 99999, base.seed),
    sizeMode: v.sizeMode === 'custom' ? 'custom' : 'match',
    width: n(v.width, 16, MAX_OUTPUT, base.width),
    height: n(v.height, 16, MAX_OUTPUT, base.height),
    target: v.target === 'rect' ? 'rect' : 'fill',
  };
}

/** The id of the preset these points came from, or 'custom' once any point was moved or recoloured. */
export function presetOf(points: MeshPoint[]): string {
  for (const preset of MESH_PRESETS) {
    if (preset.points.length !== points.length) continue;
    if (preset.points.every((p, i) => p.x === points[i].x && p.y === points[i].y && p.color.toUpperCase() === points[i].color.toUpperCase())) return preset.id;
  }
  return 'custom';
}

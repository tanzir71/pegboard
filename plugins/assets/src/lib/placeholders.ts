// Placeholders: photo URLs and sizes for picsum.photos, and the measurements of the classic wireframe box.
import { hexToRgb, hslToRgb, luminance, rgbToHsl, type RGB } from '@ofp/shared';

export const PICSUM_HOST = 'https://picsum.photos';
export const MAX_BLUR = 10;

/** Seeds go in the URL path, so they are cut down to letters, digits, hyphens and underscores. */
export function cleanSeed(seed: string, fallback = 'pegboard'): string {
  const cleaned = seed
    .trim()
    .replace(/[^A-Za-z0-9_-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40);
  return cleaned || fallback;
}

/** The seed for the nth layer (from 0). The same base seed always gives the same photo to the same layer. */
export function layerSeed(base: string, index: number): string {
  return `${cleanSeed(base)}-${index + 1}`;
}

export interface PhotoOptions {
  seed: string;
  width: number;
  height: number;
  grayscale?: boolean;
  /** 0 for none, up to 10. */
  blur?: number;
}

/** https://picsum.photos/seed/<seed>/<w>/<h>, with ?grayscale and blur=<n> on request. */
export function picsumUrl(options: PhotoOptions): string {
  const width = Math.max(1, Math.round(options.width));
  const height = Math.max(1, Math.round(options.height));
  const blur = Math.min(MAX_BLUR, Math.max(0, Math.round(options.blur || 0)));
  const query: string[] = [];
  if (options.grayscale) query.push('grayscale');
  if (blur > 0) query.push(`blur=${blur}`);
  return `${PICSUM_HOST}/seed/${cleanSeed(options.seed)}/${width}/${height}${query.length > 0 ? `?${query.join('&')}` : ''}`;
}

/** Pixels to ask for: the layer's size times `scale`, shrunk evenly when a side would pass `cap`. */
export function photoSize(layerWidth: number, layerHeight: number, scale = 2, cap = 2000): { width: number; height: number } {
  const w = Math.max(1, layerWidth);
  const h = Math.max(1, layerHeight);
  const factor = Math.min(scale, cap / Math.max(w, h));
  return { width: Math.max(1, Math.min(cap, Math.round(w * factor))), height: Math.max(1, Math.min(cap, Math.round(h * factor))) };
}

const WORDS = ['amber', 'birch', 'cedar', 'delta', 'ember', 'fjord', 'grove', 'harbor', 'island', 'juniper', 'kelp', 'lagoon', 'meadow', 'north', 'orchard', 'pine'];

/** A fresh, readable seed such as "meadow-482". `rng` returns numbers in [0, 1). */
export function randomSeed(rng: () => number): string {
  const word = WORDS[Math.min(WORDS.length - 1, Math.floor(rng() * WORDS.length))];
  return `${word}-${100 + Math.min(899, Math.floor(rng() * 900))}`;
}

export interface WireSpec {
  /** "320 × 200" */
  label: string;
  fontSize: number;
  /** Padding around the label inside its chip. */
  pad: number;
  stroke: number;
  /** False when the box is too small for a readable label. */
  showLabel: boolean;
}

// Inter's digits are a little over half an em wide. Used to judge whether the label fits.
const DIGIT_EM = 0.62;
const MIN_FONT = 8;

/** What the label says: the size, the proportions, or the person's own words. */
export type WireWords = 'size' | 'ratio' | 'text';

export interface Ratio {
  id: string;
  width: number;
  height: number;
}

/** Common proportions, wide to tall. */
export const RATIOS: ReadonlyArray<Ratio> = [
  [21, 9], [16, 9], [3, 2], [4, 3], [5, 4], [1, 1], [4, 5], [3, 4], [2, 3], [9, 16],
].map(([width, height]) => ({ id: `${width}:${height}`, width, height }));

/** "16:9" when the box is within a hundredth of a common shape, else "1.91:1". */
export function ratioText(width: number, height: number): string {
  const aspect = Math.max(1, width) / Math.max(1, height);
  for (const r of RATIOS) if (Math.abs(aspect / (r.width / r.height) - 1) < 0.01) return r.id;
  return aspect >= 1 ? `${Math.round(aspect * 100) / 100}:1` : `1:${Math.round(100 / aspect) / 100}`;
}

/** A box of these proportions with the given longest side. */
export function boxSize(id: string, longest: number): { width: number; height: number } {
  const r = RATIOS.filter((x) => x.id === id)[0] || RATIOS[3];
  const k = Math.min(10000, Math.max(8, longest)) / Math.max(r.width, r.height);
  return { width: Math.max(1, Math.round(r.width * k)), height: Math.max(1, Math.round(r.height * k)) };
}

/** Sizes for the cross and label of a wireframe box, scaled to the box. */
export function wireframeSpec(width: number, height: number, words: WireWords = 'size', text = ''): WireSpec {
  const w = Math.max(1, width);
  const h = Math.max(1, height);
  const own = text.trim();
  const label = words === 'ratio' ? ratioText(w, h) : words === 'text' && own !== '' ? own : `${Math.round(w)} × ${Math.round(h)}`;
  const short = Math.min(w, h);
  const wanted = Math.min(32, Math.max(10, Math.round(short * 0.12)));
  // The label and its chip must fit across the box with some air on both sides.
  const fits = Math.floor((w * 0.8) / (label.length * DIGIT_EM + 1));
  const fontSize = Math.min(wanted, fits, Math.floor(h * 0.4));
  const size = Math.max(MIN_FONT, fontSize);
  return {
    label,
    fontSize: size,
    pad: Math.max(2, Math.round(size * 0.5)),
    stroke: short >= 480 ? 2 : 1,
    showLabel: fontSize >= MIN_FONT,
  };
}

export interface WirePalette {
  tint: RGB;
  line: RGB;
  text: RGB;
}

export const DEFAULT_TINT = '#E3E6EB';

/** The cross and label colours for a tint: the same hue, stepped away from the tint so they stay readable. */
export function wirePalette(tintHex: string): WirePalette {
  const parsed = hexToRgb(tintHex) || hexToRgb(DEFAULT_TINT) || { r: 0.9, g: 0.9, b: 0.9, a: 1 };
  const tint: RGB = { r: parsed.r, g: parsed.g, b: parsed.b };
  const { h, s, l } = rgbToHsl(tint);
  const dir = luminance(tint) > 0.35 ? -1 : 1;
  const step = (amount: number): RGB => hslToRgb(h, Math.min(s, 0.3), Math.min(1, Math.max(0, l + dir * amount)));
  return { tint, line: step(0.16), text: step(0.5) };
}

/** How far along its diagonal a box's cross starts, as a share: 0 at a square corner, further in at a rounded one. */
export function cornerShare(width: number, height: number, radius: number): number {
  const r = Math.min(radius, width / 2, height / 2);
  return r > 0 ? (r * (width + height - Math.sqrt(2 * width * height))) / (width * width + height * height) : 0;
}

/** Corner radii from the top left clockwise, or an oval. */
export type WireShape = ReadonlyArray<number> | 'oval';

/** The diagonal cross of a width x height box, ending on the outline of its shape: path data, and its top-left corner. */
export function crossOf(width: number, height: number, shape: WireShape = []): { path: string; x: number; y: number } {
  const n = (v: number) => Math.round(v * 100) / 100;
  const [a, b, c, d] = [0, 1, 2, 3].map((i) => (shape === 'oval' ? (1 - Math.SQRT1_2) / 2 : cornerShare(width, height, shape[i] || 0)));
  const path = `M ${n(width * a)} ${n(height * a)} L ${n(width * (1 - c))} ${n(height * (1 - c))} M ${n(width * (1 - b))} ${n(height * b)} L ${n(width * d)} ${n(height * (1 - d))}`;
  return { path, x: n(width * Math.min(a, d)), y: n(height * Math.min(a, b)) };
}

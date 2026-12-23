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

/** Sizes for the cross and label of a wireframe box, scaled to the box. */
export function wireframeSpec(width: number, height: number): WireSpec {
  const w = Math.max(1, width);
  const h = Math.max(1, height);
  const label = `${Math.round(w)} × ${Math.round(h)}`;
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

/** Path data for the diagonal cross of a width x height box. */
export function crossPath(width: number, height: number): string {
  const w = Math.round(width * 100) / 100;
  const h = Math.round(height * 100) / 100;
  return `M 0 0 L ${w} ${h} M ${w} 0 L 0 ${h}`;
}

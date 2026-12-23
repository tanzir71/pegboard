// Pixel comparison of two RGBA images of the same width. Pure functions on plain arrays, so the panel can run
// them a slice of rows at a time and the tests can check exact pixels.
import { num } from '@ofp/shared';

export type Pixels = Uint8Array | Uint8ClampedArray;
export type Rgb = readonly [number, number, number];

/** The flat colour mismatched pixels are painted in. Magenta is rare in real interfaces, so it stands out. */
export const HIGHLIGHT: Rgb = [255, 0, 128];

/** How much of the original contrast matching pixels keep in the diff picture. The rest fades to white. */
const FADE = 0.25;

export interface DiffOptions {
  /** 0 to 255: the largest difference in any colour channel that still counts as the same pixel. */
  tolerance: number;
  highlight?: Rgb;
}

/** A slider percentage (0 to 100) as a channel difference (0 to 255). */
export function toleranceFromPercent(percent: number): number {
  return Math.round((Math.min(100, Math.max(0, percent)) / 100) * 255);
}

/** One channel of a pixel drawn on white, so a transparent export and an opaque screenshot compare fairly. */
const onWhite = (value: number, alpha: number): number => (alpha === 255 ? value : Math.round((value * alpha + 255 * (255 - alpha)) / 255));

/**
 * Compare rows from `rowStart` up to but not including `rowEnd`, and paint them into `out`.
 * `out` must hold width x max(heightA, heightB) pixels. Rows that only one image has count as mismatched.
 * Returns how many pixels in the slice differ.
 */
export function diffRows(a: Pixels, heightA: number, b: Pixels, heightB: number, width: number, out: Pixels, rowStart: number, rowEnd: number, options: DiffOptions): number {
  const tolerance = options.tolerance;
  const hi = options.highlight ?? HIGHLIGHT;
  let mismatched = 0;
  for (let y = rowStart; y < rowEnd; y++) {
    const inA = y < heightA;
    const inB = y < heightB;
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      let same = false;
      let grey = 255;
      if (inA && inB) {
        const ar = onWhite(a[i], a[i + 3]);
        const ag = onWhite(a[i + 1], a[i + 3]);
        const ab = onWhite(a[i + 2], a[i + 3]);
        const dr = Math.abs(ar - onWhite(b[i], b[i + 3]));
        const dg = Math.abs(ag - onWhite(b[i + 1], b[i + 3]));
        const db = Math.abs(ab - onWhite(b[i + 2], b[i + 3]));
        same = Math.max(dr, dg, db) <= tolerance;
        if (same) grey = 0.299 * ar + 0.587 * ag + 0.114 * ab;
      }
      if (same) {
        const v = Math.round(255 - (255 - grey) * FADE);
        out[i] = v;
        out[i + 1] = v;
        out[i + 2] = v;
      } else {
        mismatched++;
        out[i] = hi[0];
        out[i + 1] = hi[1];
        out[i + 2] = hi[2];
      }
      out[i + 3] = 255;
    }
  }
  return mismatched;
}

export interface DiffResult {
  /** The diff picture: width x height RGBA, opaque. */
  pixels: Uint8ClampedArray;
  width: number;
  height: number;
  mismatched: number;
  total: number;
  /** 0 to 100. */
  percent: number;
}

export function mismatchPercent(mismatched: number, total: number): number {
  return total > 0 ? (mismatched / total) * 100 : 0;
}

/** The whole comparison in one call. */
export function diffImages(a: Pixels, heightA: number, b: Pixels, heightB: number, width: number, options: DiffOptions): DiffResult {
  if (a.length !== width * heightA * 4 || b.length !== width * heightB * 4) throw new Error('Both images must be RGBA and as wide as stated.');
  const height = Math.max(heightA, heightB);
  const pixels = new Uint8ClampedArray(width * height * 4);
  const mismatched = diffRows(a, heightA, b, heightB, width, pixels, 0, height, options);
  const total = width * height;
  return { pixels, width, height, mismatched, total, percent: mismatchPercent(mismatched, total) };
}

/** "0%", "3.2%", "41%", or "under 0.1%" when a handful of pixels differ. */
export function percentLabel(percent: number): string {
  if (percent <= 0) return '0%';
  if (percent < 0.1) return 'under 0.1%';
  return `${num(percent, percent < 10 ? 1 : 0)}%`;
}

export interface Size {
  width: number;
  height: number;
}

export interface ComparePlan {
  /** The width both images are drawn at: the narrower of the two, so nothing is scaled up. */
  width: number;
  heightA: number;
  heightB: number;
  scaledA: boolean;
  scaledB: boolean;
}

/**
 * Scale both images to one width and say what heights that gives.
 * The width is lowered further when either image would come out taller than `maxHeight`.
 */
export function planCompare(a: Size, b: Size, maxWidth = 4096, maxHeight = Infinity): ComparePlan {
  let width = Math.max(1, Math.min(Math.round(a.width), Math.round(b.width), maxWidth));
  const steepest = Math.max(a.height / a.width, b.height / b.width);
  if (steepest * width > maxHeight) width = Math.max(1, Math.floor(maxHeight / steepest));
  const scale = (s: Size) => Math.max(1, Math.round((s.height * width) / s.width));
  return { width, heightA: scale(a), heightB: scale(b), scaledA: Math.round(a.width) !== width, scaledB: Math.round(b.width) !== width };
}

/** A sentence about how the two sizes differ, or '' when they match. `a` is the design, `b` the build. */
export function sizeNote(a: Size, b: Size, plan: ComparePlan): string {
  const parts: string[] = [];
  if (Math.round(a.width) !== Math.round(b.width)) {
    parts.push(`The design is ${Math.round(a.width)} px wide and the build is ${Math.round(b.width)} px, so both are compared at ${plan.width} px.`);
  }
  const delta = plan.heightB - plan.heightA;
  if (delta !== 0) {
    const lead = parts.length > 0 ? 'At that width the' : 'The';
    parts.push(`${lead} build is ${Math.abs(delta)} px ${delta > 0 ? 'taller' : 'shorter'} than the design. The extra rows count as different.`);
  }
  return parts.join(' ');
}

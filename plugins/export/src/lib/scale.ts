// Export scale maths. Figma writes pictures of almost any size. What stops at a limit is what happens to them next: a
// browser canvas, a file format, or Figma itself when the picture is placed on the canvas again.
import { num } from '@ofp/shared';

/** The largest side of a picture that figma.createImage takes. */
export const MAX_SIDE = 4096;

export interface Limit {
  /** Longest side in px. */
  side: number;
  /** Width times height. */
  pixels: number;
}

/** What a browser canvas can hold and most apps can open. */
export const EXPORT_LIMIT: Limit = { side: 16384, pixels: 120000000 };
/** Pictures that go back on the canvas, and GIFs. */
export const PLACE_LIMIT: Limit = { side: MAX_SIDE, pixels: Infinity };
/** Pictures whose pixels are worked through one by one, a few at a time. */
export const WORK_LIMIT: Limit = { side: 12000, pixels: 40000000 };
const NO_LIMIT: Limit = { side: Infinity, pixels: Infinity };

/**
 * The largest scale not above `wanted` that keeps the picture within `limit`.
 * A capped scale is floored to four decimals so rounding in the exporter cannot push a side past the limit.
 */
export function capScale(width: number, height: number, wanted: number, limit: Limit = EXPORT_LIMIT): number {
  const long = Math.max(width, height);
  if (!(long > 0)) return 1;
  const ask = wanted > 0 ? wanted : 1;
  const most = Math.min(limit.side / long, Math.sqrt(limit.pixels / (Math.max(1, width) * Math.max(1, height))));
  if (ask <= most) return ask;
  return Math.floor(most * 10000) / 10000;
}

/** The scale asked for, lowered so the width stays within `maxWidth` px. 0 means no maximum. */
export function resolveScale(width: number, height: number, scale: number, maxWidth = 0, limit: Limit = NO_LIMIT): number {
  let wanted = scale > 0 ? scale : 1;
  if (maxWidth > 0 && width > 0) wanted = Math.min(wanted, maxWidth / width);
  return capScale(width, height, wanted, limit);
}

/** Pixel size of an export at a scale. Never below 1 px a side. */
export function exportSize(width: number, height: number, scale: number): { width: number; height: number } {
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** "2x", "1.5x", "0.75x". */
export function scaleLabel(scale: number): string {
  return `${num(scale, 2)}x`;
}

/** "@2x" for file names. Empty at 1x. */
export function scaleSuffix(scale: number): string {
  return scale === 1 ? '' : `@${scaleLabel(scale)}`;
}

/** Largest rectangle with the source's shape that fits inside a box, centred. Used for icons and slides. */
export function containRect(srcWidth: number, srcHeight: number, boxWidth: number, boxHeight: number): { x: number; y: number; width: number; height: number } {
  if (!(srcWidth > 0) || !(srcHeight > 0)) return { x: 0, y: 0, width: boxWidth, height: boxHeight };
  const k = Math.min(boxWidth / srcWidth, boxHeight / srcHeight);
  const width = srcWidth * k;
  const height = srcHeight * k;
  return { x: (boxWidth - width) / 2, y: (boxHeight - height) / 2, width, height };
}

// Export scale maths. Figma refuses or crawls on very large exports, so every tool caps the long side.
import { num } from '@ofp/shared';

/** No exported side may pass this many pixels. Also the limit of figma.createImage. */
export const MAX_SIDE = 4096;

/**
 * The largest scale not above `wanted` that keeps both sides within `max` px.
 * A capped scale is floored to four decimals so rounding in the exporter cannot push a side past the limit.
 */
export function capScale(width: number, height: number, wanted: number, max = MAX_SIDE): number {
  const long = Math.max(width, height);
  if (!(long > 0)) return 1;
  const ask = wanted > 0 ? wanted : 1;
  const limit = max / long;
  if (ask <= limit) return ask;
  return Math.floor(limit * 10000) / 10000;
}

/** Scale after an optional maximum output width (0 means none) and the side cap. */
export function resolveScale(width: number, height: number, scale: number, maxWidth = 0, max = MAX_SIDE): number {
  let wanted = scale > 0 ? scale : 1;
  if (maxWidth > 0 && width > 0) wanted = Math.min(wanted, maxWidth / width);
  return capScale(width, height, wanted, max);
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

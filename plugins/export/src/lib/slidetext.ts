// Geometry and text helpers for turning Figma text layers into slide text boxes.
// Used by the sandbox when it reads a frame, so it sticks to ES2017 and touches no DOM.

/** A 2 x 3 affine matrix as Figma gives it: [[a, c, e], [b, d, f]]. */
export type Matrix = ReadonlyArray<ReadonlyArray<number>>;

export interface PlacedBox {
  /** Top-left of the unrotated box, relative to the origin that was passed in. */
  x: number;
  y: number;
  width: number;
  height: number;
  /** Degrees clockwise on screen, 0 to 360. */
  rotation: number;
  /** True when the layer is mirrored. A text box cannot show that. */
  flipped: boolean;
}

const round = (n: number, places: number) => {
  const f = Math.pow(10, places);
  return Math.round(n * f) / f;
};

/**
 * Where a layer of `width` by `height` sits, from its absolute transform.
 * Slides describe a rotated shape by the box it had before rotation plus an angle around its centre,
 * so this finds the centre on the canvas and steps back by half the size.
 */
export function boxFromTransform(t: Matrix, width: number, height: number, origin: { x: number; y: number }): PlacedBox {
  const a = t[0][0];
  const c = t[0][1];
  const e = t[0][2];
  const b = t[1][0];
  const d = t[1][1];
  const f = t[1][2];
  const cx = a * (width / 2) + c * (height / 2) + e;
  const cy = b * (width / 2) + d * (height / 2) + f;
  let rotation = (Math.atan2(b, a) * 180) / Math.PI;
  rotation = ((rotation % 360) + 360) % 360;
  rotation = round(rotation, 3);
  if (rotation === 360) rotation = 0;
  return {
    x: round(cx - width / 2 - origin.x, 3),
    y: round(cy - height / 2 - origin.y, 3),
    width,
    height,
    rotation,
    flipped: a * d - b * c < 0,
  };
}

export type TextCaseName = 'ORIGINAL' | 'UPPER' | 'LOWER' | 'TITLE' | 'SMALL_CAPS' | 'SMALL_CAPS_FORCED';

/** Apply Figma's text case to the characters, since a slide run stores the letters as they should show. */
export function applyTextCase(text: string, textCase: string): string {
  if (textCase === 'UPPER') return text.toUpperCase();
  if (textCase === 'LOWER') return text.toLowerCase();
  if (textCase === 'TITLE') return text.replace(/(^|[\s\u2028([{"'-])([a-z\u00e0-\u00ff])/g, (_m, lead: string, ch: string) => lead + ch.toUpperCase());
  return text;
}

/** Letter spacing in px from Figma's value, which is either px or a percentage of the font size. */
export function letterSpacingPx(spacing: { unit: string; value: number }, fontSize: number): number {
  return round(spacing.unit === 'PERCENT' ? (fontSize * spacing.value) / 100 : spacing.value, 3);
}

/** Line height in px, or null when Figma leaves it to the font. */
export function lineHeightPx(lineHeight: { unit: string; value?: number }, fontSize: number): number | null {
  if (lineHeight.unit === 'PIXELS' && typeof lineHeight.value === 'number') return round(lineHeight.value, 3);
  if (lineHeight.unit === 'PERCENT' && typeof lineHeight.value === 'number') return round((fontSize * lineHeight.value) / 100, 3);
  return null;
}

/** True when two boxes share any area. Used to leave out text that sits wholly outside its frame. */
export function overlaps(a: { x: number; y: number; width: number; height: number }, b: { x: number; y: number; width: number; height: number }): boolean {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

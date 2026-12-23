// Tilt for mockups. The plugin API has no perspective, only 2 x 3 affine transforms, so a tilt here is a flat
// skew: the horizontal edges turn by the angle, the vertical edges stay upright and all edges stay parallel.
// Both columns of the matrix keep length 1, so the transform carries skew but no scale.

/** Figma's Transform: x' = m[0][0]·x + m[0][1]·y + m[0][2], y' = m[1][0]·x + m[1][1]·y + m[1][2]. */
export type Matrix = [[number, number, number], [number, number, number]];

export const MAX_TILT = 30;

const rad = (deg: number) => (deg * Math.PI) / 180;

export function clampTilt(deg: number): number {
  if (!isFinite(deg)) return 0;
  return Math.min(MAX_TILT, Math.max(-MAX_TILT, deg));
}

/** The skew alone, with no offset. A positive angle drops the right-hand side. Zero is the identity. */
export function tiltMatrix(deg: number): Matrix {
  const a = rad(clampTilt(deg));
  if (a === 0) return [[1, 0, 0], [0, 1, 0]];
  return [[Math.cos(a), 0, 0], [Math.sin(a), 1, 0]];
}

export function applyMatrix(m: Matrix, x: number, y: number): { x: number; y: number } {
  return { x: m[0][0] * x + m[0][1] * y + m[0][2], y: m[1][0] * x + m[1][1] * y + m[1][2] };
}

/** The box a width x height rectangle fills once tilted, and how far down it must move so nothing rises above y = 0. */
export function tiltedBounds(width: number, height: number, deg: number): { width: number; height: number; offsetY: number } {
  const a = rad(clampTilt(deg));
  const rise = width * Math.sin(a);
  return { width: width * Math.cos(a), height: height + Math.abs(rise), offsetY: Math.max(0, -rise) };
}

/** The tilt plus the offset that puts the tilted box's top-left corner at (left, top). */
export function placeTilted(width: number, height: number, deg: number, left: number, top: number): Matrix {
  const m = tiltMatrix(deg);
  const bounds = tiltedBounds(width, height, deg);
  m[0][2] = left;
  m[1][2] = top + bounds.offsetY;
  return m;
}

/** The same matrix in SVG's order, for the panel preview. */
export function svgMatrix(m: Matrix): string {
  const n = (v: number) => String(Math.round(v * 10000) / 10000);
  return `matrix(${n(m[0][0])} ${n(m[1][0])} ${n(m[0][1])} ${n(m[1][1])} ${n(m[0][2])} ${n(m[1][2])})`;
}

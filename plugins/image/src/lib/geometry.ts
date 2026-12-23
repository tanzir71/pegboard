// 2 by 3 affine transforms in Figma's layout: [[a, c, tx], [b, d, ty]].
// Used to put a new layer exactly over, or beside, a layer that may sit in a rotated or nested parent.

export type Matrix = [[number, number, number], [number, number, number]];

export const IDENTITY: Matrix = [
  [1, 0, 0],
  [0, 1, 0],
];

export function translation(x: number, y: number): Matrix {
  return [
    [1, 0, x],
    [0, 1, y],
  ];
}

/** The product a × b: the result applies b first, then a. */
export function multiply(a: Matrix, b: Matrix): Matrix {
  return [
    [a[0][0] * b[0][0] + a[0][1] * b[1][0], a[0][0] * b[0][1] + a[0][1] * b[1][1], a[0][0] * b[0][2] + a[0][1] * b[1][2] + a[0][2]],
    [a[1][0] * b[0][0] + a[1][1] * b[1][0], a[1][0] * b[0][1] + a[1][1] * b[1][1], a[1][0] * b[0][2] + a[1][1] * b[1][2] + a[1][2]],
  ];
}

/** The transform that undoes `m`, or null when `m` squashes everything flat. */
export function invert(m: Matrix): Matrix | null {
  const det = m[0][0] * m[1][1] - m[0][1] * m[1][0];
  if (Math.abs(det) < 1e-12) return null;
  const a = m[1][1] / det;
  const c = -m[0][1] / det;
  const b = -m[1][0] / det;
  const d = m[0][0] / det;
  return [
    [a, c, -(a * m[0][2] + c * m[1][2])],
    [b, d, -(b * m[0][2] + d * m[1][2])],
  ];
}

/** The transform a child needs inside `container` so that it ends up at `wanted` on the page. */
export function localTransform(container: Matrix, wanted: Matrix): Matrix {
  const inverse = invert(container);
  return inverse ? multiply(inverse, wanted) : wanted;
}

export function applyToPoint(m: Matrix, x: number, y: number): { x: number; y: number } {
  return { x: m[0][0] * x + m[0][1] * y + m[0][2], y: m[1][0] * x + m[1][1] * y + m[1][2] };
}

/** Scale a size down, keeping its proportions, so neither side passes `max`. Sides never drop below 1. */
export function capSize(width: number, height: number, max: number): { width: number; height: number } {
  const long = Math.max(width, height);
  const scale = long > max ? max / long : 1;
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** The export scale for reading a layer as pixels: as sharp as `maxScale`, but no side past `cap` pixels. */
export function exportScale(width: number, height: number, cap = 2048, maxScale = 4): number {
  const long = Math.max(width, height);
  if (!(long > 0)) return 1;
  return Math.min(maxScale, cap / long);
}

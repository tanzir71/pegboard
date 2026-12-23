// Tone curves: a few points with a smooth line through them that never overshoots between two points.

export type CurvePoint = [number, number];

const ENDS: CurvePoint[] = [
  [0, 0],
  [255, 255],
];
export const STRAIGHT = '0,0;255,255';
export const MAX_CURVE_POINTS = 12;

const byte = (n: number) => Math.min(255, Math.max(0, Math.round(n)));

/** Points sorted from left to right, one per input value. Falls back to a straight line for anything unusable. */
export function parseCurve(text: unknown): CurvePoint[] {
  if (typeof text !== 'string') return ENDS;
  const points: CurvePoint[] = [];
  for (const pair of text.split(';')) {
    const [x, y] = pair.split(',').map(Number);
    if (!isFinite(x) || !isFinite(y)) continue;
    const point: CurvePoint = [byte(x), byte(y)];
    if (!points.some((p) => p[0] === point[0])) points.push(point);
  }
  points.sort((a, b) => a[0] - b[0]);
  return points.length >= 2 ? points.slice(0, MAX_CURVE_POINTS) : ENDS;
}

export const formatCurve = (points: ReadonlyArray<CurvePoint>): string => points.map(([x, y]) => `${byte(x)},${byte(y)}`).join(';');

/** The output for each input from 0 to 255. Flat before the first point and after the last. */
export function curveTable(points: ReadonlyArray<CurvePoint>): Float32Array {
  const n = points.length;
  const out = new Float32Array(256);
  const slopes: number[] = [];
  for (let i = 0; i < n - 1; i++) slopes.push((points[i + 1][1] - points[i][1]) / (points[i + 1][0] - points[i][0]));
  // The slope at each point: the average of its neighbours, held back where that would overshoot (Fritsch and Carlson, 1980).
  const at = points.map((_p, i) => {
    if (i === 0) return slopes[0];
    if (i === n - 1) return slopes[n - 2];
    return slopes[i - 1] * slopes[i] <= 0 ? 0 : (slopes[i - 1] + slopes[i]) / 2;
  });
  for (let i = 0; i < n - 1; i++) {
    if (slopes[i] === 0) {
      at[i] = at[i + 1] = 0;
      continue;
    }
    const a = at[i] / slopes[i];
    const b = at[i + 1] / slopes[i];
    const size = a * a + b * b;
    if (size > 9) {
      const k = 3 / Math.sqrt(size);
      at[i] = k * a * slopes[i];
      at[i + 1] = k * b * slopes[i];
    }
  }
  let k = 0;
  for (let x = 0; x < 256; x++) {
    if (x <= points[0][0]) out[x] = points[0][1];
    else if (x >= points[n - 1][0]) out[x] = points[n - 1][1];
    else {
      while (x > points[k + 1][0]) k++;
      const w = points[k + 1][0] - points[k][0];
      const t = (x - points[k][0]) / w;
      const t2 = t * t;
      const t3 = t2 * t;
      out[x] = (2 * t3 - 3 * t2 + 1) * points[k][1] + (t3 - 2 * t2 + t) * w * at[k] + (3 * t2 - 2 * t3) * points[k + 1][1] + (t3 - t2) * w * at[k + 1];
    }
  }
  return out;
}

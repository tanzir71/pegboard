// Organic shapes from a seed: blobs, layered waves and blob rings. Each returns path data and a ready SVG string.
import { catmullRom, f, mapSpline, splineBounds, splinePath, type Point, type Spline } from './geometry';
import { createRandom } from './random';

export interface BlobOptions {
  seed: number;
  /** Number of points around the shape, 3 to 14. More points make a busier outline. */
  complexity: number;
  /** 0 is a near circle, 1 pulls points far in and out. */
  contrast: number;
  /** Width and height of the box the blob is fitted into, in px. */
  size: number;
}

export interface WaveOptions {
  seed: number;
  width: number;
  height: number;
  /** 1 to 5 waves, back to front. */
  layers: number;
  /** Height of the crests in px. */
  amplitude: number;
  /** Number of crests across the width, 1 to 10. */
  frequency: number;
}

export interface RingOptions extends BlobOptions {
  /** 2 to 8 concentric shapes. */
  rings: number;
}

export interface ShapeLayer {
  d: string;
  opacity: number;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const TAU = Math.PI * 2;

/** Polar points for a blob: an angle and a radius between 0 and 1 for each point. */
export function blobPolar(seed: number, complexity: number, contrast: number): Array<{ angle: number; radius: number }> {
  const rand = createRandom(seed);
  const n = clamp(Math.round(complexity), 3, 14);
  const pull = clamp(contrast, 0, 1);
  const out: Array<{ angle: number; radius: number }> = [];
  for (let i = 0; i < n; i++) {
    // Nudge each point along the circle by up to a fifth of a step, and pull it inward by a seeded amount.
    const angle = ((i + (rand() - 0.5) * 0.4 * pull) / n) * TAU;
    const radius = 1 - rand() * 0.7 * pull;
    out.push({ angle, radius });
  }
  return out;
}

function polarSpline(polar: ReadonlyArray<{ angle: number; radius: number }>, scale: number): Spline {
  const points: Point[] = polar.map((p) => ({ x: Math.cos(p.angle) * p.radius * scale, y: Math.sin(p.angle) * p.radius * scale }));
  return catmullRom(points, true);
}

/** Scale and move a spline so its outline exactly fills a size by size box, keeping its proportions. */
function fitter(spline: Spline, size: number): (p: Point) => Point {
  const box = splineBounds(spline);
  const scale = size / Math.max(box.w, box.h, 1e-6);
  const dx = (size - box.w * scale) / 2 - box.x * scale;
  const dy = (size - box.h * scale) / 2 - box.y * scale;
  return (p: Point) => ({ x: p.x * scale + dx, y: p.y * scale + dy });
}

/** A closed blob as a spline fitted into a size by size box. */
export function blobSpline(o: BlobOptions): Spline {
  const raw = polarSpline(blobPolar(o.seed, o.complexity, o.contrast), 1);
  return mapSpline(raw, fitter(raw, Math.max(1, o.size)));
}

export function blobPath(o: BlobOptions): string {
  return splinePath(blobSpline(o), true);
}

/**
 * Concentric blobs: the same outline stepped inward, each ring with its own small seeded wobble.
 * Outer rings are the most transparent, so the centre reads strongest.
 */
export function ringPaths(o: RingOptions): ShapeLayer[] {
  const rings = clamp(Math.round(o.rings), 2, 8);
  const base = blobPolar(o.seed, o.complexity, o.contrast);
  const wobble = createRandom(o.seed + 7919);
  const outer = polarSpline(base, 1);
  const fit = fitter(outer, Math.max(1, o.size));
  const out: ShapeLayer[] = [];
  for (let k = 0; k < rings; k++) {
    const scale = 1 - (k / rings) * 0.86;
    const polar = base.map((p) => ({ angle: p.angle, radius: k === 0 ? p.radius : clamp(p.radius * (1 + (wobble() - 0.5) * 0.1 * o.contrast), 0.05, 1) }));
    out.push({ d: splinePath(mapSpline(polarSpline(polar, scale), fit), true), opacity: (k + 1) / rings });
  }
  return out;
}

/** The knots of one wave: evenly spaced across the width, alternating above and below the wave's level. */
export function waveKnots(o: WaveOptions, layer: number): Point[] {
  const layers = clamp(Math.round(o.layers), 1, 5);
  const frequency = clamp(Math.round(o.frequency), 1, 10);
  const amplitude = clamp(o.amplitude, 0, o.height / 2);
  const rand = createRandom(o.seed * 31 + layer * 977 + 1);
  const count = frequency * 2;
  // Later layers sit lower, so they show in front of the ones behind.
  const level = amplitude + (layer * (o.height - amplitude * 2)) / layers;
  const flip = rand() < 0.5 ? 1 : -1;
  const knots: Point[] = [];
  for (let j = 0; j <= count; j++) {
    const inner = j > 0 && j < count;
    const x = ((j + (inner ? (rand() - 0.5) * 0.3 : 0)) / count) * o.width;
    const swing = (j % 2 === 0 ? 1 : -1) * flip * amplitude * (0.45 + rand() * 0.4);
    knots.push({ x, y: level + swing });
  }
  return knots;
}

/** Layered waves, back to front. Each one is closed down to the baseline at the bottom of the box. */
export function wavePaths(o: WaveOptions): ShapeLayer[] {
  const layers = clamp(Math.round(o.layers), 1, 5);
  const out: ShapeLayer[] = [];
  for (let k = 0; k < layers; k++) {
    const curve = splinePath(catmullRom(waveKnots(o, k), false), false);
    out.push({ d: `${curve} L ${f(o.width)} ${f(o.height)} L 0 ${f(o.height)} Z`, opacity: (k + 1) / layers });
  }
  return out;
}

export interface ShapeStyle {
  fill: string;
  /** Draw outlines instead of fills. */
  outline?: boolean;
  strokeWidth?: number;
}

/** An SVG document with one path per layer. Insert it on the canvas or show it as the preview. */
export function shapeSvg(width: number, height: number, layers: ReadonlyArray<ShapeLayer>, style: ShapeStyle): string {
  const paths = layers.map((l) =>
    style.outline
      ? `<path d="${l.d}" fill="none" stroke="${style.fill}" stroke-width="${f(style.strokeWidth ?? 2)}"/>`
      : `<path d="${l.d}" fill="${style.fill}"${l.opacity < 1 ? ` fill-opacity="${f(l.opacity)}"` : ''}/>`,
  );
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${f(width)}" height="${f(height)}" viewBox="0 0 ${f(width)} ${f(height)}">${paths.join('')}</svg>`;
}

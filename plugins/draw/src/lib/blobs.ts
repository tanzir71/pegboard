// Organic shapes from a seed: blobs, blob rings, scattered blobs, layered waves and straight-edged peaks. Each returns
// path data and a ready SVG string.
import { hexToRgb, rgbToHex } from '@ofp/shared';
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
  /** The edge the layers are closed to. A divider hanging from the top of a section uses 'top'. */
  edge?: 'bottom' | 'top';
}

export interface ScatterOptions {
  seed: number;
  width: number;
  height: number;
  /** 2 to 24 blobs. */
  count: number;
  /** Diameter of the largest blob, as a share of the shorter side: 0.1 to 1. */
  largest: number;
  complexity: number;
  contrast: number;
}

export interface RingOptions extends BlobOptions {
  /** 2 to 8 concentric shapes. */
  rings: number;
}

export interface ShapeLayer {
  d: string;
  opacity: number;
  /** A colour of its own. Without one the layer takes the fill of the whole shape. */
  fill?: string;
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

/** Layered waves, back to front. Each one is closed to the edge of the box. */
export function wavePaths(o: WaveOptions): ShapeLayer[] {
  return layered(o, (k) => splinePath(catmullRom(towards(o, waveKnots(o, k)), false), false));
}

/** Knots given from the bottom up, turned over for a shape that hangs from the top edge. */
function towards(o: WaveOptions, knots: Point[]): Point[] {
  return o.edge === 'top' ? knots.map((p) => ({ x: p.x, y: o.height - p.y })) : knots;
}

function layered(o: WaveOptions, outline: (layer: number) => string): ShapeLayer[] {
  const layers = clamp(Math.round(o.layers), 1, 5);
  const base = o.edge === 'top' ? 0 : o.height;
  const out: ShapeLayer[] = [];
  for (let k = 0; k < layers; k++) out.push({ d: `${outline(k)} L ${f(o.width)} ${f(base)} L 0 ${f(base)} Z`, opacity: (k + 1) / layers });
  return out;
}

/**
 * The corners of one ridge. Summits and valleys differ in height and never sit at even steps, and a shoulder breaks
 * some of the slopes, so a row of them reads as mountains and not as a zigzag.
 */
export function peakKnots(o: WaveOptions, layer: number): Point[] {
  const layers = clamp(Math.round(o.layers), 1, 5);
  const frequency = clamp(Math.round(o.frequency), 1, 10);
  const amplitude = clamp(o.amplitude, 0, o.height / 2);
  const rand = createRandom(o.seed * 37 + layer * 1009 + 5);
  const count = frequency * 2;
  const level = amplitude + (layer * (o.height - amplitude * 2)) / layers;
  const flip = rand() < 0.5 ? 1 : -1;
  const knots: Point[] = [];
  for (let j = 0; j <= count; j++) {
    const inner = j > 0 && j < count;
    const x = ((j + (inner ? (rand() - 0.5) * 0.7 : 0)) / count) * o.width;
    const swing = (j % 2 === 0 ? 1 : -1) * flip * amplitude * (0.35 + rand() * 0.65);
    const next = { x, y: level + swing };
    const shoulder = rand() < 0.55;
    const along = 0.35 + rand() * 0.3;
    const off = (rand() - 0.5) * 0.5;
    if (j > 0 && shoulder) {
      const from = knots[knots.length - 1];
      const at = clamp(along + off, 0.1, 0.9);
      knots.push({ x: from.x + (next.x - from.x) * along, y: from.y + (next.y - from.y) * at });
    }
    knots.push(next);
  }
  return knots;
}

/** Straight-edged layers, back to front, closed to the edge of the box like the waves. */
export function peakPaths(o: WaveOptions): ShapeLayer[] {
  return layered(o, (k) => {
    const [first, ...rest] = towards(o, peakKnots(o, k));
    return `M ${f(first.x)} ${f(first.y)}${rest.map((p) => ` L ${f(p.x)} ${f(p.y)}`).join('')}`;
  });
}

/**
 * Blobs of different sizes spread over a box, largest first so the small ones lie on top. Each one goes to the emptiest
 * of a few random places, so they fill the box without a grid showing. Some run over the edge on purpose.
 */
export function scatterPaths(o: ScatterOptions): ShapeLayer[] {
  const count = clamp(Math.round(o.count), 2, 24);
  const rand = createRandom(o.seed * 41 + 13);
  const short = Math.min(o.width, o.height);
  const largest = clamp(o.largest, 0.1, 1) * short;
  const placed: Array<{ x: number; y: number; r: number }> = [];
  const out: ShapeLayer[] = [];
  for (let k = 0; k < count; k++) {
    // From the full size down to about a quarter of it, with a little chance in each step.
    const size = largest * (1 - 0.75 * Math.pow(k / (count - 1), 0.7)) * (0.85 + rand() * 0.15);
    let best = { x: 0, y: 0, r: size / 2 };
    let room = -Infinity;
    for (let tries = 0; tries < 24; tries++) {
      const spot = { x: rand() * o.width, y: rand() * o.height, r: size / 2 };
      let gap = Infinity;
      for (const p of placed) gap = Math.min(gap, Math.sqrt((p.x - spot.x) * (p.x - spot.x) + (p.y - spot.y) * (p.y - spot.y)) - p.r - spot.r);
      if (gap > room) {
        room = gap;
        best = spot;
      }
    }
    placed.push(best);
    const spline = blobSpline({ seed: o.seed * 101 + k * 17 + 1, complexity: o.complexity, contrast: o.contrast, size });
    out.push({ d: splinePath(mapSpline(spline, (p) => ({ x: p.x + best.x - size / 2, y: p.y + best.y - size / 2 })), true), opacity: 0.35 + 0.65 * rand() });
  }
  return out;
}

/** A colour part of the way from one to the other. */
export function mixColours(from: string, to: string, share: number): string {
  const a = hexToRgb(from);
  const b = hexToRgb(to);
  if (!a || !b) return from;
  const t = clamp(share, 0, 1);
  return rgbToHex({ r: a.r + (b.r - a.r) * t, g: a.g + (b.g - a.g) * t, b: a.b + (b.b - a.b) * t });
}

/** Solid colours in even steps in place of see-through layers: the back layer gets `back`, the front one `front`. */
export function rampLayers(layers: ReadonlyArray<ShapeLayer>, front: string, back: string): ShapeLayer[] {
  const last = layers.length - 1;
  return layers.map((l, k) => ({ d: l.d, opacity: 1, fill: last === 0 ? front : mixColours(back, front, k / last) }));
}

export interface ShapeStyle {
  fill: string;
  /** Draw outlines instead of fills. */
  outline?: boolean;
  strokeWidth?: number;
  /** A second colour: the fill becomes a gradient from `fill` to this one, across the box at `angle` degrees. */
  gradientTo?: string;
  angle?: number;
  /** A colour behind the shapes. On the canvas the frame carries it, so this is for the preview and for copying. */
  background?: string;
  /** Cut off what runs over the edge. On the canvas the frame does this. */
  clip?: boolean;
}

/** Where a gradient at this angle starts and ends so that it just spans the box. 0 runs left to right, 90 top to bottom. */
export function gradientLine(width: number, height: number, angle: number): { x1: number; y1: number; x2: number; y2: number } {
  const a = (angle * Math.PI) / 180;
  const half = (Math.abs(Math.cos(a)) * width + Math.abs(Math.sin(a)) * height) / 2;
  const dx = Math.cos(a) * half;
  const dy = Math.sin(a) * half;
  return { x1: width / 2 - dx, y1: height / 2 - dy, x2: width / 2 + dx, y2: height / 2 + dy };
}

/** An SVG document with one path per layer. Insert it on the canvas or show it as the preview. */
export function shapeSvg(width: number, height: number, layers: ReadonlyArray<ShapeLayer>, style: ShapeStyle): string {
  let head = '';
  let fill = style.fill;
  if (style.gradientTo && !style.outline) {
    const g = gradientLine(width, height, style.angle ?? 45);
    // The id holds the colours and the angle, because several of these drawings share one page in the panel.
    const id = `g${style.fill}${style.gradientTo}${Math.round(style.angle ?? 45)}${f(width)}x${f(height)}`.replace(/[^\w]/g, '');
    head = `<defs><linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${f(g.x1)}" y1="${f(g.y1)}" x2="${f(g.x2)}" y2="${f(g.y2)}"><stop stop-color="${style.fill}"/><stop offset="1" stop-color="${style.gradientTo}"/></linearGradient></defs>`;
    fill = `url(#${id})`;
  }
  if (style.background) head += `<rect width="${f(width)}" height="${f(height)}" fill="${style.background}"/>`;
  const paths = layers.map((l) =>
    style.outline
      ? `<path d="${l.d}" fill="none" stroke="${l.fill || style.fill}" stroke-width="${f(style.strokeWidth ?? 2)}"/>`
      : `<path d="${l.d}" fill="${l.fill || fill}"${l.opacity < 1 ? ` fill-opacity="${f(l.opacity)}"` : ''}/>`,
  );
  let body = paths.join('');
  if (style.clip) {
    const id = `box${f(width)}x${f(height)}`.replace(/[^\w]/g, '');
    body = `<clipPath id="${id}"><rect width="${f(width)}" height="${f(height)}"/></clipPath><g clip-path="url(#${id})">${body}</g>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${f(width)}" height="${f(height)}" viewBox="0 0 ${f(width)} ${f(height)}">${head}${body}</svg>`;
}

/** The blob as a window onto a picture, for the preview. The picture covers the blob's own bounds, as an image fill does. */
export function pictureSvg(size: number, spline: Spline, uri: string): string {
  const b = splineBounds(spline, 48);
  const id = `c${f(size)}${f(b.x)}${f(b.w)}${f(b.h)}`.replace(/[^\w]/g, '');
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${f(size)}" height="${f(size)}" viewBox="0 0 ${f(size)} ${f(size)}"><defs><clipPath id="${id}"><path d="${splinePath(spline, true)}"/></clipPath></defs>` +
    `<image x="${f(b.x)}" y="${f(b.y)}" width="${f(b.w)}" height="${f(b.h)}" href="${uri}" preserveAspectRatio="xMidYMid slice" clip-path="url(#${id})"/></svg>`
  );
}

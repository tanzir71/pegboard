// The affine matrices that place a flat layer on an isometric plane, and the side faces that give it depth.
// No ES2018+ library calls here: this file is bundled into the sandbox.
import type { RGB } from '@ofp/shared';
import { f, type Point } from './geometry';

export type Plane = 'top' | 'left' | 'right';

/** The linear part of a transform: x' = m[0][0]·x + m[0][1]·y, y' = m[1][0]·x + m[1][1]·y. */
export type Matrix2 = [[number, number], [number, number]];

/** A Figma transform: the linear part plus a translation in the last column. */
export type Affine = [[number, number, number], [number, number, number]];

export const ISOMETRIC = 30;
/** The 2:1 angle used for pixel-perfect isometric art: atan(1/2). */
export const DIMETRIC = 26.565;

/**
 * Where the three axes of the scene point on screen (y down), as unit vectors.
 * x runs down to the right, y down to the left, z straight up.
 */
export function axes(angle = ISOMETRIC): { x: Point; y: Point; z: Point } {
  const a = (angle * Math.PI) / 180;
  return { x: { x: Math.cos(a), y: Math.sin(a) }, y: { x: -Math.cos(a), y: Math.sin(a) }, z: { x: 0, y: -1 } };
}

/**
 * The matrix for a plane. Both columns are unit vectors, as Figma requires of a relativeTransform:
 * the layer is sheared, never scaled, so lengths along the axes stay true.
 * - top: the layer lies on the ground, its width along x and its height along y.
 * - left: the layer stands on the left face, its width along x and its height straight down.
 * - right: the layer stands on the right face, its width rising to the right and its height straight down.
 */
export function planeMatrix(plane: Plane, angle = ISOMETRIC): Matrix2 {
  const ax = axes(angle);
  if (plane === 'top') return [[ax.x.x, ax.y.x], [ax.x.y, ax.y.y]];
  if (plane === 'left') return [[ax.x.x, 0], [ax.x.y, 1]];
  return [[ax.x.x, 0], [-ax.x.y, 1]];
}

export function applyMatrix(m: Matrix2, p: Point): Point {
  return { x: m[0][0] * p.x + m[0][1] * p.y, y: m[1][0] * p.x + m[1][1] * p.y };
}

export function applyAffine(t: Affine, p: Point): Point {
  return { x: t[0][0] * p.x + t[0][1] * p.y + t[0][2], y: t[1][0] * p.x + t[1][1] * p.y + t[1][2] };
}

/** Where the middle of a w by h layer lands under a transform. */
export function affineCentre(t: Affine, w: number, h: number): Point {
  return applyAffine(t, { x: w / 2, y: h / 2 });
}

/** The full transform that applies a matrix to a w by h layer while keeping its middle where it is. */
export function aboutCentre(m: Matrix2, w: number, h: number, middle: Point): Affine {
  const c = applyMatrix(m, { x: w / 2, y: h / 2 });
  return [
    [m[0][0], m[0][1], middle.x - c.x],
    [m[1][0], m[1][1], middle.y - c.y],
  ];
}

/** The box around a w by h layer once a matrix has turned or sheared it, measured from where the layer's origin lands. */
export function spread(m: Matrix2, w: number, h: number): { x: number; y: number; w: number; h: number } {
  const xs = [0, m[0][0] * w, m[0][1] * h, m[0][0] * w + m[0][1] * h];
  const ys = [0, m[1][0] * w, m[1][1] * h, m[1][0] * w + m[1][1] * h];
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

export interface Face {
  name: string;
  /** Size of the rectangle before it is transformed. */
  w: number;
  h: number;
  matrix: Matrix2;
  /** Where the rectangle's own origin goes, measured from the projected layer's origin. */
  origin: Point;
  /** Multiplier for the layer's fill colour. Below 1 is darker. */
  shade: number;
}

/**
 * The two side faces that turn a projected layer into a slab of the given depth.
 * A layer on the top plane grows downward; a layer on a wall grows backward, away from the viewer.
 * Every face is a plain rectangle on one of the other two planes, so it stays easy to edit.
 */
export function extrudeFaces(plane: Plane, w: number, h: number, depth: number, angle = ISOMETRIC): Face[] {
  const m = planeMatrix(plane, angle);
  const at = (x: number, y: number) => applyMatrix(m, { x, y });
  const ax = axes(angle);
  const top = planeMatrix('top', angle);
  const left = planeMatrix('left', angle);
  const right = planeMatrix('right', angle);
  if (plane === 'top') {
    // The two front edges meet at the corner nearest the viewer. Each face hangs straight down from one of them.
    return [
      { name: 'Left face', w, h: depth, matrix: left, origin: at(0, h), shade: 0.82 },
      { name: 'Right face', w: h, h: depth, matrix: right, origin: at(w, h), shade: 0.64 },
    ];
  }
  if (plane === 'left') {
    // Depth runs back along the scene's y axis, which points up and to the right on screen.
    const back = { x: -ax.y.x * depth, y: -ax.y.y * depth };
    const corner = at(w, 0);
    return [
      { name: 'Top face', w, h: depth, matrix: top, origin: back, shade: 0.82 },
      { name: 'Right face', w: depth, h, matrix: right, origin: corner, shade: 0.64 },
    ];
  }
  // Right plane: depth runs back along the scene's x axis, up and to the left on screen.
  const back = { x: -ax.x.x * depth, y: -ax.x.y * depth };
  const corner = at(w, 0);
  return [
    { name: 'Top face', w: depth, h: w, matrix: top, origin: { x: corner.x + back.x, y: corner.y + back.y }, shade: 0.82 },
    { name: 'Left face', w: depth, h, matrix: left, origin: back, shade: 0.64 },
  ];
}

/** The radius of each corner along x and y, clockwise from the top left. Half the size on all four makes an ellipse. */
export type Rounding = ReadonlyArray<readonly [number, number]>;

/** Corner radii as they are drawn: two that do not fit on one side shrink together. Null when every corner is square. */
export function roundingOf(w: number, h: number, radii: ReadonlyArray<number>): Rounding | null {
  if (Math.max(...radii) < 0.5) return null;
  const [tl, tr, br, bl] = radii;
  const fit = Math.min(1, w / Math.max(0.01, tl + tr, bl + br), h / Math.max(0.01, tl + bl, tr + br));
  return radii.map((r) => [r * fit, r * fit] as const);
}

/** A side of a slab with round corners, as a path measured from the projected layer's origin. */
export interface RoundSide {
  name: string;
  d: string;
  /** Points that enclose the path. */
  hull: Point[];
  shade: number;
}

interface Piece {
  /** The control points of a curve. A straight piece has none. */
  bend: [Point, Point] | null;
  to: Point;
}

/**
 * The two sides of a slab whose layer has round corners, or is an ellipse. They follow its outline, from where it turns
 * out of sight at one end to where it does at the other, and meet in the middle of the corner nearest the viewer.
 */
export function roundSides(plane: Plane, w: number, h: number, round: Rounding, depth: number, angle = ISOMETRIC): RoundSide[] {
  const m = planeMatrix(plane, angle);
  const ax = axes(angle);
  const back = plane === 'top' ? { x: 0, y: depth } : plane === 'left' ? { x: -ax.y.x * depth, y: -ax.y.y * depth } : { x: -ax.x.x * depth, y: -ax.x.y * depth };
  // The same direction in the layer's own space, where the outline is made of quarter ellipses and straight lines.
  const det = m[0][0] * m[1][1] - m[0][1] * m[1][0];
  const way = { x: (m[1][1] * back.x - m[0][1] * back.y) / det, y: (m[0][0] * back.y - m[1][0] * back.x) / det };
  const middle = plane === 'top' ? 2 : plane === 'left' ? 1 : 0;

  const quarter = Math.PI / 2;
  const startOf = (corner: number) => Math.PI + corner * quarter;
  const arc = (corner: number, from: number, to: number): { start: Point; piece: Piece } => {
    const [rx, ry] = round[corner];
    const cx = corner === 0 || corner === 3 ? rx : w - rx;
    const cy = corner < 2 ? ry : h - ry;
    const at = (t: number): Point => ({ x: cx + rx * Math.cos(t), y: cy + ry * Math.sin(t) });
    const k = (4 / 3) * Math.tan((to - from) / 4);
    const [a, b] = [at(from), at(to)];
    const c1 = { x: a.x - k * rx * Math.sin(from), y: a.y + k * ry * Math.cos(from) };
    const c2 = { x: b.x + k * rx * Math.sin(to), y: b.y - k * ry * Math.cos(to) };
    return { start: a, piece: { bend: [c1, c2], to: b } };
  };
  /** Where the outline runs along the depth in this corner, which is the last of it that can be seen. */
  const edgeOf = (corner: number): number => {
    const [rx, ry] = round[corner];
    const start = startOf(corner);
    if (rx < 0.01 || ry < 0.01) return start + quarter / 2;
    const t = Math.atan2(-way.x / rx, way.y / ry);
    for (const v of [t, t + Math.PI, t + Math.PI * 2, t + Math.PI * 3]) if (v >= start - 1e-6 && v <= start + quarter + 1e-6) return v;
    return start + quarter / 2;
  };

  const before = (middle + 3) % 4;
  const after = (middle + 1) % 4;
  const half = startOf(middle) + quarter / 2;
  const [a, b1, b2, c] = [
    arc(before, edgeOf(before), startOf(before) + quarter),
    arc(middle, startOf(middle), half),
    arc(middle, half, startOf(middle) + quarter),
    arc(after, startOf(after), edgeOf(after)),
  ];
  const line = (to: Point): Piece => ({ bend: null, to });
  const chains = [
    { start: a.start, pieces: [a.piece, line(b1.start), b1.piece] },
    { start: b2.start, pieces: [b2.piece, line(c.start), c.piece] },
  ];

  const near = (p: Point) => applyMatrix(m, p);
  const far = (p: Point) => {
    const q = near(p);
    return { x: q.x + back.x, y: q.y + back.y };
  };
  const s = (p: Point) => `${f(p.x)} ${f(p.y)}`;
  const drawn = chains.map(({ start, pieces }) => {
    const hull: Point[] = [near(start), far(start)];
    let d = `M${s(near(start))}`;
    for (const { bend, to } of pieces) {
      d += bend ? `C${s(near(bend[0]))} ${s(near(bend[1]))} ${s(near(to))}` : `L${s(near(to))}`;
      for (const p of [...(bend || []), to]) hull.push(near(p), far(p));
    }
    d += `L${s(far(pieces[pieces.length - 1].to))}`;
    for (let i = pieces.length - 1; i >= 0; i--) {
      const { bend } = pieces[i];
      const to = i === 0 ? start : pieces[i - 1].to;
      d += bend ? `C${s(far(bend[1]))} ${s(far(bend[0]))} ${s(far(to))}` : `L${s(far(to))}`;
    }
    return { d: `${d}Z`, hull };
  });
  // The flat faces come in this order too, with the lighter one first.
  const [light, dark] = extrudeFaces(plane, w, h, depth, angle);
  const lit = plane === 'left' ? drawn : [drawn[1], drawn[0]];
  return [
    { name: light.name, shade: light.shade, ...lit[0] },
    { name: dark.name, shade: dark.shade, ...lit[1] },
  ];
}

/** The four corners of a face on screen, relative to the projected layer's origin. */
export function faceCorners(face: Face): Point[] {
  const corner = (x: number, y: number): Point => {
    const p = applyMatrix(face.matrix, { x, y });
    return { x: p.x + face.origin.x, y: p.y + face.origin.y };
  };
  return [corner(0, 0), corner(face.w, 0), corner(face.w, face.h), corner(0, face.h)];
}

/** A darker (or lighter) version of a colour: every channel multiplied by the factor. */
export function shade(color: RGB, factor: number): RGB {
  const c = (v: number) => Math.min(1, Math.max(0, v * factor));
  return { r: c(color.r), g: c(color.g), b: c(color.b) };
}

/** True when a matrix read back from a layer matches a plane, within rounding. */
export function sameMatrix(a: Matrix2, b: Matrix2): boolean {
  return Math.abs(a[0][0] - b[0][0]) < 1e-3 && Math.abs(a[0][1] - b[0][1]) < 1e-3 && Math.abs(a[1][0] - b[1][0]) < 1e-3 && Math.abs(a[1][1] - b[1][1]) < 1e-3;
}

/** The colour side faces start from when a layer has no solid fill. */
export const PLAIN: RGB = { r: 0.76, g: 0.78, b: 0.82 };

/** The colour of a side face: a darker shade of the layer, or the chosen side colour with the second side a step darker. */
export function sideColour(face: Pick<Face, 'shade'>, layer: RGB, chosen: RGB | null): RGB {
  return chosen ? shade(chosen, face.shade / 0.82) : shade(layer, face.shade);
}

export interface Box {
  /** Along the left face, along the right face, and straight up. */
  w: number;
  d: number;
  h: number;
}

interface Size {
  w: number;
  h: number;
}

/**
 * A box that three layers can cover: the left layer gives its width and height, the right one its depth once it is as
 * tall as the left. With `equal` every edge is as long as the left layer is wide.
 */
export function boxFrom(left: Size, right: Size, equal: boolean): Box {
  const w = Math.max(1, left.w);
  if (equal) return { w, d: w, h: w };
  const h = Math.max(1, left.h);
  return { w, d: Math.max(1, (right.w * h) / Math.max(0.01, right.h)), h };
}

/** The three visible faces of a box, joined at their edges, measured from the top face's own origin. */
export function boxFaces(box: Box, angle = ISOMETRIC): Face[] {
  return [{ name: 'Top', w: box.w, h: box.d, matrix: planeMatrix('top', angle), origin: { x: 0, y: 0 }, shade: 1 }].concat(
    extrudeFaces('top', box.w, box.d, box.h, angle).map((face) => ({ ...face, name: face.name.split(' ')[0] })),
  );
}

/** How a layer is scaled and moved to cover a face, keeping its proportions, and the share of it that is cut off. */
export function cover(layer: Size, face: Size): { scale: number; x: number; y: number; cropped: number } {
  const lw = Math.max(0.01, layer.w);
  const lh = Math.max(0.01, layer.h);
  const scale = Math.max(face.w / lw, face.h / lh);
  return { scale, x: (face.w - lw * scale) / 2, y: (face.h - lh * scale) / 2, cropped: Math.max(0, 1 - (face.w * face.h) / (lw * scale * lh * scale)) };
}

/** How dark the shadow over each face of a box is. */
export const SHADOW: Record<string, number> = { Top: 0, Left: 0.12, Right: 0.28 };

export interface GridOptions {
  width: number;
  height: number;
  /** The length of a cell's edge in px. */
  spacing: number;
  angle: number;
  /** Lines straight up as well, for drawing walls. */
  upright: boolean;
}

/** The most lines in one grid. Closer lines than this allows would only be a grey area. */
export const MOST_LINES = 1200;

/** An isometric grid as one path. Every line runs from edge to edge of the box, and lines meet in the middle of it. */
export function gridPath(o: GridOptions): { d: string; lines: number } {
  const a = (o.angle * Math.PI) / 180;
  const slope = Math.tan(a);
  const cx = o.width / 2;
  const cy = o.height / 2;
  const reach = cx * slope + cy;
  // Between two lines of one direction: how far apart they cross an upright line, and how far apart the uprights are.
  let step = Math.max(1, o.spacing) * 2 * Math.sin(a);
  let across = Math.max(1, o.spacing) * Math.cos(a);
  const wanted = (4 * reach) / step + (o.upright ? o.width / across : 0);
  if (wanted > MOST_LINES) {
    step *= wanted / MOST_LINES;
    across *= wanted / MOST_LINES;
  }
  const parts: string[] = [];
  const count = Math.floor(reach / step);
  for (let k = -count; k <= count; k++) {
    for (const turn of [1, -1]) {
      // The line y = cy + k * step + turn * slope * (x - cx), cut to the box.
      const c = cy + k * step;
      const at = (y: number) => cx + (y - c) / (turn * slope);
      const x0 = Math.max(0, Math.min(at(0), at(o.height)));
      const x1 = Math.min(o.width, Math.max(at(0), at(o.height)));
      if (x1 - x0 < 0.5) continue;
      parts.push(`M${f(x0)} ${f(c + turn * slope * (x0 - cx))}L${f(x1)} ${f(c + turn * slope * (x1 - cx))}`);
    }
  }
  if (o.upright) {
    const side = Math.floor(cx / across);
    for (let k = -side; k <= side; k++) parts.push(`M${f(cx + k * across)} 0V${f(o.height)}`);
  }
  return { d: parts.join(''), lines: parts.length };
}

export function gridSvg(o: GridOptions, colour: string, weight: number): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${f(o.width)}" height="${f(o.height)}" viewBox="0 0 ${f(o.width)} ${f(o.height)}"><path d="${gridPath(o).d}" fill="none" stroke="${colour}" stroke-width="${f(weight)}"/></svg>`;
}

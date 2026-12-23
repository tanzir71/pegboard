// The affine matrices that place a flat layer on an isometric plane, and the side faces that give it depth.
// No ES2018+ library calls here: this file is bundled into the sandbox.
import type { RGB } from '@ofp/shared';
import type { Point } from './geometry';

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

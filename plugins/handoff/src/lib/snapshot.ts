// The plain JSON picture of a layer tree. The sandbox writes it (tools/snapshot.main.ts) and Code, Inspect,
// Specs and Email read it, so everything after the read is pure and can be unit tested.
// Types plus small pure helpers only: no figma, no DOM.
import type { RGBA } from '@ofp/shared';

/** What a layer can become in markup. Vectors cannot be expressed and are exported or left as a box. */
export type SnapKind = 'frame' | 'group' | 'rect' | 'ellipse' | 'line' | 'text' | 'vector';
export type Sizing = 'fixed' | 'hug' | 'fill';

export interface SnapStop {
  /** 0 to 1 along the gradient. */
  position: number;
  color: RGBA;
  /** Name of the variable bound to this stop, such as "brand/500". */
  variable?: string;
}

export type SnapPaint =
  /** Paint opacity is folded into color.a. */
  | { kind: 'solid'; color: RGBA; variable?: string }
  /** angle is a CSS angle in degrees (0 points up, 90 points right); only meaningful for linear gradients. */
  | { kind: 'gradient'; type: 'linear' | 'radial' | 'angular' | 'diamond'; angle: number; stops: SnapStop[]; opacity: number }
  /** A marker only: the pixels stay in Figma. */
  | { kind: 'image'; scaleMode: 'fill' | 'fit' | 'crop' | 'tile'; opacity: number }
  /** Video, pattern and anything newer. */
  | { kind: 'other'; type: string };

export interface SnapSides {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface SnapCorners {
  tl: number;
  tr: number;
  br: number;
  bl: number;
}

export interface SnapStroke {
  /** Bottom to top, visible paints only. */
  paints: SnapPaint[];
  weights: SnapSides;
  align: 'inside' | 'center' | 'outside';
  dashed: boolean;
  /** Paint style name. */
  style?: string;
}

export interface SnapEffect {
  /** 'other' is an effect CSS cannot draw (noise, texture, glass). It is listed, never converted. */
  kind: 'drop-shadow' | 'inner-shadow' | 'layer-blur' | 'background-blur' | 'other';
  /** For 'other': what Figma calls it, in lower case. */
  label?: string;
  /** Shadows only. */
  color?: RGBA;
  x: number;
  y: number;
  /** Figma's blur radius. */
  blur: number;
  spread: number;
  variable?: string;
}

export interface SnapLayout {
  /** 'none' means children sit at fixed positions. */
  mode: 'none' | 'row' | 'column' | 'grid';
  wrap: boolean;
  /** Space between children along the main axis. */
  gap: number;
  /** Space between wrapped lines, or between grid rows. */
  crossGap: number;
  padding: SnapSides;
  /** Main axis. 'between' is Figma's "auto" spacing. */
  justify: 'start' | 'center' | 'end' | 'between';
  /** Cross axis. */
  align: 'start' | 'center' | 'end' | 'baseline';
  /** Wrapped lines are spread across the cross axis. */
  spreadLines: boolean;
  /** Grid only. */
  columns: number;
}

export type SnapLineHeight = { unit: 'auto' } | { unit: 'px' | 'percent'; value: number };

export interface SnapText {
  characters: string;
  fontFamily: string;
  /** Figma's style name, such as "Semi Bold Italic". */
  fontStyle: string;
  fontWeight: number;
  italic: boolean;
  fontSize: number;
  lineHeight: SnapLineHeight;
  letterSpacing: { unit: 'px' | 'percent'; value: number };
  alignH: 'left' | 'center' | 'right' | 'justify';
  alignV: 'top' | 'center' | 'bottom';
  textCase: 'none' | 'upper' | 'lower' | 'title' | 'small-caps';
  decoration: 'none' | 'underline' | 'strikethrough';
  /** Ends with an ellipsis when it does not fit. */
  truncate: boolean;
  /** 0 when there is no limit. */
  maxLines: number;
  /** Text style name. */
  style?: string;
}

export interface SnapNode {
  id: string;
  /** Figma's node type, such as FRAME or INSTANCE. */
  type: string;
  kind: SnapKind;
  name: string;
  /** Position relative to the parent layer. */
  x: number;
  y: number;
  width: number;
  height: number;
  /** Position on the page, for measuring between layers. */
  pageX: number;
  pageY: number;
  /** Degrees, counter-clockwise as Figma shows it. */
  rotation: number;
  sizing: { horizontal: Sizing; vertical: Sizing };
  /** Sits at a fixed position even though its parent has auto-layout. */
  absolute: boolean;
  layout: SnapLayout;
  /** Bottom to top, visible paints only. */
  fills: SnapPaint[];
  /** Paint style name. */
  fillStyle?: string;
  stroke: SnapStroke | null;
  radius: SnapCorners;
  opacity: number;
  /** A CSS mix-blend-mode keyword; 'normal' when nothing special. */
  blend: string;
  effects: SnapEffect[];
  effectStyle?: string;
  clips: boolean;
  text?: SnapText;
  /**
   * Number fields bound to variables: field to variable name, for example { gap: "space/4" }.
   * Fields: width, height, gap, crossGap, paddingTop, paddingRight, paddingBottom, paddingLeft, radius, strokeWeight, opacity.
   */
  bound: Record<string, string>;
  /** Properties that had several values in one layer. The first one was kept. */
  mixed: string[];
  children: SnapNode[];
}

export interface Snapshot {
  root: SnapNode;
  /** Layers in the snapshot. */
  count: number;
  /** True when the tree was cut off at the layer limit. */
  truncated: boolean;
}

export const NO_SIDES: SnapSides = { top: 0, right: 0, bottom: 0, left: 0 };

export function blankLayout(): SnapLayout {
  return { mode: 'none', wrap: false, gap: 0, crossGap: 0, padding: { top: 0, right: 0, bottom: 0, left: 0 }, justify: 'start', align: 'start', spreadLines: false, columns: 0 };
}

/** A complete node with neutral values. The sandbox, the tests and the samples all start from this. */
export function blankNode(over: Partial<SnapNode> = {}): SnapNode {
  const base: SnapNode = {
    id: '',
    type: 'FRAME',
    kind: 'frame',
    name: '',
    x: 0,
    y: 0,
    width: 0,
    height: 0,
    pageX: 0,
    pageY: 0,
    rotation: 0,
    sizing: { horizontal: 'fixed', vertical: 'fixed' },
    absolute: false,
    layout: blankLayout(),
    fills: [],
    stroke: null,
    radius: { tl: 0, tr: 0, br: 0, bl: 0 },
    opacity: 1,
    blend: 'normal',
    effects: [],
    clips: false,
    bound: {},
    mixed: [],
    children: [],
  };
  return Object.assign(base, over);
}

export function blankText(over: Partial<SnapText> = {}): SnapText {
  const base: SnapText = {
    characters: '',
    fontFamily: 'Inter',
    fontStyle: 'Regular',
    fontWeight: 400,
    italic: false,
    fontSize: 12,
    lineHeight: { unit: 'auto' },
    letterSpacing: { unit: 'percent', value: 0 },
    alignH: 'left',
    alignV: 'top',
    textCase: 'none',
    decoration: 'none',
    truncate: false,
    maxLines: 0,
  };
  return Object.assign(base, over);
}

/** Round to two decimals so sub-pixel noise from the canvas does not reach the output. */
export function round2(value: number): number {
  const r = Math.round(value * 100) / 100;
  return Object.is(r, -0) ? 0 : r;
}

const WEIGHTS: Array<[RegExp, number]> = [
  [/thin|hairline/, 100],
  [/extralight|ultralight/, 200],
  [/semibold|demibold/, 600],
  [/extrabold|ultrabold/, 800],
  [/black|heavy/, 900],
  [/light/, 300],
  [/medium/, 500],
  [/bold/, 700],
];

/** The CSS weight a font style name stands for: "Semi Bold Italic" is 600. Unknown names are 400. */
export function weightFromStyle(style: string): number {
  const key = style.toLowerCase().replace(/[\s_-]+/g, '');
  for (const [pattern, weight] of WEIGHTS) if (pattern.test(key)) return weight;
  return 400;
}

export function isItalicStyle(style: string): boolean {
  return /italic|oblique/i.test(style);
}

/**
 * The CSS angle of a linear gradient from Figma's gradient transform.
 * The transform maps the layer's unit square onto gradient space, where colour runs along x from 0 to 1.
 * Inverting it gives the start and end handles; their direction in pixels is the angle.
 */
export function gradientAngle(transform: ReadonlyArray<ReadonlyArray<number>>, width: number, height: number): number {
  const a = transform[0][0];
  const b = transform[0][1];
  const tx = transform[0][2];
  const c = transform[1][0];
  const d = transform[1][1];
  const ty = transform[1][2];
  const det = a * d - b * c;
  if (Math.abs(det) < 1e-9) return 180;
  const point = (u: number, v: number) => ({ x: (d * (u - tx) - b * (v - ty)) / det, y: (a * (v - ty) - c * (u - tx)) / det });
  const start = point(0, 0.5);
  const end = point(1, 0.5);
  const dx = (end.x - start.x) * (width || 1);
  const dy = (end.y - start.y) * (height || 1);
  const deg = Math.round((Math.atan2(dx, -dy) * 180) / Math.PI);
  return ((deg % 360) + 360) % 360;
}

/** Depth-first visit of a snapshot tree, parents before children. */
export function eachNode(root: SnapNode, visit: (node: SnapNode, parent: SnapNode | null, depth: number) => void): void {
  const step = (node: SnapNode, parent: SnapNode | null, depth: number) => {
    visit(node, parent, depth);
    for (const child of node.children) step(child, node, depth + 1);
  };
  step(root, null, 0);
}

export function countNodes(root: SnapNode): number {
  let n = 0;
  eachNode(root, () => n++);
  return n;
}

export function isAutoLayout(node: SnapNode): boolean {
  return node.layout.mode !== 'none';
}

/** True when the parent's auto-layout decides where this child goes. */
export function inFlow(node: SnapNode, parent: SnapNode | null): boolean {
  return parent !== null && isAutoLayout(parent) && !node.absolute;
}

/** The top-most solid paint, which is the colour a person sees when fills are stacked. */
export function topSolid(paints: ReadonlyArray<SnapPaint>): Extract<SnapPaint, { kind: 'solid' }> | null {
  for (let i = paints.length - 1; i >= 0; i--) {
    const p = paints[i];
    if (p.kind === 'solid') return p;
  }
  return null;
}

export function hasImageFill(node: SnapNode): boolean {
  return node.fills.some((p) => p.kind === 'image');
}

export function sidesEqual(s: SnapSides): boolean {
  return s.top === s.right && s.right === s.bottom && s.bottom === s.left;
}

export function cornersEqual(c: SnapCorners): boolean {
  return c.tl === c.tr && c.tr === c.br && c.br === c.bl;
}

export function hasStroke(node: SnapNode): boolean {
  const s = node.stroke;
  return s !== null && s.paints.length > 0 && (s.weights.top > 0 || s.weights.right > 0 || s.weights.bottom > 0 || s.weights.left > 0);
}

/** "Row", "Column", "Wrapping row", "Grid" or "None", for readouts. */
export function layoutLabel(layout: SnapLayout): string {
  if (layout.mode === 'none') return 'None';
  if (layout.mode === 'grid') return 'Grid';
  const base = layout.mode === 'row' ? 'row' : 'column';
  return layout.wrap ? `Wrapping ${base}` : base.charAt(0).toUpperCase() + base.slice(1);
}

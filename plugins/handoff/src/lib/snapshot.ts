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
  | { kind: 'gradient'; type: 'linear' | 'radial' | 'angular' | 'diamond'; angle: number; reach?: GradientPlace['reach']; oval?: GradientPlace['oval']; stops: SnapStop[]; opacity: number }
  /** A marker only: the pixels stay in Figma until a tool asks for them by hash. */
  | {
      kind: 'image';
      scaleMode: 'fill' | 'fit' | 'crop' | 'tile';
      opacity: number;
      hash?: string;
      /** Moved, turned or colour-corrected in Figma, so the original file is not what the layer shows. */
      edited?: boolean;
      /** Tile only: how large one tile is drawn, 1 being the picture's own size. */
      tile?: number;
    }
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
  /** The stroke pushes the content in, as a CSS border does. Figma leaves this off unless asked. */
  inLayout?: boolean;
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
  /** Grid only: CSS track sizes, when they are not all equal shares. */
  columnTracks?: string[];
  rowTracks?: string[];
  /** Children that overlap lie the other way round: the first one on top. */
  firstOnTop?: true;
}

/** Where a child sits in a grid. Counted from 1, as CSS does. */
export interface SnapCell {
  column: number;
  row: number;
  columnSpan: number;
  rowSpan: number;
  /** Where a layer smaller than its cell sits. The start when left out. */
  alignX?: 'center' | 'end';
  alignY?: 'center' | 'end';
  /** Lands in this cell on its own, see tidyCells. */
  flows?: true;
}

/** Smallest and largest size, where the layer has one. */
export interface SnapLimits {
  minWidth?: number;
  maxWidth?: number;
  minHeight?: number;
  maxHeight?: number;
}

export type SnapLineHeight = { unit: 'auto' } | { unit: 'px' | 'percent'; value: number };

/** A stretch of text with one look. A text layer lists them only when it mixes several. */
export interface SnapRun {
  characters: string;
  fontFamily: string;
  fontStyle: string;
  fontWeight: number;
  italic: boolean;
  fontSize: number;
  lineHeight: SnapLineHeight;
  letterSpacing: { unit: 'px' | 'percent'; value: number };
  textCase: SnapText['textCase'];
  decoration: SnapText['decoration'];
  fill?: SnapPaint;
  /** A web address on this stretch. */
  link?: string;
}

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
  /** Present when the layer mixes styles. The other fields then hold the first character's look. */
  runs?: SnapRun[];
  /** Every line is an item of a list. */
  list?: 'ordered' | 'unordered';
}

/** One component property as this instance has it set. */
export interface SnapProp {
  /** Without the "#12:3" Figma puts behind it. */
  name: string;
  type: 'variant' | 'boolean' | 'text' | 'swap';
  value: string | boolean;
}

export interface SnapInstance {
  /** The component set, or the component when it has no variants. Instances with the same key are the same component. */
  key: string;
  name: string;
  props: SnapProp[];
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
   * Fields: width, height, gap, crossGap, paddingTop, paddingRight, paddingBottom, paddingLeft, radius, strokeWeight, opacity,
   * minWidth, maxWidth, minHeight, maxHeight, and on text fontSize, lineHeight, letterSpacing, fontFamily, fontWeight.
   */
  bound: Record<string, string>;
  /** Properties that had several values in one layer. The first one was kept. */
  mixed: string[];
  children: SnapNode[];
  // Everything below is left out when there is nothing to say.
  limits?: SnapLimits;
  cell?: SnapCell;
  /** Which edges a layer at a fixed position holds on to, when that is not the top left corner. */
  pin?: { right?: boolean; bottom?: boolean };
  /** A turned layer as it looks: the upright box around it, relative to the parent. A picture of the layer has this size. */
  art?: { x: number; y: number; width: number; height: number };
  /**
   * A line has no thickness in Figma's layout. Its stroke lies on one side: above or left of it (`before`), or below or
   * right of it. An `upright` line runs from top to bottom.
   */
  line?: { upright: boolean; before: boolean };
  instance?: SnapInstance;
  /** The component properties that control this layer, by name. */
  refs?: { text?: string; visible?: string; swap?: string };
  /** A web address from a prototype link or the text itself. */
  link?: string;
  /** The frame a prototype link leads to. */
  goesTo?: string;
  /** What a picture shows, from a note or an annotation that starts with "Alt:". */
  alt?: string;
}

/** A variable the layer uses, with what it is worth in every mode. */
export interface SnapVariable {
  name: string;
  type: 'color' | 'number' | 'string' | 'boolean';
  collection: string;
  /** In the order of the collection. The first is the default mode. */
  modes: Array<{ id: string; name: string; value: RGBA | number | string | boolean; /** The variable this one points at. */ alias?: string }>;
  /** The collection, for setting a mode on a frame. */
  collectionId: string;
}

export interface Snapshot {
  root: SnapNode;
  /** Layers in the snapshot. */
  count: number;
  /** True when the tree was cut off at the layer limit. */
  truncated: boolean;
  /** Every variable met on the way, by name. */
  variables?: SnapVariable[];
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

/** How a gradient lies in its layer, counted the way CSS counts it. */
export interface GradientPlace {
  angle: number;
  /** Linear: how far along the gradient the first and last corner of the layer are. Left out when they are at 0 and 1. */
  reach?: [number, number];
  /** Radial, angular and diamond: the middle and the two radii, as parts of the layer's size. Left out when centred and full size. */
  oval?: { x: number; y: number; rx: number; ry: number };
}

const degrees = (dx: number, dy: number): number => {
  const deg = Math.round((Math.atan2(dx, -dy) * 1800) / Math.PI) / 10;
  return deg < 0 ? Math.round((deg + 360) * 10) / 10 : deg + 0;
};
const round3 = (v: number): number => Math.round(v * 1000) / 1000 + 0;

/**
 * Figma's transform takes a point of the layer's unit square to gradient space. For a linear gradient the colour at a
 * point is a*x + b*y + c along the stops, so lines of one colour are only square to the handles when the layer is square.
 */
export function gradientPlace(type: 'linear' | 'radial' | 'angular' | 'diamond', transform: ReadonlyArray<ReadonlyArray<number>>, width: number, height: number): GradientPlace {
  const [a, b, tx] = transform[0];
  const [c, d, ty] = transform[1];
  const w = width || 1;
  const h = height || 1;
  if (type === 'linear') {
    if (Math.abs(a) < 1e-9 && Math.abs(b) < 1e-9) return { angle: 180 };
    const corners = [tx, a + tx, b + tx, a + b + tx];
    const reach: [number, number] = [round3(Math.min(...corners)), round3(Math.max(...corners))];
    const place: GradientPlace = { angle: degrees(a / w, b / h) };
    if (Math.abs(reach[0]) > 0.005 || Math.abs(reach[1] - 1) > 0.005) place.reach = reach;
    return place;
  }
  const det = a * d - b * c;
  if (Math.abs(det) < 1e-9) return { angle: 90 };
  // Back from gradient space: its middle, and the ends of its two radii.
  const x = (d * (0.5 - tx) - b * (0.5 - ty)) / det;
  const y = (a * (0.5 - ty) - c * (0.5 - tx)) / det;
  const one = { x: (0.5 * d) / det, y: (-0.5 * c) / det };
  const two = { x: (-0.5 * b) / det, y: (0.5 * a) / det };
  const r1 = Math.hypot(one.x * w, one.y * h);
  const r2 = Math.hypot(two.x * w, two.y * h);
  // CSS can only draw the oval upright, so the radius that runs more sideways is the horizontal one.
  const flat = Math.abs(one.x * w) >= Math.abs(one.y * h);
  const oval = { x: round3(x), y: round3(y), rx: round3((flat ? r1 : r2) / w), ry: round3((flat ? r2 : r1) / h) };
  const place: GradientPlace = { angle: degrees(one.x * w, one.y * h) };
  const centred = Math.abs(oval.x - 0.5) < 0.005 && Math.abs(oval.y - 0.5) < 0.005;
  if (!centred || (type !== 'angular' && (Math.abs(oval.rx - 0.5) > 0.005 || Math.abs(oval.ry - 0.5) > 0.005))) place.oval = oval;
  return place;
}

/** The stops of a linear gradient as CSS counts them, from the first corner to the last. */
export function cornerStops(paint: { stops: ReadonlyArray<SnapStop>; reach?: [number, number] }): SnapStop[] {
  const [from, to] = paint.reach || [0, 1];
  return paint.stops.map((s) => ({ ...s, position: Math.round(((s.position - from) / (to - from)) * 10000) / 10000 + 0 }));
}

/** The same picture with every stop between 0 and 1, for code that takes nothing outside them. */
export function trimStops(stops: ReadonlyArray<SnapStop>): SnapStop[] {
  if (stops.length === 0 || stops.every((s) => s.position >= 0 && s.position <= 1)) return stops.slice();
  const at = (position: number): SnapStop => {
    const after = stops.findIndex((s) => s.position >= position);
    if (after === -1) return { ...stops[stops.length - 1], position };
    if (after === 0) return { ...stops[0], position };
    const a = stops[after - 1];
    const b = stops[after];
    const k = (position - a.position) / (b.position - a.position || 1);
    const mix = (x: number, y: number) => x + (y - x) * k;
    return { position, color: { r: mix(a.color.r, b.color.r), g: mix(a.color.g, b.color.g), b: mix(a.color.b, b.color.b), a: mix(a.color.a, b.color.a) } };
  };
  return [at(0), ...stops.filter((s) => s.position > 0 && s.position < 1), at(1)];
}

/** A line under a paragraph runs under everything in it and no span can take it off again, so only a line under all of it belongs to the layer. */
export function wholeDecoration(t: SnapText): SnapText['decoration'] {
  return t.runs && t.runs.some((r) => r.decoration !== t.decoration) ? 'none' : t.decoration;
}

/**
 * Marks the cells of a grid that sit where they would land on their own, row by row. When all of them do, none needs
 * its column and row written down.
 */
export function tidyCells(children: ReadonlyArray<SnapNode>, columns: number): void {
  const cells = children.filter((c) => c.cell && !c.absolute).map((c) => c.cell as SnapCell);
  const taken: Record<string, true> = {};
  let row = 1;
  let column = 1;
  for (const cell of cells) {
    const free = () => {
      if (column + cell.columnSpan - 1 > columns) return false;
      for (let r = 0; r < cell.rowSpan; r++) for (let c = 0; c < cell.columnSpan; c++) if (taken[`${row + r}:${column + c}`]) return false;
      return true;
    };
    if (cell.columnSpan > columns) return;
    while (!free()) {
      column++;
      if (column > columns) {
        column = 1;
        row++;
      }
    }
    if (cell.row !== row || cell.column !== column) return;
    for (let r = 0; r < cell.rowSpan; r++) for (let c = 0; c < cell.columnSpan; c++) taken[`${row + r}:${column + c}`] = true;
  }
  for (const cell of cells) cell.flows = true;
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

/**
 * True for a frame or group that only holds artwork, such as an icon drawn from three paths: no text, no picture,
 * no look of its own. It is one picture to a developer, not a box with pieces in it.
 */
export function isArtwork(node: SnapNode): boolean {
  if (node.kind === 'vector') return true;
  if (node.kind !== 'frame' && node.kind !== 'group') return false;
  if (node.fills.length > 0 || node.effects.length > 0 || hasStroke(node) || node.children.length === 0) return false;
  if (isAutoLayout(node) && node.children.length > 1) return false;
  let drawn = 0;
  const only = (n: SnapNode): boolean =>
    n.children.every((c) => {
      if (c.kind === 'text' || hasImageFill(c)) return false;
      if (c.kind === 'vector') drawn++;
      return (c.kind !== 'frame' || c.fills.length === 0) && only(c);
    });
  return only(node) && drawn > 0;
}

/** A line as the thin box it looks like, for code that has boxes and no lines. Other layers come back as they are. */
export function lineAsBox(node: SnapNode): SnapNode {
  if (!node.line || !node.stroke) return node;
  const { upright } = node.line;
  const weight = node.stroke.weights.top;
  const sizing = upright ? { horizontal: 'fixed' as const, vertical: node.sizing.vertical } : { horizontal: node.sizing.horizontal, vertical: 'fixed' as const };
  return { ...node, kind: 'rect', fills: node.stroke.paints, stroke: null, width: upright ? weight : node.width, height: upright ? node.height : weight, sizing };
}

/** The size a layer takes up as a picture. */
export function pictureSize(node: SnapNode): { width: number; height: number } {
  return node.art || node;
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

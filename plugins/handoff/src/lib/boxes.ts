// Frames described as data: email blocks, spec sheets and note lists are put together here and drawn twice,
// small in the panel (LayerSketch) and for real on the canvas (tools/build.main.ts).
// arrange() does what auto-layout will do, with an estimate for text, so the panel can show it before it exists.
import { hexToRgb } from '@ofp/shared';
import { blankLayout, blankNode, blankText, type Sizing, type SnapNode, type SnapPaint, type SnapSides, type SnapText } from './snapshot';

export interface Box extends SnapNode {
  children: Box[];
  /** Id of a layer to copy into this place. The children are only there for the drawing in the panel. */
  copyOf?: string;
  /** What to set on the copy once it is there. */
  props?: Record<string, string | boolean>;
  /** Variable modes to hold this frame in. */
  modes?: Array<{ collection: string; mode: string }>;
}

export interface BoxOptions {
  name?: string;
  /** A number is fixed. Left out it hugs its content. */
  width?: number | 'fill';
  height?: number | 'fill';
  gap?: number;
  /** All sides, [vertical, horizontal] or [top, right, bottom, left]. */
  pad?: number | [number, number] | [number, number, number, number];
  fill?: string;
  stroke?: string;
  /** Sides that get the stroke. All of them unless said otherwise. */
  edges?: Array<keyof SnapSides>;
  dashed?: boolean;
  radius?: number;
  align?: 'start' | 'center' | 'end' | 'baseline';
  justify?: 'start' | 'center' | 'end' | 'between';
  opacity?: number;
}

export interface WordOptions {
  name?: string;
  size?: number;
  weight?: 400 | 500 | 600 | 700;
  color?: string;
  width?: number | 'fill';
  align?: 'left' | 'center' | 'right';
  lineHeight?: number;
  underline?: boolean;
  italic?: boolean;
  /** Cut off after this many lines. */
  lines?: number;
}

export const FONT = 'Inter';
const STYLE_NAMES: Record<number, string> = { 400: 'Regular', 500: 'Medium', 600: 'Semi Bold', 700: 'Bold' };

export function paint(hex: string): SnapPaint {
  const rgb = hexToRgb(hex) || { r: 0, g: 0, b: 0, a: 1 };
  return { kind: 'solid', color: { r: rgb.r, g: rgb.g, b: rgb.b, a: rgb.a } };
}

function sides(pad: BoxOptions['pad']): SnapSides {
  if (pad === undefined) return { top: 0, right: 0, bottom: 0, left: 0 };
  if (typeof pad === 'number') return { top: pad, right: pad, bottom: pad, left: pad };
  if (pad.length === 2) return { top: pad[0], right: pad[1], bottom: pad[0], left: pad[1] };
  return { top: pad[0], right: pad[1], bottom: pad[2], left: pad[3] };
}

const sizing = (v: number | 'fill' | undefined): Sizing => (v === undefined ? 'hug' : v === 'fill' ? 'fill' : 'fixed');

function base(o: BoxOptions, over: Partial<Box>): Box {
  const edges = o.edges || ['top', 'right', 'bottom', 'left'];
  const weight = (side: keyof SnapSides) => (edges.indexOf(side) !== -1 ? 1 : 0);
  const r = o.radius || 0;
  return blankNode({
    name: o.name || 'Frame',
    width: typeof o.width === 'number' ? o.width : 0,
    height: typeof o.height === 'number' ? o.height : 0,
    sizing: { horizontal: sizing(o.width), vertical: sizing(o.height) },
    fills: o.fill ? [paint(o.fill)] : [],
    stroke: o.stroke ? { paints: [paint(o.stroke)], weights: { top: weight('top'), right: weight('right'), bottom: weight('bottom'), left: weight('left') }, align: 'inside', dashed: o.dashed === true } : null,
    radius: { tl: r, tr: r, br: r, bl: r },
    opacity: o.opacity === undefined ? 1 : o.opacity,
    ...over,
  }) as Box;
}

function flow(mode: 'row' | 'column', o: BoxOptions, children: Box[]): Box {
  return base(o, { children, layout: { ...blankLayout(), mode, gap: o.gap || 0, padding: sides(o.pad), align: o.align || 'start', justify: o.justify || 'start' } });
}

export const column = (o: BoxOptions, children: Box[]): Box => flow('column', o, children);
export const row = (o: BoxOptions, children: Box[]): Box => flow('row', o, children);

/** A frame whose children sit where they say. It needs a size of its own. */
export function board(o: BoxOptions & { width: number; height: number }, children: Box[]): Box {
  return base(o, { children });
}

export function rect(o: BoxOptions): Box {
  return base({ ...o, name: o.name || 'Rectangle' }, { type: 'RECTANGLE', kind: 'rect' });
}

export function circle(size: number, o: BoxOptions = {}): Box {
  return base({ ...o, name: o.name || 'Ellipse', width: size, height: size, radius: size / 2 }, { type: 'ELLIPSE', kind: 'ellipse' });
}

export function words(characters: string, o: WordOptions = {}): Box {
  const size = o.size || 14;
  const weight = o.weight || 400;
  const text: SnapText = blankText({
    characters,
    fontFamily: FONT,
    fontStyle: o.italic ? (weight === 400 ? 'Italic' : `${STYLE_NAMES[weight]} Italic`) : STYLE_NAMES[weight],
    fontWeight: weight,
    italic: o.italic === true,
    fontSize: size,
    lineHeight: { unit: 'px', value: o.lineHeight || Math.round(size * 1.5) },
    alignH: o.align || 'left',
    decoration: o.underline ? 'underline' : 'none',
    truncate: !!o.lines,
    maxLines: o.lines || 0,
  });
  return blankNode({
    type: 'TEXT',
    kind: 'text',
    name: o.name || characters.split('\n')[0].slice(0, 60),
    width: typeof o.width === 'number' ? o.width : 0,
    sizing: { horizontal: sizing(o.width), vertical: 'hug' },
    fills: [paint(o.color || '#12181F')],
    text,
  }) as Box;
}

/** A place for a copy of a real layer. `drawing` is its snapshot, for the panel. */
export function copy(id: string, drawing: SnapNode | null, size: { width: number; height: number }, props?: Record<string, string | boolean>): Box {
  const out = blankNode({ type: 'COPY', name: drawing ? drawing.name : 'Copy', width: size.width, height: size.height, children: drawing ? [{ ...drawing, x: 0, y: 0, absolute: true }] : [] }) as Box;
  out.copyOf = id;
  if (props) out.props = props;
  return out;
}

/** Put a box at a fixed place inside a board, or on top of an auto-layout frame. */
export function at(x: number, y: number, box: Box): Box {
  return { ...box, x, y, absolute: true };
}

const NARROW = /[iljtfrI.,:;'|()[\]!/ ]/;
const WIDE = /[mwMW@%]/;

/** About how wide a line is. Close enough for a drawing; the canvas measures for itself. */
export function textWidth(characters: string, size: number, weight = 400): number {
  let em = 0;
  for (const c of characters) em += NARROW.test(c) ? 0.29 : WIDE.test(c) ? 0.87 : /[A-Z0-9]/.test(c) ? 0.65 : 0.56;
  return em * size * (weight >= 600 ? 1.04 : 1);
}

/** Lines a text takes at a width, breaking between words. Counts a little wide, so a drawing has room to spare and never too little. */
export function lineCount(characters: string, size: number, weight: number, width: number): number {
  let lines = 0;
  for (const paragraph of characters.split('\n')) {
    let at = 0;
    lines++;
    for (const word of paragraph.split(' ')) {
      const w = textWidth(word, size, weight) * 1.05;
      const space = at > 0 ? 0.29 * size : 0;
      if (at > 0 && at + space + w > width) {
        lines++;
        at = w;
      } else at += space + w;
    }
  }
  return lines;
}

function measure(node: Box, room: number): void {
  if (node.text) {
    const t = node.text;
    const line = t.lineHeight.unit === 'px' ? t.lineHeight.value : t.fontSize * 1.2;
    const natural = Math.ceil(Math.max(...t.characters.split('\n').map((l) => textWidth(l, t.fontSize, t.fontWeight))));
    if (node.sizing.horizontal === 'fill') node.width = Math.max(0, room);
    else if (node.sizing.horizontal === 'hug') node.width = natural;
    const count = node.sizing.horizontal === 'hug' ? t.characters.split('\n').length : lineCount(t.characters, t.fontSize, t.fontWeight, node.width);
    node.height = (t.maxLines > 0 ? Math.min(count, t.maxLines) : count) * line;
    return;
  }
  if (node.sizing.horizontal === 'fill') node.width = Math.max(0, room);
  const kids = node.children;
  if (node.copyOf || node.kind !== 'frame') return;
  const lay = node.layout;
  if (lay.mode !== 'row' && lay.mode !== 'column') {
    for (const child of kids) measure(child, node.width);
    return;
  }
  const flowing = kids.filter((c) => !c.absolute);
  for (const child of kids) if (child.absolute) measure(child, node.width);
  const p = lay.padding;
  const gaps = Math.max(0, flowing.length - 1) * lay.gap;
  const hugs = node.sizing.horizontal === 'hug';
  if (lay.mode === 'column') {
    // A hugging column is as wide as its widest child that has a width of its own; the rest then fill that.
    if (hugs) {
      for (const child of flowing) if (child.sizing.horizontal !== 'fill') measure(child, 0);
      node.width = Math.max(0, ...flowing.filter((c) => c.sizing.horizontal !== 'fill').map((c) => c.width)) + p.left + p.right;
    }
    for (const child of flowing) measure(child, node.width - p.left - p.right);
    if (node.sizing.vertical === 'hug') node.height = flowing.reduce((sum, c) => sum + c.height, 0) + gaps + p.top + p.bottom;
  } else {
    const filling = flowing.filter((c) => c.sizing.horizontal === 'fill');
    for (const child of flowing) if (child.sizing.horizontal !== 'fill') measure(child, 0);
    const used = flowing.filter((c) => c.sizing.horizontal !== 'fill').reduce((sum, c) => sum + c.width, 0) + gaps + p.left + p.right;
    if (hugs) node.width = used;
    for (const child of filling) measure(child, (node.width - used) / filling.length);
    if (node.sizing.vertical === 'hug') node.height = Math.max(0, ...flowing.map((c) => c.height)) + p.top + p.bottom;
  }
}

function place(node: Box, pageX: number, pageY: number): void {
  node.pageX = pageX;
  node.pageY = pageY;
  const lay = node.layout;
  if (!node.copyOf && (lay.mode === 'row' || lay.mode === 'column')) {
    const across = lay.mode === 'row';
    const flowing = node.children.filter((c) => !c.absolute);
    const p = lay.padding;
    for (const child of flowing) if (child.sizing.vertical === 'fill' && across) child.height = node.height - p.top - p.bottom;
    const inner = across ? node.width - p.left - p.right : node.height - p.top - p.bottom;
    const used = flowing.reduce((sum, c) => sum + (across ? c.width : c.height), 0);
    const between = lay.justify === 'between' && flowing.length > 1;
    const gap = between ? Math.max(0, (inner - used) / (flowing.length - 1)) : lay.gap;
    const total = used + gap * Math.max(0, flowing.length - 1);
    let main = (across ? p.left : p.top) + (lay.justify === 'center' ? (inner - total) / 2 : lay.justify === 'end' ? inner - total : 0);
    for (const child of flowing) {
      const free = across ? node.height - p.top - p.bottom - child.height : node.width - p.left - p.right - child.width;
      const cross = (across ? p.top : p.left) + (lay.align === 'center' ? free / 2 : lay.align === 'end' || lay.align === 'baseline' ? free : 0);
      child.x = across ? main : cross;
      child.y = across ? cross : main;
      main += (across ? child.width : child.height) + gap;
    }
  }
  for (const child of node.children) place(child, pageX + child.x, pageY + child.y);
}

let made = 0;

/** Works out every size and position, and gives each layer an id for the drawing. */
export function arrange(root: Box, room = 0): Box {
  measure(root, room);
  place(root, root.x, root.y);
  const number = (node: SnapNode) => {
    if (!node.id) node.id = `box-${++made}`;
    if (!(node as Box).copyOf) node.children.forEach(number);
  };
  number(root);
  return root;
}

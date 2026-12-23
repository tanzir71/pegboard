// Specs, pure side: where the redline markers go. Everything is in the frame's own coordinates
// (0,0 is its top-left corner); the sandbox only adds the frame's position on the page and draws.
import { hexToRgb, luminance, rgbToHex } from '@ofp/shared';
import { eachNode, round2, type SnapNode, type SnapPaint } from './snapshot';

export interface SpecOptions {
  /** Width and height lines outside the frame. */
  size: boolean;
  /** Padding and gap bands inside auto-layout frames. */
  spacing: boolean;
  /** How many levels of nested frames get spacing bands: 1 is the selected frame only. */
  depth: number;
}

export interface SpecBand {
  kind: 'padding' | 'gap';
  x: number;
  y: number;
  width: number;
  height: number;
  /** The spacing in pixels. */
  value: number;
}

export interface SpecLine {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SpecLabel {
  text: string;
  /** The point the label hangs from. */
  x: number;
  y: number;
  /** Which part of the label sits on that point. */
  anchorX: 'left' | 'center' | 'right';
  anchorY: 'top' | 'middle' | 'bottom';
}

export interface SpecPlan {
  /** Dimension lines and their end ticks, as thin rectangles. */
  lines: SpecLine[];
  bands: SpecBand[];
  labels: SpecLabel[];
  /** Auto-layout frames that got bands. */
  frames: number;
  /** Nested frames left alone because they are rotated. */
  rotated: number;
  /** True when the plan stopped at MAX_BANDS. */
  truncated: boolean;
}

/** How far outside the frame the dimension lines run. */
export const DIMENSION_OFFSET = 16;
/** Length of the tick at each end of a dimension line. */
export const TICK = 8;
/** Space between a dimension line and its label. */
export const LABEL_GAP = 4;
export const LINE_WEIGHT = 1;
export const MAX_BANDS = 600;

export const SPEC_COLOURS: ReadonlyArray<{ name: string; hex: string }> = [
  { name: 'Red', hex: '#E5484D' },
  { name: 'Blue', hex: '#0D7FE8' },
  { name: 'Plum', hex: '#6A4366' },
  { name: 'Green', hex: '#2E7A5A' },
  { name: 'Ink', hex: '#12181F' },
];

const label = (value: number) => String(round2(value));

/** About the size of a drawn label: 10 px digits with 4 px at the sides. */
const LABEL_HEIGHT = 16;
const labelWidth = (text: string) => text.length * 6.5 + 8;

/**
 * Where the number of a band goes. In the middle when it fits. A thin padding band pushes its number outwards and a
 * thin gap in a row hangs it below, so the numbers do not cover the words they stand next to.
 */
export function bandLabel(band: SpecBand, side: 'top' | 'right' | 'bottom' | 'left' | 'row' | 'column'): SpecLabel {
  const text = label(band.value);
  const middle: SpecLabel = { text, x: band.x + band.width / 2, y: band.y + band.height / 2, anchorX: 'center', anchorY: 'middle' };
  if (side === 'column') return middle;
  if (side === 'top') return band.height >= LABEL_HEIGHT ? middle : { ...middle, y: band.y + band.height, anchorY: 'bottom' };
  if (side === 'bottom') return band.height >= LABEL_HEIGHT ? middle : { ...middle, y: band.y, anchorY: 'top' };
  if (band.width >= labelWidth(text)) return middle;
  if (side === 'left') return { ...middle, x: band.x + band.width, anchorX: 'right' };
  if (side === 'right') return { ...middle, x: band.x, anchorX: 'left' };
  return { ...middle, y: band.y + band.height, anchorY: 'top' };
}

/** Which side of its frame a band is on, or the direction of the frame for a gap. */
function bandSide(node: SnapNode, band: SpecBand, ox: number, oy: number): 'top' | 'right' | 'bottom' | 'left' | 'row' | 'column' {
  if (band.kind === 'gap') return node.layout.mode === 'row' ? 'row' : 'column';
  if (band.width === node.width) return band.y === oy ? 'top' : 'bottom';
  return band.x === ox ? 'left' : 'right';
}

function dimensionMarks(width: number, height: number): { lines: SpecLine[]; labels: SpecLabel[] } {
  const o = DIMENSION_OFFSET;
  const half = TICK / 2;
  const w = LINE_WEIGHT;
  return {
    lines: [
      // Width, above the frame.
      { x: 0, y: -o, width, height: w },
      { x: 0, y: -o - half, width: w, height: TICK },
      { x: width - w, y: -o - half, width: w, height: TICK },
      // Height, left of the frame.
      { x: -o, y: 0, width: w, height },
      { x: -o - half, y: 0, width: TICK, height: w },
      { x: -o - half, y: height - w, width: TICK, height: w },
    ],
    labels: [
      { text: label(width), x: width / 2, y: -o - half - LABEL_GAP, anchorX: 'center', anchorY: 'bottom' },
      { text: label(height), x: -o - half - LABEL_GAP, y: height / 2, anchorX: 'right', anchorY: 'middle' },
    ],
  };
}

/** Padding bands for one auto-layout frame whose top-left corner is at (ox, oy). */
export function paddingBands(node: SnapNode, ox: number, oy: number): SpecBand[] {
  const p = node.layout.padding;
  const out: SpecBand[] = [];
  const inner = Math.max(0, node.height - p.top - p.bottom);
  if (p.top > 0) out.push({ kind: 'padding', x: ox, y: oy, width: node.width, height: p.top, value: p.top });
  if (p.bottom > 0) out.push({ kind: 'padding', x: ox, y: oy + node.height - p.bottom, width: node.width, height: p.bottom, value: p.bottom });
  // The side bands stop short of the top and bottom bands, so the corners are not tinted twice.
  if (p.left > 0 && inner > 0) out.push({ kind: 'padding', x: ox, y: oy + p.top, width: p.left, height: inner, value: p.left });
  if (p.right > 0 && inner > 0) out.push({ kind: 'padding', x: ox + node.width - p.right, y: oy + p.top, width: p.right, height: inner, value: p.right });
  return out;
}

/**
 * Gap bands between neighbouring children, measured from where the children really are.
 * That covers fixed gaps and "auto" spacing alike. Children that ignore auto-layout are skipped.
 */
export function gapBands(node: SnapNode, ox: number, oy: number): SpecBand[] {
  const lay = node.layout;
  if (lay.mode !== 'row' && lay.mode !== 'column') return [];
  const flow = node.children.filter((c) => !c.absolute);
  const out: SpecBand[] = [];
  const p = lay.padding;
  for (let i = 0; i < flow.length - 1; i++) {
    const a = flow[i];
    const b = flow[i + 1];
    if (lay.mode === 'row') {
      const start = a.x + a.width;
      const size = round2(b.x - start);
      // A next child that starts before this one ends has wrapped onto a new line.
      if (size <= 0) continue;
      const top = lay.wrap ? Math.min(a.y, b.y) : p.top;
      const bottom = lay.wrap ? Math.max(a.y + a.height, b.y + b.height) : node.height - p.bottom;
      if (bottom - top <= 0) continue;
      out.push({ kind: 'gap', x: ox + start, y: oy + top, width: size, height: bottom - top, value: size });
    } else {
      const start = a.y + a.height;
      const size = round2(b.y - start);
      if (size <= 0) continue;
      const left = lay.wrap ? Math.min(a.x, b.x) : p.left;
      const right = lay.wrap ? Math.max(a.x + a.width, b.x + b.width) : node.width - p.right;
      if (right - left <= 0) continue;
      out.push({ kind: 'gap', x: ox + left, y: oy + start, width: right - left, height: size, value: size });
    }
  }
  return out;
}

/** Everything to draw for one frame. */
export function planSpecs(root: SnapNode, options: SpecOptions): SpecPlan {
  const plan: SpecPlan = { lines: [], bands: [], labels: [], frames: 0, rotated: 0, truncated: false };
  if (options.size) {
    const marks = dimensionMarks(root.width, root.height);
    plan.lines = marks.lines;
    plan.labels = marks.labels;
  }
  if (!options.spacing) return plan;

  const visit = (node: SnapNode, ox: number, oy: number, level: number) => {
    if (level > options.depth || plan.truncated) return;
    if (node.layout.mode !== 'none') {
      const bands = paddingBands(node, ox, oy).concat(gapBands(node, ox, oy));
      if (bands.length > 0) plan.frames++;
      for (const band of bands) {
        if (plan.bands.length >= MAX_BANDS) {
          plan.truncated = true;
          return;
        }
        plan.bands.push(band);
        plan.labels.push(bandLabel(band, bandSide(node, band, ox, oy)));
      }
    }
    for (const child of node.children) {
      if (child.kind !== 'frame' && child.kind !== 'group') continue;
      if (child.rotation !== 0) {
        plan.rotated++;
        continue;
      }
      visit(child, ox + child.x, oy + child.y, level + 1);
    }
  };
  visit(root, 0, 0, 1);
  return plan;
}

/** White or ink, whichever reads better on the annotation colour. */
export function readableOn(hex: string): string {
  const rgb = hexToRgb(hex);
  if (!rgb) return '#FFFFFF';
  return luminance(rgb) > 0.4 ? '#12181F' : '#FFFFFF';
}

/** A valid "#RRGGBB" from what a person typed, or null. */
export function normalizeHex(input: string): string | null {
  const rgb = hexToRgb(input);
  return rgb ? rgbToHex({ r: rgb.r, g: rgb.g, b: rgb.b }) : null;
}

export interface TextStyleUse {
  /** The text style's name, or '' when the text has no style. */
  name: string;
  /** "Inter Medium 13/18". */
  spec: string;
  size: number;
  /** How many text layers use it. */
  count: number;
}

/** Each distinct text style in the tree, biggest first. Text without a style is grouped by its font values. */
export function collectTextStyles(root: SnapNode): TextStyleUse[] {
  const map = new Map<string, TextStyleUse>();
  eachNode(root, (node) => {
    const t = node.text;
    if (!t) return;
    const lh = t.lineHeight.unit === 'auto' ? 'auto' : t.lineHeight.unit === 'px' ? String(t.lineHeight.value) : `${t.lineHeight.value}%`;
    const spec = `${t.fontFamily} ${t.fontStyle} ${t.fontSize}/${lh}`;
    const key = `${t.style || ''}|${spec}`;
    const hit = map.get(key);
    if (hit) hit.count++;
    else map.set(key, { name: t.style || '', spec, size: t.fontSize, count: 1 });
  });
  return Array.from(map.values()).sort((a, b) => b.size - a.size || a.spec.localeCompare(b.spec) || a.name.localeCompare(b.name));
}

export interface ColourUse {
  hex: string;
  /** The variable or paint style behind it, or ''. */
  name: string;
  count: number;
}

/** Each distinct solid colour used by fills and strokes in the tree, most used first. */
export function collectColours(root: SnapNode): ColourUse[] {
  const map = new Map<string, ColourUse>();
  const take = (paints: ReadonlyArray<SnapPaint>, style: string | undefined) => {
    for (const p of paints) {
      if (p.kind !== 'solid') continue;
      const hex = rgbToHex(p.color);
      const name = p.variable || (paints.length === 1 && style ? style : '');
      const key = `${hex}|${name}`;
      const hit = map.get(key);
      if (hit) hit.count++;
      else map.set(key, { hex, name, count: 1 });
    }
  };
  eachNode(root, (node) => {
    take(node.fills, node.fillStyle);
    if (node.stroke) take(node.stroke.paints, node.stroke.style);
  });
  return Array.from(map.values()).sort((a, b) => b.count - a.count || a.hex.localeCompare(b.hex) || a.name.localeCompare(b.name));
}

export interface SpecStatus {
  /** 'none': nothing selected. 'unsupported': the selection cannot be specced. 'specs': a Specs group itself is selected. */
  kind: 'none' | 'unsupported' | 'frame' | 'specs';
  /** Why not, in a sentence, when kind is 'unsupported'. */
  reason: string;
  name: string;
  width: number;
  height: number;
  autoLayout: boolean;
  /** A Specs group drawn earlier for this frame still exists. */
  hasSpecs: boolean;
}

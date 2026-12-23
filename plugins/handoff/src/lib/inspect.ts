// Inspect, pure side: turns one snapshot node into labelled values a person can copy, and measures between two layers.
import { num, rgbToCss, rgbToHex } from '@ofp/shared';
import { cornersEqual, hasStroke, isAutoLayout, layoutLabel, sidesEqual, type SnapNode, type SnapPaint } from './snapshot';

export interface InspectRow {
  label: string;
  /** What gets copied. */
  value: string;
  /** The variable or style behind the value, by the name it has in the file. */
  note?: string;
  /** A CSS colour to draw as a swatch. */
  swatch?: string;
}

export interface InspectSection {
  title: string;
  rows: InspectRow[];
}

const px = (v: number) => `${num(v, 2)}px`;
const SIZING = { fixed: 'Fixed', hug: 'Hug', fill: 'Fill' };

function paintRows(paints: ReadonlyArray<SnapPaint>, label: string, style: string | undefined): InspectRow[] {
  // Top paint first, the way the Figma panel lists them.
  return paints
    .slice()
    .reverse()
    .map((p): InspectRow => {
      if (p.kind === 'solid') {
        const row: InspectRow = { label, value: rgbToHex(p.color), swatch: rgbToCss(p.color) };
        const note = p.variable || style;
        if (note) row.note = note;
        return row;
      }
      if (p.kind === 'gradient') {
        const stops = p.stops.map((s) => `${rgbToHex(s.color)} ${num(s.position * 100, 1)}%`).join(', ');
        const row: InspectRow = { label: `${label} gradient`, value: p.type === 'linear' ? `${p.angle}deg, ${stops}` : `${p.type}, ${stops}` };
        if (style) row.note = style;
        return row;
      }
      if (p.kind === 'image') return { label: `${label} image`, value: `Image, ${p.scaleMode}` };
      return { label, value: p.type.toLowerCase().replace(/_/g, ' ') };
    });
}

function withNote(row: InspectRow, variable: string | undefined): InspectRow {
  if (variable) row.note = variable;
  return row;
}

/** Everything worth reading off a layer, grouped the way the design panel groups it. Empty groups are left out. */
export function inspectSections(node: SnapNode): InspectSection[] {
  const sections: InspectSection[] = [];
  const add = (title: string, rows: InspectRow[]) => {
    if (rows.length > 0) sections.push({ title, rows });
  };

  const size: InspectRow[] = [
    withNote({ label: 'Width', value: px(node.width) }, node.bound.width),
    withNote({ label: 'Height', value: px(node.height) }, node.bound.height),
    { label: 'X', value: px(node.x) },
    { label: 'Y', value: px(node.y) },
  ];
  if (node.rotation !== 0) size.push({ label: 'Rotation', value: `${num(node.rotation, 2)}deg` });
  size.push({ label: 'Resizing', value: `${SIZING[node.sizing.horizontal]} width, ${SIZING[node.sizing.vertical].toLowerCase()} height` });
  add('Size and position', size);

  if (isAutoLayout(node)) {
    const lay = node.layout;
    const rows: InspectRow[] = [{ label: 'Direction', value: layoutLabel(lay) }];
    if (lay.mode === 'grid') rows.push({ label: 'Columns', value: String(lay.columns) });
    if (lay.justify === 'between') rows.push({ label: 'Gap', value: 'Auto' });
    else rows.push(withNote({ label: 'Gap', value: px(lay.gap) }, node.bound.gap));
    if (lay.wrap || lay.mode === 'grid') rows.push(withNote({ label: lay.mode === 'grid' ? 'Row gap' : 'Gap between lines', value: lay.spreadLines ? 'Auto' : px(lay.crossGap) }, node.bound.crossGap));
    if (sidesEqual(lay.padding)) {
      rows.push(withNote({ label: 'Padding', value: px(lay.padding.top) }, node.bound.paddingTop));
    } else {
      rows.push(
        withNote({ label: 'Padding top', value: px(lay.padding.top) }, node.bound.paddingTop),
        withNote({ label: 'Padding right', value: px(lay.padding.right) }, node.bound.paddingRight),
        withNote({ label: 'Padding bottom', value: px(lay.padding.bottom) }, node.bound.paddingBottom),
        withNote({ label: 'Padding left', value: px(lay.padding.left) }, node.bound.paddingLeft),
      );
    }
    if (lay.mode !== 'grid') rows.push({ label: 'Align', value: `${lay.justify === 'between' ? 'space between' : lay.justify} on the main axis, ${lay.align} across` });
    add('Layout and spacing', rows);
  }

  const paint: InspectRow[] = paintRows(node.fills, 'Fill', node.fillStyle);
  if (node.stroke && hasStroke(node)) {
    paint.push(...paintRows(node.stroke.paints, 'Stroke', node.stroke.style));
    const w = node.stroke.weights;
    const weight = sidesEqual(w) ? px(w.top) : `${px(w.top)} ${px(w.right)} ${px(w.bottom)} ${px(w.left)}`;
    paint.push(withNote({ label: 'Stroke weight', value: weight }, node.bound.strokeWeight), { label: 'Stroke position', value: `${node.stroke.align}${node.stroke.dashed ? ', dashed' : ''}` });
  }
  add('Fills and strokes', paint);

  const shape: InspectRow[] = [];
  if (node.kind === 'ellipse') shape.push({ label: 'Radius', value: '50%' });
  else if (!cornersEqual(node.radius)) shape.push({ label: 'Radius', value: [node.radius.tl, node.radius.tr, node.radius.br, node.radius.bl].map(px).join(' ') });
  else if (node.radius.tl > 0) shape.push(withNote({ label: 'Radius', value: px(node.radius.tl) }, node.bound.radius));
  if (node.opacity < 1) shape.push(withNote({ label: 'Opacity', value: `${num(node.opacity * 100, 1)}%` }, node.bound.opacity));
  if (node.blend !== 'normal') shape.push({ label: 'Blend', value: node.blend });
  if (node.clips && node.children.length > 0) shape.push({ label: 'Clip content', value: 'Yes' });
  add('Radius and opacity', shape);

  const t = node.text;
  if (t) {
    const rows: InspectRow[] = [];
    if (t.style) rows.push({ label: 'Text style', value: t.style });
    rows.push({ label: 'Font', value: `${t.fontFamily} ${t.fontStyle}` }, { label: 'Size', value: px(t.fontSize) }, { label: 'Weight', value: String(t.fontWeight) });
    rows.push({ label: 'Line height', value: t.lineHeight.unit === 'auto' ? 'Auto' : t.lineHeight.unit === 'px' ? px(t.lineHeight.value) : `${num(t.lineHeight.value, 2)}%` });
    if (t.letterSpacing.value !== 0) rows.push({ label: 'Letter spacing', value: t.letterSpacing.unit === 'px' ? px(t.letterSpacing.value) : `${num(t.letterSpacing.value, 2)}%` });
    rows.push({ label: 'Align', value: `${t.alignH}, ${t.alignV}` });
    if (t.textCase !== 'none') rows.push({ label: 'Case', value: t.textCase });
    if (t.decoration !== 'none') rows.push({ label: 'Decoration', value: t.decoration });
    if (t.truncate) rows.push({ label: 'Truncate', value: t.maxLines > 1 ? `After ${t.maxLines} lines` : 'One line' });
    rows.push({ label: 'Characters', value: t.characters });
    add('Typography', rows);
  }

  const effects: InspectRow[] = node.effects.map((e): InspectRow => {
    if (e.kind === 'drop-shadow' || e.kind === 'inner-shadow') {
      const color = e.color || { r: 0, g: 0, b: 0, a: 1 };
      const row: InspectRow = { label: e.kind === 'drop-shadow' ? 'Drop shadow' : 'Inner shadow', value: `${num(e.x, 2)} ${num(e.y, 2)} ${num(e.blur, 2)} ${num(e.spread, 2)} ${rgbToHex(color)}`, swatch: rgbToCss(color) };
      const note = e.variable || node.effectStyle;
      if (note) row.note = note;
      return row;
    }
    if (e.kind === 'other') return { label: 'Effect', value: `${e.label || 'effect'}, not converted` };
    return { label: e.kind === 'layer-blur' ? 'Layer blur' : 'Background blur', value: px(e.blur) };
  });
  add('Effects', effects);

  return sections;
}

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Distance {
  /** Space between the nearest left and right edges. Negative when the layers overlap sideways. */
  horizontal: number;
  /** Space between the nearest top and bottom edges. Negative when the layers overlap up and down. */
  vertical: number;
  /** 'inside' when one layer sits wholly within the other; then `insets` holds the four margins around it. */
  relation: 'apart' | 'overlap' | 'inside';
  insets?: { top: number; right: number; bottom: number; left: number };
}

function gap(aStart: number, aEnd: number, bStart: number, bEnd: number): number {
  if (bStart >= aEnd) return bStart - aEnd;
  if (aStart >= bEnd) return aStart - bEnd;
  // Overlapping: how much they share, as a negative number.
  return -(Math.min(aEnd, bEnd) - Math.max(aStart, bStart));
}

/** The horizontal and vertical distance between two boxes in the same coordinate space. */
export function distanceBetween(a: Box, b: Box): Distance {
  const horizontal = round(gap(a.x, a.x + a.width, b.x, b.x + b.width));
  const vertical = round(gap(a.y, a.y + a.height, b.y, b.y + b.height));
  const contains = (o: Box, i: Box) => i.x >= o.x && i.y >= o.y && i.x + i.width <= o.x + o.width && i.y + i.height <= o.y + o.height;
  const outer = contains(a, b) ? a : contains(b, a) ? b : null;
  if (outer) {
    const inner = outer === a ? b : a;
    return {
      horizontal,
      vertical,
      relation: 'inside',
      insets: {
        top: round(inner.y - outer.y),
        right: round(outer.x + outer.width - (inner.x + inner.width)),
        bottom: round(outer.y + outer.height - (inner.y + inner.height)),
        left: round(inner.x - outer.x),
      },
    };
  }
  return { horizontal, vertical, relation: horizontal < 0 && vertical < 0 ? 'overlap' : 'apart' };
}

function round(v: number): number {
  const r = Math.round(v * 100) / 100;
  return Object.is(r, -0) ? 0 : r;
}

export function pageBox(node: SnapNode): Box {
  return { x: node.pageX, y: node.pageY, width: node.width, height: node.height };
}

/** "24px apart", "Overlap by 8px" or "Touching", for one axis. */
export function distanceLabel(value: number): string {
  if (value > 0) return `${num(value, 2)}px`;
  if (value === 0) return '0px, touching';
  return `Overlap by ${num(-value, 2)}px`;
}

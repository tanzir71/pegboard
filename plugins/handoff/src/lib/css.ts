// Turns one snapshot node into CSS declarations. This is the single place where Figma's layout model
// is mapped to CSS: the HTML, Tailwind, React and Inspect outputs all start from these declarations.
import { cssIdent, num, rgbToCss, type RGBA } from '@ofp/shared';
import { cornersEqual, hasStroke, inFlow, isAutoLayout, sidesEqual, topSolid, type SnapEffect, type SnapNode, type SnapPaint, type SnapSides } from './snapshot';

export interface CssOptions {
  units: 'px' | 'rem';
  /** Write bound colours as var(--name) instead of the resolved value. */
  useVariables: boolean;
}

/** A property and its value, in the order they should be written. */
export type Decl = [string, string];

export interface NodeStyle {
  decls: Decl[];
  /** Things the markup should say in a comment next to this element: what was not converted and what to do. */
  notes: string[];
}

/** The neutral grey that stands in for an image fill. */
export const IMAGE_PLACEHOLDER = '#E5E7EB';

/** A length in the chosen unit. Zero has no unit. */
export function length(value: number, units: 'px' | 'rem'): string {
  if (value === 0) return '0';
  return units === 'rem' ? `${num(value / 16, 4)}rem` : `${num(value, 2)}px`;
}

/** Always pixels: border widths, shadows and blur do not scale with the root font size. */
export function px(value: number): string {
  return value === 0 ? '0' : `${num(value, 2)}px`;
}

/** "surface/bg" becomes "--surface-bg". */
export function variableName(name: string): string {
  return `--${cssIdent(name)}`;
}

export function colorValue(color: RGBA, variable: string | undefined, o: CssOptions): string {
  if (o.useVariables && variable) {
    const ref = `var(${variableName(variable)})`;
    return color.a < 1 ? `color-mix(in srgb, ${ref} ${num(color.a * 100, 1)}%, transparent)` : ref;
  }
  return rgbToCss(color);
}

function gradientValue(paint: Extract<SnapPaint, { kind: 'gradient' }>, o: CssOptions): string {
  const stops = paint.stops
    .map((s) => `${colorValue({ r: s.color.r, g: s.color.g, b: s.color.b, a: s.color.a * paint.opacity }, s.variable, o)} ${num(s.position * 100, 2)}%`)
    .join(', ');
  if (paint.type === 'linear') return `linear-gradient(${paint.angle}deg, ${stops})`;
  if (paint.type === 'angular') return `conic-gradient(from 90deg, ${stops})`;
  return `radial-gradient(50% 50% at 50% 50%, ${stops})`;
}

/** The first colour of a paint, for places that can only take one colour (borders, text shadows). */
function flatColor(paints: ReadonlyArray<SnapPaint>, o: CssOptions): { value: string; exact: boolean } | null {
  const solid = topSolid(paints);
  if (solid) return { value: colorValue(solid.color, solid.variable, o), exact: true };
  for (let i = paints.length - 1; i >= 0; i--) {
    const p = paints[i];
    if (p.kind === 'gradient' && p.stops.length > 0) return { value: colorValue(p.stops[0].color, p.stops[0].variable, o), exact: false };
  }
  return null;
}

function backgroundDecls(node: SnapNode, o: CssOptions, notes: string[]): Decl[] {
  const paints = node.fills.filter((p) => {
    if (p.kind !== 'other') return true;
    notes.push(`A ${p.type.toLowerCase().replace(/_/g, ' ')} fill on "${node.name}" has no CSS equivalent and was left out.`);
    return false;
  });
  if (paints.length === 0) return [];
  const image = paints.filter((p) => p.kind === 'image')[0];
  if (image && image.kind === 'image') {
    notes.push(`Image fill on "${node.name}": export it and set it as this element's background-image.`);
    const out: Decl[] = [['background-color', IMAGE_PLACEHOLDER]];
    if (image.scaleMode === 'tile') {
      out.push(['background-repeat', 'repeat']);
    } else {
      out.push(['background-size', image.scaleMode === 'fit' ? 'contain' : 'cover'], ['background-position', 'center'], ['background-repeat', 'no-repeat']);
    }
    return out;
  }
  if (paints.some((p) => p.kind === 'gradient' && p.type === 'diamond')) notes.push(`The diamond gradient on "${node.name}" is written as a radial gradient.`);
  // CSS lists background layers top first; Figma lists paints bottom first.
  const layers = paints.slice().reverse();
  const values = layers.map((p, i) => {
    if (p.kind === 'solid') {
      const c = colorValue(p.color, p.variable, o);
      // Only the bottom layer may be a plain colour. A colour higher up has to be a flat gradient.
      return i === layers.length - 1 ? c : `linear-gradient(${c}, ${c})`;
    }
    return p.kind === 'gradient' ? gradientValue(p, o) : '';
  });
  return [['background', values.join(', ')]];
}

function textColorDecls(node: SnapNode, o: CssOptions, notes: string[]): Decl[] {
  const top = node.fills[node.fills.length - 1];
  if (!top) return [];
  if (top.kind === 'solid') return [['color', colorValue(top.color, top.variable, o)]];
  if (top.kind === 'gradient') {
    return [
      ['background', gradientValue(top, o)],
      ['-webkit-background-clip', 'text'],
      ['background-clip', 'text'],
      ['color', 'transparent'],
    ];
  }
  notes.push(`The ${top.kind === 'image' ? 'image' : 'special'} fill on the text "${node.name}" was left out.`);
  return [];
}

function strokeDecls(node: SnapNode, o: CssOptions, notes: string[]): Decl[] {
  const stroke = node.stroke;
  if (!stroke || !hasStroke(node)) return [];
  const color = flatColor(stroke.paints, o);
  if (!color) return [];
  if (!color.exact) notes.push(`The gradient stroke on "${node.name}" is written as a solid border in its first colour.`);
  const style = stroke.dashed ? 'dashed' : 'solid';
  const w = stroke.weights;
  if (node.kind === 'line') return [['border-top', `${px(w.top)} ${style} ${color.value}`]];
  if (sidesEqual(w)) {
    // An outside stroke takes no room in Figma, and neither does an outline in CSS.
    return [[stroke.align === 'outside' ? 'outline' : 'border', `${px(w.top)} ${style} ${color.value}`]];
  }
  const out: Decl[] = [];
  if (w.top > 0) out.push(['border-top', `${px(w.top)} ${style} ${color.value}`]);
  if (w.right > 0) out.push(['border-right', `${px(w.right)} ${style} ${color.value}`]);
  if (w.bottom > 0) out.push(['border-bottom', `${px(w.bottom)} ${style} ${color.value}`]);
  if (w.left > 0) out.push(['border-left', `${px(w.left)} ${style} ${color.value}`]);
  return out;
}

function radiusDecls(node: SnapNode, o: CssOptions): Decl[] {
  if (node.kind === 'ellipse') return [['border-radius', '50%']];
  const r = node.radius;
  if (cornersEqual(r)) return r.tl > 0 ? [['border-radius', length(r.tl, o.units)]] : [];
  return [['border-radius', [r.tl, r.tr, r.br, r.bl].map((v) => length(v, o.units)).join(' ')]];
}

function shadowValue(e: SnapEffect, o: CssOptions, forText: boolean): string {
  const color = colorValue(e.color || { r: 0, g: 0, b: 0, a: 0.25 }, e.variable, o);
  if (forText) return `${px(e.x)} ${px(e.y)} ${px(e.blur)} ${color}`;
  const spread = e.spread !== 0 ? ` ${px(e.spread)}` : '';
  return `${e.kind === 'inner-shadow' ? 'inset ' : ''}${px(e.x)} ${px(e.y)} ${px(e.blur)}${spread} ${color}`;
}

function effectDecls(node: SnapNode, o: CssOptions): Decl[] {
  const out: Decl[] = [];
  const isText = node.kind === 'text';
  const shadows = node.effects.filter((e) => (isText ? e.kind === 'drop-shadow' : e.kind === 'drop-shadow' || e.kind === 'inner-shadow'));
  if (shadows.length > 0) out.push([isText ? 'text-shadow' : 'box-shadow', shadows.map((e) => shadowValue(e, o, isText)).join(', ')]);
  // Figma's blur radius is twice the standard deviation CSS expects.
  const layer = node.effects.filter((e) => e.kind === 'layer-blur')[0];
  if (layer) out.push(['filter', `blur(${px(layer.blur / 2)})`]);
  const back = node.effects.filter((e) => e.kind === 'background-blur')[0];
  if (back) out.push(['backdrop-filter', `blur(${px(back.blur / 2)})`]);
  return out;
}

/** "16px", "8px 16px" or all four sides, the way a person would write it. */
export function paddingValue(p: SnapSides, units: 'px' | 'rem'): string | null {
  if (p.top === 0 && p.right === 0 && p.bottom === 0 && p.left === 0) return null;
  const l = (v: number) => length(v, units);
  if (sidesEqual(p)) return l(p.top);
  if (p.top === p.bottom && p.left === p.right) return `${l(p.top)} ${l(p.left)}`;
  return `${l(p.top)} ${l(p.right)} ${l(p.bottom)} ${l(p.left)}`;
}

function layoutDecls(node: SnapNode, isRoot: boolean, o: CssOptions): Decl[] {
  const lay = node.layout;
  if (!isAutoLayout(node)) return [];
  const out: Decl[] = [];
  const gapOf = (rowGap: number, columnGap: number): string => (rowGap === columnGap ? length(rowGap, o.units) : `${length(rowGap, o.units)} ${length(columnGap, o.units)}`);
  if (lay.mode === 'grid') {
    out.push(['display', 'grid'], ['grid-template-columns', `repeat(${Math.max(1, lay.columns)}, minmax(0, 1fr))`]);
    if (lay.gap > 0 || lay.crossGap > 0) out.push(['gap', gapOf(lay.crossGap, lay.gap)]);
  } else {
    // A root that hugs its content must not stretch to the width of whatever it is pasted into.
    out.push(['display', isRoot && node.sizing.horizontal === 'hug' ? 'inline-flex' : 'flex']);
    if (lay.mode === 'column') out.push(['flex-direction', 'column']);
    if (lay.wrap) out.push(['flex-wrap', 'wrap']);
    if (lay.justify === 'center') out.push(['justify-content', 'center']);
    else if (lay.justify === 'end') out.push(['justify-content', 'flex-end']);
    else if (lay.justify === 'between') out.push(['justify-content', 'space-between']);
    // CSS stretches by default and Figma does not, so the cross axis is always written.
    out.push(['align-items', lay.align === 'start' ? 'flex-start' : lay.align === 'end' ? 'flex-end' : lay.align]);
    if (lay.wrap && lay.spreadLines) out.push(['align-content', 'space-between']);
    const main = lay.justify === 'between' ? 0 : Math.max(0, lay.gap);
    const cross = lay.wrap && !lay.spreadLines ? Math.max(0, lay.crossGap) : 0;
    if (lay.wrap && (main > 0 || cross > 0)) out.push(['gap', lay.mode === 'row' ? gapOf(cross, main) : gapOf(main, cross)]);
    else if (main > 0) out.push(['gap', length(main, o.units)]);
  }
  const padding = paddingValue(lay.padding, o.units);
  if (padding) out.push(['padding', padding]);
  return out;
}

/** Width, height and how the layer behaves inside its parent's auto-layout. */
function sizeDecls(node: SnapNode, parent: SnapNode | null, o: CssOptions): Decl[] {
  const out: Decl[] = [];
  const flow = inFlow(node, parent);
  const parentMode = flow && parent ? parent.layout.mode : 'none';
  const isLine = node.kind === 'line';
  const item = { grow: false, stretch: false, fixedMain: false };
  const sizes: Decl[] = [];

  const axis = (dimension: 'width' | 'height', sizing: 'fixed' | 'hug' | 'fill', value: number, mainMode: 'row' | 'column') => {
    if (sizing === 'fill' && flow) {
      if (parentMode === mainMode) {
        item.grow = true;
        sizes.push([`min-${dimension}`, '0']);
      } else if (parentMode !== 'grid') {
        item.stretch = true;
      }
      return;
    }
    if (sizing === 'hug') return;
    if (isLine && dimension === 'height') return;
    sizes.push([dimension, length(value, o.units)]);
    if (flow && parentMode === mainMode) item.fixedMain = true;
  };
  axis('width', node.sizing.horizontal, node.width, 'row');
  axis('height', node.sizing.vertical, node.height, 'column');

  if (item.grow) out.push(['flex', '1 1 0%']);
  if (item.stretch) out.push(['align-self', 'stretch']);
  if (item.fixedMain && !item.grow) out.push(['flex-shrink', '0']);
  return out.concat(sizes);
}

function fontFamilyValue(family: string): string {
  const generic = /mono|code|courier|consol/i.test(family) ? 'monospace' : /serif|georgia|times|garamond|playfair|merriweather|baskerville|caslon|didot|bodoni/i.test(family) && !/sans/i.test(family) ? 'serif' : 'sans-serif';
  return `"${family.replace(/"/g, '')}", ${generic}`;
}

function textDecls(node: SnapNode, o: CssOptions): Decl[] {
  const t = node.text;
  if (!t) return [];
  const out: Decl[] = [
    ['font-family', fontFamilyValue(t.fontFamily)],
    ['font-size', length(t.fontSize, o.units)],
    ['font-weight', String(t.fontWeight)],
  ];
  if (t.italic) out.push(['font-style', 'italic']);
  if (t.lineHeight.unit === 'auto') out.push(['line-height', 'normal']);
  else if (t.lineHeight.unit === 'px') out.push(['line-height', length(t.lineHeight.value, o.units)]);
  else out.push(['line-height', num(t.lineHeight.value / 100, 3)]);
  if (t.letterSpacing.value !== 0) out.push(['letter-spacing', t.letterSpacing.unit === 'px' ? px(t.letterSpacing.value) : `${num(t.letterSpacing.value / 100, 4)}em`]);
  if (t.alignH !== 'left') out.push(['text-align', t.alignH]);
  if (t.textCase === 'upper') out.push(['text-transform', 'uppercase']);
  else if (t.textCase === 'lower') out.push(['text-transform', 'lowercase']);
  else if (t.textCase === 'title') out.push(['text-transform', 'capitalize']);
  else if (t.textCase === 'small-caps') out.push(['font-variant-caps', 'small-caps']);
  if (t.decoration === 'underline') out.push(['text-decoration', 'underline']);
  else if (t.decoration === 'strikethrough') out.push(['text-decoration', 'line-through']);
  if (t.truncate && t.maxLines > 1) {
    out.push(['display', '-webkit-box'], ['-webkit-box-orient', 'vertical'], ['-webkit-line-clamp', String(t.maxLines)], ['overflow', 'hidden']);
  } else if (t.truncate) {
    out.push(['overflow', 'hidden'], ['text-overflow', 'ellipsis'], ['white-space', 'nowrap']);
  } else if (node.sizing.horizontal === 'hug') {
    // Auto-width text never wraps in Figma.
    out.push(['white-space', 'nowrap']);
  }
  return out;
}

function needsRelative(node: SnapNode): boolean {
  if (node.children.length === 0) return false;
  return !isAutoLayout(node) || node.children.some((c) => c.absolute);
}

/**
 * The CSS for one layer, given the layer it sits in (null for the selected root).
 * Auto-layout becomes flexbox; children of plain frames and groups are positioned absolutely.
 */
export function nodeStyle(node: SnapNode, parent: SnapNode | null, o: CssOptions): NodeStyle {
  const notes: string[] = [];
  const decls: Decl[] = [];
  const isRoot = parent === null;
  const positioned = !isRoot && !inFlow(node, parent);

  if (positioned) decls.push(['position', 'absolute'], ['left', length(node.x, o.units)], ['top', length(node.y, o.units)]);
  else if (needsRelative(node)) decls.push(['position', 'relative']);

  if (node.kind === 'vector') {
    notes.push(`Vector "${node.name}" is not converted: export it as SVG and place it in this box.`);
    decls.push(...sizeDecls(node, parent, o));
  } else {
    if (node.kind !== 'text') decls.push(...layoutDecls(node, isRoot, o));
    decls.push(...sizeDecls(node, parent, o));
    if (node.kind === 'text') {
      decls.push(...textDecls(node, o), ...textColorDecls(node, o, notes));
    } else {
      if (node.clips && node.children.length > 0) decls.push(['overflow', 'hidden']);
      if (node.kind !== 'line') decls.push(...backgroundDecls(node, o, notes));
      decls.push(...strokeDecls(node, o, notes), ...radiusDecls(node, o));
    }
    decls.push(...effectDecls(node, o));
  }

  if (node.opacity < 1) decls.push(['opacity', num(node.opacity, 2)]);
  if (node.blend !== 'normal') decls.push(['mix-blend-mode', node.blend]);
  if (node.rotation !== 0) {
    if (positioned) decls.push(['transform-origin', '0 0']);
    decls.push(['transform', `rotate(${num(-node.rotation, 2)}deg)`]);
  }
  if (node.mixed.length > 0) notes.push(`"${node.name}" mixes several values for ${node.mixed.join(', ')}. The first one is used.`);
  return { decls, notes };
}

/** "  property: value;" lines, for a rule body or the Inspect panel. */
export function declLines(decls: ReadonlyArray<Decl>, indent = ''): string[] {
  return decls.map(([prop, value]) => `${indent}${prop}: ${value};`);
}

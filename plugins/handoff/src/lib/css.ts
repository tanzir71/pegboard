// Turns one snapshot node into CSS declarations. This is the single place where Figma's layout model
// is mapped to CSS: the HTML, Tailwind, React and Inspect outputs all start from these declarations.
import { cssIdent, num, rgbToCss, type RGBA } from '@ofp/shared';
import {
  cornersEqual,
  cornerStops,
  hasImageFill,
  hasStroke,
  inFlow,
  isArtwork,
  isAutoLayout,
  pictureSize,
  round2,
  sidesEqual,
  topSolid,
  wholeDecoration,
  type SnapEffect,
  type SnapLineHeight,
  type SnapNode,
  type SnapPaint,
  type SnapRun,
  type SnapSides,
  type SnapText,
} from './snapshot';

export interface CssOptions {
  units: 'px' | 'rem';
  /** Write bound colours and numbers as var(--name) instead of the resolved value. */
  useVariables: boolean;
  /** The markup places pictures itself, so image fills and vectors are not mentioned here. */
  pictures?: boolean;
  /** The layer is drawn as one picture, with its colours, turn and opacity in it. Only its place and size are written. */
  flat?: boolean;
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

/** A length that may be bound to a variable. */
function bound(node: SnapNode, field: string, value: number, o: CssOptions): string {
  const variable = o.useVariables ? node.bound[field] : undefined;
  return variable ? `var(${variableName(variable)})` : length(value, o.units);
}

function gradientValue(paint: Extract<SnapPaint, { kind: 'gradient' }>, o: CssOptions): string {
  const stops = (paint.type === 'linear' ? cornerStops(paint) : paint.stops)
    .map((s) => `${colorValue({ r: s.color.r, g: s.color.g, b: s.color.b, a: s.color.a * paint.opacity }, s.variable, o)} ${num(s.position * 100, 2)}%`)
    .join(', ');
  const percent = (v: number) => `${num(v * 100, 1)}%`;
  const oval = paint.oval || { x: 0.5, y: 0.5, rx: 0.5, ry: 0.5 };
  if (paint.type === 'linear') return `linear-gradient(${num(paint.angle, 1)}deg, ${stops})`;
  if (paint.type === 'angular') return `conic-gradient(from ${num(paint.angle, 1)}deg${paint.oval ? ` at ${percent(oval.x)} ${percent(oval.y)}` : ''}, ${stops})`;
  return `radial-gradient(${percent(oval.rx)} ${percent(oval.ry)} at ${percent(oval.x)} ${percent(oval.y)}, ${stops})`;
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
    if (p.kind === 'image' && o.pictures) return false;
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

/**
 * A stroke inside an auto-layout frame lies over the padding in Figma, where a CSS border would push the content in and
 * make every row a little taller. An inset shadow looks the same and takes no room.
 */
function liesOver(node: SnapNode, o: CssOptions): boolean {
  const s = node.stroke;
  return o.pictures === true && s !== null && s.align === 'inside' && !s.dashed && s.inLayout !== true && isAutoLayout(node) && node.children.length > 0 && !hasImageFill(node) && hasStroke(node) && (flatColor(s.paints, o) || { exact: false }).exact;
}

function ringValues(node: SnapNode, o: CssOptions): string[] {
  const s = node.stroke;
  const color = s && liesOver(node, o) ? flatColor(s.paints, o) : null;
  if (!s || !color) return [];
  const w = s.weights;
  if (sidesEqual(w)) return [`inset 0 0 0 ${px(w.top)} ${color.value}`];
  const out: string[] = [];
  if (w.top > 0) out.push(`inset 0 ${px(w.top)} 0 ${color.value}`);
  if (w.right > 0) out.push(`inset ${px(-w.right)} 0 0 ${color.value}`);
  if (w.bottom > 0) out.push(`inset 0 ${px(-w.bottom)} 0 ${color.value}`);
  if (w.left > 0) out.push(`inset ${px(w.left)} 0 0 ${color.value}`);
  return out;
}

/** A gradient border in CSS is a gradient under the border, with the fill cut off at its inner edge. That needs a fill that hides it. */
function gradientBorder(node: SnapNode, o: CssOptions): Decl[] | null {
  const s = node.stroke;
  const top = s && s.paints[s.paints.length - 1];
  const fill = node.fills.length === 1 ? node.fills[0] : null;
  if (!s || !top || top.kind !== 'gradient' || s.align !== 'inside' || s.dashed || !sidesEqual(s.weights) || node.kind === 'line' || !hasStroke(node)) return null;
  if (!fill || fill.kind !== 'solid' || fill.color.a < 1) return null;
  const inner = colorValue(fill.color, fill.variable, o);
  return [['background', `linear-gradient(${inner}, ${inner}) padding-box, ${gradientValue(top, o)} border-box`], ['border', `${px(s.weights.top)} solid transparent`]];
}

function strokeDecls(node: SnapNode, o: CssOptions, notes: string[]): Decl[] {
  const stroke = node.stroke;
  if (!stroke || !hasStroke(node) || liesOver(node, o)) return [];
  const color = flatColor(stroke.paints, o);
  if (!color) return [];
  if (!color.exact) notes.push(`The gradient stroke on "${node.name}" is written as a solid border in its first colour.`);
  const style = stroke.dashed ? 'dashed' : 'solid';
  const w = stroke.weights;
  if (node.kind === 'line') return [[node.line && node.line.upright ? 'border-left' : 'border-top', `${px(w.top)} ${style} ${color.value}`]];
  if (sidesEqual(w)) {
    const value = `${px(w.top)} ${style} ${color.value}`;
    if (stroke.align === 'inside') return [['border', value]];
    // Strokes outside or half outside take no room in Figma, and neither does an outline in CSS.
    return stroke.align === 'center' ? [['outline', value], ['outline-offset', px(-w.top / 2)]] : [['outline', value]];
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
  if (cornersEqual(r)) return r.tl > 0 ? [['border-radius', bound(node, 'radius', r.tl, o)]] : [];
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
  const values = ringValues(node, o).concat(shadows.map((e) => shadowValue(e, o, isText)));
  if (values.length > 0) out.push([isText ? 'text-shadow' : 'box-shadow', values.join(', ')]);
  // Figma's blur radius is twice the standard deviation CSS expects.
  const layer = node.effects.filter((e) => e.kind === 'layer-blur')[0];
  if (layer) out.push(['filter', `blur(${px(layer.blur / 2)})`]);
  const back = node.effects.filter((e) => e.kind === 'background-blur')[0];
  if (back) out.push(['backdrop-filter', `blur(${px(back.blur / 2)})`]);
  return out;
}

/** What a border takes from the inside of a box. Figma measures padding and fixed positions from the outer edge, CSS from inside the border. */
function borderRoom(node: SnapNode, o: CssOptions): SnapSides {
  const s = node.stroke;
  const none = { top: 0, right: 0, bottom: 0, left: 0 };
  if (!s || node.kind === 'line' || !hasStroke(node) || liesOver(node, o) || !flatColor(s.paints, o)) return none;
  return sidesEqual(s.weights) && s.align !== 'inside' ? none : s.weights;
}

/** The shortest way to write four sides: one value, two, or all four. */
function sides(top: string, right: string, bottom: string, left: string): string {
  if (top === right && right === bottom && bottom === left) return top;
  if (top === bottom && left === right) return `${top} ${left}`;
  return `${top} ${right} ${bottom} ${left}`;
}

/** "16px", "8px 16px" or all four sides, the way a person would write it. */
export function paddingValue(p: SnapSides, units: 'px' | 'rem'): string | null {
  if (p.top === 0 && p.right === 0 && p.bottom === 0 && p.left === 0) return null;
  const l = (v: number) => length(v, units);
  return sides(l(p.top), l(p.right), l(p.bottom), l(p.left));
}

function layoutDecls(node: SnapNode, isRoot: boolean, o: CssOptions): Decl[] {
  const pad = (field: string, value: number, less: number) => {
    const text = bound(node, field, value, o);
    return less > 0 && text.indexOf('var(') === 0 ? `calc(${text} - ${px(less)})` : text;
  };
  const lay = node.layout;
  if (!isAutoLayout(node)) return [];
  const out: Decl[] = [];
  const gapOf = (row: string, column: string): string => (row === column ? row : `${row} ${column}`);
  if (lay.mode === 'grid') {
    out.push(['display', isRoot && node.sizing.horizontal === 'hug' ? 'inline-grid' : 'grid']);
    out.push(['grid-template-columns', lay.columnTracks ? lay.columnTracks.join(' ') : `repeat(${Math.max(1, lay.columns)}, minmax(0, 1fr))`]);
    if (lay.rowTracks) out.push(['grid-template-rows', lay.rowTracks.join(' ')]);
    if (lay.gap > 0 || lay.crossGap > 0) out.push(['gap', gapOf(bound(node, 'crossGap', lay.crossGap, o), bound(node, 'gap', lay.gap, o))]);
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
    const mainGap = main > 0 ? bound(node, 'gap', main, o) : '0';
    const crossGap = cross > 0 ? bound(node, 'crossGap', cross, o) : '0';
    if (lay.wrap && (main > 0 || cross > 0)) out.push(['gap', lay.mode === 'row' ? gapOf(crossGap, mainGap) : gapOf(mainGap, crossGap)]);
    else if (main > 0) out.push(['gap', mainGap]);
  }
  // With "strokes included" off in Figma, the border lies over the padding.
  const over = o.pictures === true && node.stroke !== null && (node.stroke.inLayout !== true || node.stroke.align !== 'inside') ? borderRoom(node, o) : { top: 0, right: 0, bottom: 0, left: 0 };
  const p = { top: Math.max(0, lay.padding.top - over.top), right: Math.max(0, lay.padding.right - over.right), bottom: Math.max(0, lay.padding.bottom - over.bottom), left: Math.max(0, lay.padding.left - over.left) };
  if (p.top > 0 || p.right > 0 || p.bottom > 0 || p.left > 0) {
    out.push(['padding', sides(pad('paddingTop', p.top, over.top), pad('paddingRight', p.right, over.right), pad('paddingBottom', p.bottom, over.bottom), pad('paddingLeft', p.left, over.left))]);
  }
  return out;
}

const lineWeight = (node: SnapNode): number => (node.line && node.stroke && hasStroke(node) ? node.stroke.weights.top : 0);

/** Width, height and how the layer behaves inside its parent's auto-layout. */
function sizeDecls(node: SnapNode, parent: SnapNode | null, o: CssOptions): Decl[] {
  const out: Decl[] = [];
  const flow = inFlow(node, parent);
  const parentMode = flow && parent ? parent.layout.mode : 'none';
  const across = node.kind !== 'line' ? null : node.line && node.line.upright ? 'width' : 'height';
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
    if (dimension === across) return;
    sizes.push([dimension, bound(node, dimension, value, o)]);
    if (flow && parentMode === mainMode) item.fixedMain = true;
  };
  const size = o.flat ? pictureSize(node) : node;
  axis('width', node.sizing.horizontal, size.width, 'row');
  axis('height', node.sizing.vertical, size.height, 'column');
  const limits = node.limits;
  if (limits) {
    // A smallest width of its own takes the place of the 0 that lets a filling item shrink.
    const own = sizes.filter((d) => !(d[0] === 'min-width' && limits.minWidth) && !(d[0] === 'min-height' && limits.minHeight));
    sizes.length = 0;
    sizes.push(...own);
    if (limits.minWidth) sizes.push(['min-width', bound(node, 'minWidth', limits.minWidth, o)]);
    if (limits.maxWidth) sizes.push(['max-width', bound(node, 'maxWidth', limits.maxWidth, o)]);
    if (limits.minHeight) sizes.push(['min-height', bound(node, 'minHeight', limits.minHeight, o)]);
    if (limits.maxHeight) sizes.push(['max-height', bound(node, 'maxHeight', limits.maxHeight, o)]);
  }

  if (item.grow) out.push(['flex', '1 1 0%']);
  if (item.stretch) out.push(['align-self', 'stretch']);
  if (item.fixedMain && !item.grow) out.push(['flex-shrink', '0']);
  const margins: Record<string, number> = {};
  if (flow && parent && parent.layout.gap < 0 && parent.layout.justify !== 'between' && parent.children.indexOf(node) > 0) {
    // CSS has no negative gap. Overlapping avatars and the like pull themselves over the one before.
    margins[parentMode === 'row' ? 'margin-left' : 'margin-top'] = parent.layout.gap;
  }
  if (flow && node.line) {
    // The border that draws the line has a thickness and the line itself has none, so it gives the room back on the side it lies on.
    const side = node.line.upright ? (node.line.before ? 'margin-left' : 'margin-right') : node.line.before ? 'margin-top' : 'margin-bottom';
    margins[side] = (margins[side] || 0) - lineWeight(node);
  }
  for (const side of Object.keys(margins)) if (margins[side] !== 0) out.push([side, length(margins[side], o.units)]);
  if (flow && parent && parent.layout.firstOnTop) out.push(['z-index', String(parent.children.length - parent.children.indexOf(node))]);
  const cell = node.cell;
  if (cell && parentMode === 'grid') {
    if (!cell.flows) out.push(['grid-column', `${cell.column} / span ${cell.columnSpan}`], ['grid-row', `${cell.row} / span ${cell.rowSpan}`]);
    else {
      if (cell.columnSpan > 1) out.push(['grid-column', `span ${cell.columnSpan}`]);
      if (cell.rowSpan > 1) out.push(['grid-row', `span ${cell.rowSpan}`]);
    }
    // CSS stretches everything that has no size over its cell. In Figma only a layer set to fill does that.
    if (node.sizing.horizontal !== 'fill' && (cell.alignX || node.sizing.horizontal === 'hug')) out.push(['justify-self', cell.alignX || 'start']);
    if (node.sizing.vertical !== 'fill' && (cell.alignY || node.sizing.vertical === 'hug')) out.push(['align-self', cell.alignY || 'start']);
  }
  return out.concat(sizes);
}

export function fontFamilyValue(family: string): string {
  const generic = /mono|code|courier|consol/i.test(family) ? 'monospace' : /serif|georgia|times|garamond|playfair|merriweather|baskerville|caslon|didot|bodoni/i.test(family) && !/sans/i.test(family) ? 'serif' : 'sans-serif';
  return `"${family.replace(/"/g, '')}", ${generic}`;
}

const lineHeightValue = (lh: SnapLineHeight, o: CssOptions): string => (lh.unit === 'auto' ? 'normal' : lh.unit === 'px' ? length(lh.value, o.units) : num(lh.value / 100, 3));
const spacingValue = (ls: SnapText['letterSpacing']): string => (ls.value === 0 ? 'normal' : ls.unit === 'px' ? px(ls.value) : `${num(ls.value / 100, 4)}em`);
const CASES: Record<SnapText['textCase'], Decl> = {
  none: ['text-transform', 'none'],
  upper: ['text-transform', 'uppercase'],
  lower: ['text-transform', 'lowercase'],
  title: ['text-transform', 'capitalize'],
  'small-caps': ['font-variant-caps', 'small-caps'],
};
const DECORATIONS: Record<SnapText['decoration'], string> = { none: 'none', underline: 'underline', strikethrough: 'line-through' };

/** What a stretch of text sets differently from the layer it is in. */
export function runDecls(run: SnapRun, base: SnapNode, o: CssOptions): Decl[] {
  const t = base.text;
  if (!t) return [];
  const out: Decl[] = [];
  if (run.fontFamily !== t.fontFamily) out.push(['font-family', fontFamilyValue(run.fontFamily)]);
  if (run.fontSize !== t.fontSize) out.push(['font-size', length(run.fontSize, o.units)]);
  if (run.fontWeight !== t.fontWeight) out.push(['font-weight', String(run.fontWeight)]);
  if (run.italic !== t.italic) out.push(['font-style', run.italic ? 'italic' : 'normal']);
  if (lineHeightValue(run.lineHeight, o) !== lineHeightValue(t.lineHeight, o)) out.push(['line-height', lineHeightValue(run.lineHeight, o)]);
  if (spacingValue(run.letterSpacing) !== spacingValue(t.letterSpacing)) out.push(['letter-spacing', spacingValue(run.letterSpacing)]);
  if (run.textCase !== t.textCase) out.push(CASES[run.textCase]);
  if (run.decoration !== wholeDecoration(t) || (run.link && run.decoration === 'none')) out.push(['text-decoration', DECORATIONS[run.decoration]]);
  const base0 = textColorDecls(base, o, []);
  const own = run.fill ? textColorDecls({ ...base, fills: [run.fill] }, o, []) : [];
  // A link has a colour of its own in every browser, so its colour is always written.
  if (own.length > 0 && (run.link || JSON.stringify(own) !== JSON.stringify(base0))) out.push(...own);
  return out;
}

function textDecls(node: SnapNode, o: CssOptions): Decl[] {
  const t = node.text;
  if (!t) return [];
  const own = (field: string, value: string): string => (o.useVariables && node.bound[field] ? `var(${variableName(node.bound[field])})` : value);
  const out: Decl[] = [
    ['font-family', own('fontFamily', fontFamilyValue(t.fontFamily))],
    ['font-size', bound(node, 'fontSize', t.fontSize, o)],
    ['font-weight', own('fontWeight', String(t.fontWeight))],
  ];
  if (t.italic) out.push(['font-style', 'italic']);
  out.push(['line-height', t.lineHeight.unit === 'px' ? own('lineHeight', lineHeightValue(t.lineHeight, o)) : lineHeightValue(t.lineHeight, o)]);
  if (t.letterSpacing.value !== 0) out.push(['letter-spacing', t.letterSpacing.unit === 'px' ? own('letterSpacing', spacingValue(t.letterSpacing)) : spacingValue(t.letterSpacing)]);
  if (t.alignH !== 'left') out.push(['text-align', t.alignH]);
  if (t.textCase !== 'none') out.push(CASES[t.textCase]);
  if (wholeDecoration(t) !== 'none') out.push(['text-decoration', DECORATIONS[t.decoration]]);
  if (t.truncate && t.maxLines > 1) {
    out.push(['display', '-webkit-box'], ['-webkit-box-orient', 'vertical'], ['-webkit-line-clamp', String(t.maxLines)], ['overflow', 'hidden']);
  } else if (t.truncate) {
    out.push(['overflow', 'hidden'], ['text-overflow', 'ellipsis'], ['white-space', 'nowrap']);
  } else if (node.sizing.horizontal === 'hug') {
    // Auto-width text never wraps in Figma.
    out.push(['white-space', 'nowrap']);
  }
  if (t.alignV !== 'top' && node.sizing.vertical !== 'hug' && !(t.truncate && t.maxLines > 1)) out.push(['align-content', t.alignV === 'center' ? 'center' : 'end']);
  return out;
}

function needsRelative(node: SnapNode): boolean {
  if (node.children.length === 0) return false;
  return !isAutoLayout(node) || node.children.some((c) => c.absolute);
}

/** Where a layer at a fixed position goes: from the left and top, or from the edge it is pinned to. */
function placeDecls(node: SnapNode, parent: SnapNode, o: CssOptions): Decl[] {
  const at = (o.flat && node.art) || node;
  const pin = node.pin || {};
  const line = node.line || { upright: false, before: false };
  // Where the stroke of a line begins and ends, counted from the line.
  const from = line.before ? -lineWeight(node) : 0;
  const to = line.before ? 0 : lineWeight(node);
  const [left, right] = line.upright ? [at.x + from, at.x + to] : [at.x, at.x + at.width];
  const [top, bottom] = !line.upright && node.line ? [at.y + from, at.y + to] : [at.y, at.y + at.height];
  const inside = borderRoom(parent, o);
  const across: Decl = pin.right ? ['right', length(round2(parent.width - right - inside.right), o.units)] : ['left', length(round2(left - inside.left), o.units)];
  const down: Decl = pin.bottom ? ['bottom', length(round2(parent.height - bottom - inside.bottom), o.units)] : ['top', length(round2(top - inside.top), o.units)];
  return [across, down];
}

/**
 * The CSS for one layer, given the layer it sits in (null for the selected root).
 * Auto-layout becomes flexbox; children of plain frames and groups are positioned absolutely.
 */
export function nodeStyle(node: SnapNode, parent: SnapNode | null, options: CssOptions): NodeStyle {
  const o = { ...options, flat: options.flat === true || (options.pictures === true && isArtwork(node)) };
  const notes: string[] = [];
  const decls: Decl[] = [];
  const isRoot = parent === null;
  const positioned = parent !== null && !inFlow(node, parent);

  if (positioned) decls.push(['position', 'absolute'], ...placeDecls(node, parent, o));
  else if (needsRelative(node)) decls.push(['position', 'relative']);
  // Keeps the order of the children to themselves.
  if (node.layout.firstOnTop) decls.push(['isolation', 'isolate']);

  if (o.flat) {
    // The picture carries its own colours, turn, opacity and effects. Only its place and size are left to say.
    return { decls: decls.filter((d) => d[0] !== 'position' || d[1] === 'absolute').concat(sizeDecls(node, parent, o)), notes };
  }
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
      const both = gradientBorder(node, o);
      if (both) decls.push(...both);
      else {
        if (node.kind !== 'line') decls.push(...backgroundDecls(node, o, notes));
        decls.push(...strokeDecls(node, o, notes));
      }
      decls.push(...radiusDecls(node, o));
    }
    decls.push(...effectDecls(node, o));
  }

  if (node.opacity < 1) decls.push(['opacity', num(node.opacity, 2)]);
  if (node.blend !== 'normal') decls.push(['mix-blend-mode', node.blend]);
  if (node.rotation !== 0) {
    if (positioned) decls.push(['transform-origin', '0 0']);
    decls.push(['transform', `rotate(${num(-node.rotation, 2)}deg)`]);
  }
  const mixed = node.text && node.text.runs ? [] : node.mixed;
  if (mixed.length > 0) notes.push(`"${node.name}" mixes several values for ${mixed.join(', ')}. The first one is used.`);
  return { decls, notes };
}

/** "  property: value;" lines, for a rule body or the Inspect panel. */
export function declLines(decls: ReadonlyArray<Decl>, indent = ''): string[] {
  return decls.map(([prop, value]) => `${indent}${prop}: ${value};`);
}

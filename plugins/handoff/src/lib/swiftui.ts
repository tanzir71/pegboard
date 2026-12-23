// One layer as SwiftUI: the view it would be, with its modifiers in the order that gives the same picture.
// Variables have no Swift name of their own, so their Figma name stands behind the value as a comment.
import { num, type RGBA } from '@ofp/shared';
import { cornersEqual, hasStroke, lineAsBox, sidesEqual, topSolid, type SnapNode, type SnapPaint, type SnapText } from './snapshot';

const n = (v: number) => num(v, 3);
const quoted = (s: string) => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r\n|\r|\n|\u2028/g, '\\n')}"`;
const named = (variable: string | undefined) => (variable ? ` // ${variable.replace(/[\r\n]+/g, ' ')}` : '');

const WEIGHTS: Array<[number, string]> = [[100, 'ultraLight'], [200, 'thin'], [300, 'light'], [400, 'regular'], [500, 'medium'], [600, 'semibold'], [700, 'bold'], [800, 'heavy'], [900, 'black']];
const weight = (w: number) => WEIGHTS.reduce((best, c) => (Math.abs(c[0] - w) < Math.abs(best[0] - w) ? c : best))[1];

export function swiftColor(c: RGBA): string {
  const base = c.r === 1 && c.g === 1 && c.b === 1 ? 'Color.white' : c.r === 0 && c.g === 0 && c.b === 0 ? 'Color.black' : `Color(red: ${n(c.r)}, green: ${n(c.g)}, blue: ${n(c.b)})`;
  return c.a < 1 ? `${base}.opacity(${n(c.a)})` : base;
}

/** Where a CSS angle starts and ends in a box, as SwiftUI counts: 0 to 1 on both sides. */
export function gradientPoints(angle: number, width: number, height: number, reach: [number, number] = [0, 1]): { start: [number, number]; end: [number, number] } {
  const a = (angle * Math.PI) / 180;
  const dx = Math.sin(a);
  const dy = -Math.cos(a);
  const half = (Math.abs(width * dx) + Math.abs(height * dy)) / 2;
  const x = (dx * half) / Math.max(1, width);
  const y = (dy * half) / Math.max(1, height);
  const round = (v: number) => Math.round(v * 1000) / 1000 + 0;
  // The ends of the gradient, when they are not at the corners.
  const at = (t: number) => ((t - reach[0]) / (reach[1] - reach[0]) - 0.5) * 2;
  return { start: [round(0.5 + x * at(0)), round(0.5 + y * at(0))], end: [round(0.5 + x * at(1)), round(0.5 + y * at(1))] };
}

function fillOf(paint: SnapPaint, node: SnapNode): string | null {
  if (paint.kind === 'solid') return swiftColor(paint.color);
  if (paint.kind !== 'gradient') return null;
  const stops = paint.stops.map((s) => `.init(color: ${swiftColor({ ...s.color, a: s.color.a * paint.opacity })}, location: ${n(s.position)})`).join(', ');
  if (paint.type === 'linear') {
    const p = gradientPoints(paint.angle, node.width, node.height, paint.reach);
    return `LinearGradient(stops: [${stops}], startPoint: UnitPoint(x: ${n(p.start[0])}, y: ${n(p.start[1])}), endPoint: UnitPoint(x: ${n(p.end[0])}, y: ${n(p.end[1])}))`;
  }
  const centre = paint.oval ? `UnitPoint(x: ${n(paint.oval.x)}, y: ${n(paint.oval.y)})` : '.center';
  if (paint.type === 'angular') return `AngularGradient(stops: [${stops}], center: ${centre}${Math.abs(paint.angle - 90) > 0.5 ? `, angle: .degrees(${n(paint.angle - 90)})` : ''})`;
  return `RadialGradient(stops: [${stops}], center: ${centre}, startRadius: 0, endRadius: ${n(Math.max((paint.oval ? paint.oval.rx : 0.5) * node.width, (paint.oval ? paint.oval.ry : 0.5) * node.height))})`;
}

function shapeOf(node: SnapNode): string {
  if (node.kind === 'ellipse') return node.width === node.height ? 'Circle()' : 'Ellipse()';
  const r = node.radius;
  if (!cornersEqual(r)) return `UnevenRoundedRectangle(topLeadingRadius: ${n(r.tl)}, bottomLeadingRadius: ${n(r.bl)}, bottomTrailingRadius: ${n(r.br)}, topTrailingRadius: ${n(r.tr)})`;
  if (r.tl <= 0) return 'Rectangle()';
  return r.tl * 2 >= Math.min(node.width, node.height) ? 'Capsule()' : `RoundedRectangle(cornerRadius: ${n(r.tl)})`;
}

function padding(node: SnapNode): string[] {
  const p = node.layout.padding;
  if (sidesEqual(p)) return p.top > 0 ? [`.padding(${n(p.top)})${named(node.bound.paddingTop)}`] : [];
  if (p.top === p.bottom && p.left === p.right) return [p.left > 0 ? `.padding(.horizontal, ${n(p.left)})${named(node.bound.paddingLeft)}` : '', p.top > 0 ? `.padding(.vertical, ${n(p.top)})${named(node.bound.paddingTop)}` : ''].filter(Boolean);
  return [`.padding(EdgeInsets(top: ${n(p.top)}, leading: ${n(p.left)}, bottom: ${n(p.bottom)}, trailing: ${n(p.right)}))`];
}

/** Where the content sits in a frame that is larger than it. */
function alignment(node: SnapNode): string {
  const lay = node.layout;
  if (lay.mode === 'none' || lay.mode === 'grid') return '.topLeading';
  const main = lay.justify === 'center' ? 1 : lay.justify === 'end' ? 2 : 0;
  const cross = lay.align === 'center' ? 1 : lay.align === 'end' ? 2 : 0;
  const [h, v] = lay.mode === 'row' ? [main, cross] : [cross, main];
  return [['.topLeading', '.top', '.topTrailing'], ['.leading', '.center', '.trailing'], ['.bottomLeading', '.bottom', '.bottomTrailing']][v][h];
}

function frame(node: SnapNode): string[] {
  const place = node.kind === 'text' ? (node.text && node.text.alignH === 'center' ? '.center' : node.text && node.text.alignH === 'right' ? '.trailing' : '.leading') : alignment(node);
  const w = node.sizing.horizontal;
  const h = node.sizing.vertical;
  const holds = node.kind === 'frame' || node.kind === 'text' || node.kind === 'group';
  const at = holds && place !== '.center' ? `, alignment: ${place}` : '';
  const out: string[] = [];
  const fixed = [w === 'fixed' ? `width: ${n(node.width)}` : '', h === 'fixed' ? `height: ${n(node.height)}` : ''].filter(Boolean);
  const l = node.limits || {};
  const loose = [
    l.minWidth !== undefined ? `minWidth: ${n(l.minWidth)}` : '',
    w === 'fill' ? 'maxWidth: .infinity' : l.maxWidth !== undefined ? `maxWidth: ${n(l.maxWidth)}` : '',
    l.minHeight !== undefined ? `minHeight: ${n(l.minHeight)}` : '',
    h === 'fill' ? 'maxHeight: .infinity' : l.maxHeight !== undefined ? `maxHeight: ${n(l.maxHeight)}` : '',
  ].filter(Boolean);
  if (fixed.length > 0) out.push(`.frame(${fixed.join(', ')}${at})${named(node.bound.width || node.bound.height)}`);
  if (loose.length > 0) out.push(`.frame(${loose.join(', ')}${at})`);
  return out;
}

function stroke(node: SnapNode, shape: string): string[] {
  const s = node.stroke;
  if (!s || !hasStroke(node)) return [];
  const top = s.paints[s.paints.length - 1];
  const paint = fillOf(top, node);
  if (!paint) return [];
  const note = named(top.kind === 'solid' ? top.variable || s.style : s.style);
  const w = s.weights;
  if (!sidesEqual(w)) {
    const edges: Array<[string, number, string]> = [['top', w.top, 'height'], ['trailing', w.right, 'width'], ['bottom', w.bottom, 'height'], ['leading', w.left, 'width']];
    return edges.filter((e) => e[1] > 0).map((e) => `.overlay(alignment: .${e[0]}) { Rectangle().fill(${paint}).frame(${e[2]}: ${n(e[1])}) }${note}`);
  }
  const how = s.align === 'inside' ? 'strokeBorder' : 'stroke';
  const line = s.dashed ? `style: StrokeStyle(lineWidth: ${n(w.top)}, dash: [${n(w.top * 4)}])` : `lineWidth: ${n(w.top)}`;
  return [`.overlay { ${shape}.${how}(${paint}, ${line}) }${note}`];
}

function effects(node: SnapNode): string[] {
  const out: string[] = [];
  for (const e of node.effects) {
    const color = e.color || { r: 0, g: 0, b: 0, a: 1 };
    // SwiftUI's radius is about half of what Figma and CSS call blur.
    if (e.kind === 'drop-shadow') out.push(`.shadow(color: ${swiftColor(color)}, radius: ${n(e.blur / 2)}, x: ${n(e.x)}, y: ${n(e.y)})${named(e.variable || node.effectStyle)}`);
    else if (e.kind === 'layer-blur') out.push(`.blur(radius: ${n(e.blur / 2)})`);
  }
  return out;
}

function textLines(node: SnapNode, t: SnapText): string[] {
  const out = [`Text(${quoted(t.characters)})`, `.font(.custom(${quoted(t.fontFamily)}, size: ${n(t.fontSize)}))${named(t.style)}`, `.fontWeight(.${weight(t.fontWeight)})`];
  if (t.italic) out.push('.italic()');
  if (t.letterSpacing.value !== 0) out.push(`.kerning(${n(t.letterSpacing.unit === 'px' ? t.letterSpacing.value : (t.letterSpacing.value * t.fontSize) / 100)})`);
  if (t.lineHeight.unit !== 'auto') {
    // lineSpacing is what comes on top of the font's own line, which is about 1.2 times its size.
    const height = t.lineHeight.unit === 'px' ? t.lineHeight.value : (t.lineHeight.value * t.fontSize) / 100;
    const extra = height - t.fontSize * 1.2;
    if (extra > 0.5) out.push(`.lineSpacing(${n(Math.round(extra * 10) / 10)}) // line height ${n(height)}`);
  }
  const fill = topSolid(node.fills);
  if (fill) out.push(`.foregroundStyle(${swiftColor(fill.color)})${named(fill.variable || node.fillStyle)}`);
  if (t.textCase === 'upper') out.push('.textCase(.uppercase)');
  else if (t.textCase === 'lower') out.push('.textCase(.lowercase)');
  if (t.decoration === 'underline') out.push('.underline()');
  else if (t.decoration === 'strikethrough') out.push('.strikethrough()');
  if (t.alignH === 'center' || t.alignH === 'right') out.push(`.multilineTextAlignment(.${t.alignH === 'center' ? 'center' : 'trailing'})`);
  if (t.truncate) out.push(`.lineLimit(${Math.max(1, t.maxLines)})`);
  return out;
}

/** The opening of a stack: what kind, how its children line up and how far apart they are. */
function container(node: SnapNode): string {
  const lay = node.layout;
  const body = node.children.length > 0 ? ` {\n    // ${node.children.length} ${node.children.length === 1 ? 'layer' : 'layers'}${lay.justify === 'between' ? ', with a Spacer() between them' : ''}${lay.wrap ? '. SwiftUI has no wrapping stack, so this needs a custom Layout' : ''}\n}` : ' {}';
  const gap = lay.justify === 'between' ? 0 : lay.gap;
  if (lay.mode === 'row') return `HStack(alignment: .${lay.align === 'start' ? 'top' : lay.align === 'end' ? 'bottom' : lay.align === 'baseline' ? 'firstTextBaseline' : 'center'}, spacing: ${n(gap)})${body}`;
  if (lay.mode === 'column') return `VStack(alignment: .${lay.align === 'center' ? 'center' : lay.align === 'end' ? 'trailing' : 'leading'}, spacing: ${n(gap)})${body}`;
  if (lay.mode === 'grid') return `LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: ${n(lay.gap)}), count: ${Math.max(1, lay.columns)}), spacing: ${n(lay.crossGap)})${body}`;
  return `ZStack(alignment: .topLeading)${body}`;
}

export function swiftui(layer: SnapNode): string {
  const node = lineAsBox(layer);
  const shape = shapeOf(node);
  const image = node.fills.filter((p) => p.kind === 'image')[0];
  const lines: string[] = [];
  const after: string[] = [];
  if (node.kind === 'text' && node.text) lines.push(...textLines(node, node.text), ...frame(node));
  else if (node.kind === 'vector') {
    const fill = topSolid(node.fills) || (node.stroke ? topSolid(node.stroke.paints) : null);
    lines.push(`Image(${quoted(node.name)})`, '.resizable()');
    if (fill) lines.push('.renderingMode(.template)', `.foregroundStyle(${swiftColor(fill.color)})${named(fill.variable || node.fillStyle)}`);
    lines.push(`.frame(width: ${n(node.width)}, height: ${n(node.height)})`);
  } else {
    const empty = node.children.length === 0;
    const isShape = empty && (node.kind === 'rect' || node.kind === 'ellipse' || node.kind === 'line');
    const top = node.fills[node.fills.length - 1];
    const fill = top ? fillOf(top, node) : null;
    const note = named(top && top.kind === 'solid' ? top.variable || node.fillStyle : node.fillStyle);
    const inner = node.effects.filter((e) => e.kind === 'inner-shadow')[0];
    const inset = inner && inner.color ? `.shadow(.inner(color: ${swiftColor(inner.color)}, radius: ${n(inner.blur / 2)}, x: ${n(inner.x)}, y: ${n(inner.y)}))` : '';
    if (isShape && image && image.kind === 'image') {
      lines.push(`Image(${quoted(node.name)})`, '.resizable()', `.aspectRatio(contentMode: .${image.scaleMode === 'fit' ? 'fit' : 'fill'})`, ...frame(node), `.clipShape(${shape})`);
    } else if (isShape) {
      lines.push(shape, ...(fill ? [`.fill(${fill}${inset})${note}`] : ['.fill(.clear)']), ...frame(node));
    } else {
      lines.push(container(node), ...padding(node), ...frame(node));
      if (node.effects.some((e) => e.kind === 'background-blur')) lines.push(`.background(.ultraThinMaterial, in: ${shape}) // the closest to a background blur of ${n(node.effects.filter((e) => e.kind === 'background-blur')[0].blur)}`);
      if (image) lines.push(`.background { Image(${quoted(node.name)}).resizable().scaledToFill() }`);
      else if (fill) lines.push(shape === 'Rectangle()' && !inset ? `.background(${fill})${note}` : `.background(${fill}${inset}, in: ${shape})${note}`);
      if (node.clips && shape !== 'Rectangle()') lines.push(`.clipShape(${shape})`);
      else if (node.clips && node.children.length > 0) lines.push('.clipped()');
    }
    after.push(...stroke(node, shape));
  }
  after.push(...effects(node));
  if (node.opacity < 1) after.push(`.opacity(${n(node.opacity)})${named(node.bound.opacity)}`);
  if (node.rotation !== 0) after.push(`.rotationEffect(.degrees(${n(-node.rotation)}))`);
  return lines
    .concat(after)
    .map((line, i) => (i === 0 ? line : `    ${line}`))
    .join('\n');
}

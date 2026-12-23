// One layer as Jetpack Compose: the composable it would be, with its modifiers in the order that gives the same picture.
// Variables keep their Figma name in a comment behind the value.
import { num, snakeCase, type RGBA } from '@ofp/shared';
import { cornersEqual, cornerStops, hasStroke, lineAsBox, sidesEqual, topSolid, trimStops, type SnapNode, type SnapPaint, type SnapText } from './snapshot';

const n = (v: number) => num(v, 3);
const dp = (v: number) => `${n(v)}.dp`;
const sp = (v: number) => `${n(v)}.sp`;
const fl = (v: number) => `${n(v)}f`;
// A dollar sign starts a template in Kotlin, so it is escaped as well.
const quoted = (s: string) => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\$/g, '\\$').replace(/\r\n|\r|\n|\u2028/g, '\\n')}"`;
const named = (variable: string | undefined) => (variable ? ` // ${variable.replace(/[\r\n]+/g, ' ')}` : '');

const WEIGHTS: Record<number, string> = { 100: 'Thin', 200: 'ExtraLight', 300: 'Light', 400: 'Normal', 500: 'Medium', 600: 'SemiBold', 700: 'Bold', 800: 'ExtraBold', 900: 'Black' };

export function composeColor(c: RGBA): string {
  const hex = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0').toUpperCase();
  return `Color(0x${hex(c.a)}${hex(c.r)}${hex(c.g)}${hex(c.b)})`;
}

/** "ic_check" from "Icon / Check": Android only takes lower case letters, digits and underscores, and no digit in front. */
export function drawableName(name: string): string {
  const plain = snakeCase(name).replace(/[^a-z0-9_]+/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '') || 'image';
  return /^[0-9]/.test(plain) ? `img_${plain}` : plain;
}

function brush(paint: SnapPaint): { text: string; note: string } | null {
  if (paint.kind === 'solid') return { text: composeColor(paint.color), note: named(paint.variable) };
  if (paint.kind !== 'gradient') return null;
  const stops = (paint.type === 'linear' ? trimStops(cornerStops(paint)) : paint.stops).map((s) => `${fl(s.position)} to ${composeColor({ ...s.color, a: s.color.a * paint.opacity })}`).join(', ');
  if (paint.type === 'radial' || paint.type === 'diamond') return { text: `Brush.radialGradient(${stops})`, note: '' };
  if (paint.type === 'angular') return { text: `Brush.sweepGradient(${stops})`, note: '' };
  const turn = (((Math.round(paint.angle / 45) * 45) % 360) + 360) % 360;
  const exact = Math.abs((((paint.angle - turn) % 360) + 540) % 360 - 180) < 0.5;
  const far = 'Float.POSITIVE_INFINITY';
  const line: Record<number, string> = {
    0: `Brush.verticalGradient(${stops}, startY = ${far}, endY = 0f)`,
    45: `Brush.linearGradient(${stops}, start = Offset(0f, ${far}), end = Offset(${far}, 0f))`,
    90: `Brush.horizontalGradient(${stops})`,
    135: `Brush.linearGradient(${stops})`,
    180: `Brush.verticalGradient(${stops})`,
    225: `Brush.linearGradient(${stops}, start = Offset(${far}, 0f), end = Offset(0f, ${far}))`,
    270: `Brush.horizontalGradient(${stops}, startX = ${far}, endX = 0f)`,
    315: `Brush.linearGradient(${stops}, start = Offset(${far}, ${far}), end = Offset.Zero)`,
  };
  return { text: line[turn], note: exact ? '' : ` // ${n(paint.angle)} degrees in Figma` };
}

function shapeOf(node: SnapNode): string {
  if (node.kind === 'ellipse') return 'CircleShape';
  const r = node.radius;
  if (!cornersEqual(r)) return `RoundedCornerShape(topStart = ${dp(r.tl)}, topEnd = ${dp(r.tr)}, bottomEnd = ${dp(r.br)}, bottomStart = ${dp(r.bl)})`;
  if (r.tl <= 0) return 'RectangleShape';
  return r.tl * 2 >= Math.min(node.width, node.height) ? 'CircleShape' : `RoundedCornerShape(${dp(r.tl)})`;
}

function sizing(node: SnapNode, parent: SnapNode | null): string[] {
  const out: string[] = [];
  const w = node.sizing.horizontal;
  const h = node.sizing.vertical;
  const mode = parent && !node.absolute ? parent.layout.mode : 'none';
  if (w === 'fixed' && h === 'fixed') out.push(node.width === node.height ? `.size(${dp(node.width)})${named(node.bound.width)}` : `.size(width = ${dp(node.width)}, height = ${dp(node.height)})${named(node.bound.width || node.bound.height)}`);
  else {
    if (w === 'fixed') out.push(`.width(${dp(node.width)})${named(node.bound.width)}`);
    if (h === 'fixed') out.push(`.height(${dp(node.height)})${named(node.bound.height)}`);
  }
  // Inside a row, filling means taking a share of what is left.
  if (w === 'fill') out.push(mode === 'row' ? '.weight(1f)' : '.fillMaxWidth()');
  if (h === 'fill') out.push(mode === 'column' ? '.weight(1f)' : '.fillMaxHeight()');
  const l = node.limits;
  if (l) {
    const range = (min: number | undefined, max: number | undefined) => [min !== undefined ? `min = ${dp(min)}` : '', max !== undefined ? `max = ${dp(max)}` : ''].filter(Boolean).join(', ');
    if (range(l.minWidth, l.maxWidth)) out.push(`.widthIn(${range(l.minWidth, l.maxWidth)})`);
    if (range(l.minHeight, l.maxHeight)) out.push(`.heightIn(${range(l.minHeight, l.maxHeight)})`);
  }
  return out;
}

function padding(node: SnapNode): string[] {
  const p = node.layout.padding;
  if (sidesEqual(p)) return p.top > 0 ? [`.padding(${dp(p.top)})${named(node.bound.paddingTop)}`] : [];
  if (p.top === p.bottom && p.left === p.right) return [`.padding(horizontal = ${dp(p.left)}, vertical = ${dp(p.top)})${named(node.bound.paddingLeft || node.bound.paddingTop)}`];
  return [`.padding(start = ${dp(p.left)}, top = ${dp(p.top)}, end = ${dp(p.right)}, bottom = ${dp(p.bottom)})`];
}

/** Everything around the content: turned and faded first, then shadow, clip, fill, border and padding. */
function modifiers(node: SnapNode, parent: SnapNode | null, paintFill: boolean): string[] {
  const shape = shapeOf(node);
  const out = sizing(node, parent);
  if (node.rotation !== 0) out.push(`.rotate(${fl(-node.rotation)})`);
  if (node.opacity < 1) out.push(`.alpha(${fl(node.opacity)})${named(node.bound.opacity)}`);
  const shadow = (e: SnapNode['effects'][number]) => `Shadow(radius = ${dp(e.blur)}, spread = ${dp(e.spread)}, color = ${composeColor(e.color || { r: 0, g: 0, b: 0, a: 1 })}, offset = DpOffset(${dp(e.x)}, ${dp(e.y)}))`;
  for (const e of node.effects) {
    if (e.kind === 'layer-blur') out.push(`.blur(${dp(e.blur)})`);
    else if (e.kind === 'drop-shadow') out.push(`.dropShadow(${shape}, ${shadow(e)})${named(e.variable || node.effectStyle) || ' // Compose 1.9 or later'}`);
  }
  const rounded = shape !== 'RectangleShape';
  if (node.clips && node.children.length > 0) out.push(rounded ? `.clip(${shape})` : '.clipToBounds()');
  if (paintFill) {
    for (const paint of node.fills) {
      const b = brush(paint);
      if (b) out.push(`.background(${b.text}${rounded ? `, ${shape}` : ''})${b.note || named(node.fillStyle)}`);
    }
  }
  for (const e of node.effects) if (e.kind === 'inner-shadow') out.push(`.innerShadow(${shape}, ${shadow(e)})${named(e.variable || node.effectStyle) || ' // Compose 1.9 or later'}`);
  if (node.stroke && hasStroke(node)) {
    const top = brush(node.stroke.paints[node.stroke.paints.length - 1]);
    const w = node.stroke.weights;
    if (top && sidesEqual(w)) out.push(`.border(${dp(w.top)}, ${top.text}${rounded ? `, ${shape}` : ''})${top.note || named(node.stroke.style)}`);
    else if (top) out.push(`// Border on some sides only: ${['top', 'right', 'bottom', 'left'].map((s) => `${s} ${n(w[s as keyof typeof w])}`).join(', ')} in ${top.text}. Draw it with drawBehind.`);
  }
  return out.concat(padding(node));
}

const chain = (list: string[], indent: string) => (list.length === 0 ? 'Modifier' : `Modifier\n${list.map((l) => `${indent}    ${l}`).join('\n')}`);

/** Where a comment starts in a line of code, leaving slashes inside quotes alone. -1 when there is none. */
function commentAt(line: string): number {
  let quotes = false;
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '\\') i++;
    else if (line[i] === '"') quotes = !quotes;
    else if (!quotes && line[i] === '/' && line[i + 1] === '/') return i;
  }
  return -1;
}

/** A comma after an argument, in front of any comment that follows it. */
function withComma(arg: string): string {
  const lines = arg.split('\n');
  for (let i = lines.length - 1; i >= 0; i--) {
    const at = commentAt(lines[i]);
    const code = (at === -1 ? lines[i] : lines[i].slice(0, at)).replace(/\s+$/, '');
    if (code === '') continue;
    lines[i] = `${code},${at === -1 ? '' : ` ${lines[i].slice(at)}`}`;
    break;
  }
  return lines.join('\n');
}

const call = (name: string, args: string[], body = ''): string => `${name}(\n${args.map((a) => `    ${withComma(a)}`).join('\n')}\n)${body}`;

function text(node: SnapNode, t: SnapText, parent: SnapNode | null): string {
  const words = t.textCase === 'upper' ? t.characters.toUpperCase() : t.textCase === 'lower' ? t.characters.toLowerCase() : t.characters;
  const args = [`text = ${quoted(words)}`];
  const mods = modifiers(node, parent, false);
  if (mods.length > 0) args.push(`modifier = ${chain(mods, '    ')}`);
  const fill = topSolid(node.fills);
  if (fill) args.push(`color = ${composeColor(fill.color)}${named(fill.variable || node.fillStyle)}`);
  args.push(`fontSize = ${sp(t.fontSize)}${named(t.style)}`);
  if (t.italic) args.push('fontStyle = FontStyle.Italic');
  args.push(`fontWeight = ${WEIGHTS[t.fontWeight] ? `FontWeight.${WEIGHTS[t.fontWeight]}` : `FontWeight(${Math.round(t.fontWeight)})`}`);
  args.push(`fontFamily = FontFamily(Font(R.font.${drawableName(t.fontFamily)}))`);
  if (t.letterSpacing.value !== 0) args.push(`letterSpacing = ${t.letterSpacing.unit === 'px' ? sp(t.letterSpacing.value) : `${n(t.letterSpacing.value / 100)}.em`}`);
  if (t.decoration !== 'none') args.push(`textDecoration = TextDecoration.${t.decoration === 'underline' ? 'Underline' : 'LineThrough'}`);
  if (t.alignH !== 'left') args.push(`textAlign = TextAlign.${t.alignH === 'center' ? 'Center' : t.alignH === 'right' ? 'End' : 'Justify'}`);
  if (t.lineHeight.unit !== 'auto') args.push(`lineHeight = ${sp(t.lineHeight.unit === 'px' ? t.lineHeight.value : (t.lineHeight.value * t.fontSize) / 100)}`);
  if (t.truncate) args.push('overflow = TextOverflow.Ellipsis', `maxLines = ${Math.max(1, t.maxLines)}`);
  return call('Text', args);
}

function container(node: SnapNode, parent: SnapNode | null): string {
  const lay = node.layout;
  const args = [`modifier = ${chain(modifiers(node, parent, true), '    ')}`];
  const count = node.children.length;
  const body = count === 0 ? ' {}' : ` {\n    // ${count} ${count === 1 ? 'layer' : 'layers'}\n}`;
  const spread = (axis: 'Horizontally' | 'Vertically', side: Record<string, string>) => {
    if (lay.justify === 'between') return 'Arrangement.SpaceBetween';
    if (lay.gap === 0) return `Arrangement.${side[lay.justify]}`;
    return lay.justify === 'start' ? `Arrangement.spacedBy(${dp(lay.gap)})` : `Arrangement.spacedBy(${dp(lay.gap)}, Alignment.${lay.justify === 'center' ? `Center${axis}` : side.end})`;
  };
  const note = lay.justify === 'between' ? '' : named(node.bound.gap);
  if (lay.mode === 'row') {
    args.push(`horizontalArrangement = ${spread('Horizontally', { start: 'Start', center: 'Center', end: 'End' })}${note}`);
    if (lay.wrap) {
      args.push(`verticalArrangement = ${lay.spreadLines ? 'Arrangement.SpaceBetween' : `Arrangement.spacedBy(${dp(lay.crossGap)})`}`);
      return call('FlowRow', args, body);
    }
    if (lay.align !== 'start' && lay.align !== 'baseline') args.push(`verticalAlignment = Alignment.${lay.align === 'center' ? 'CenterVertically' : 'Bottom'}`);
    return call('Row', args, body);
  }
  if (lay.mode === 'column') {
    args.push(`verticalArrangement = ${spread('Vertically', { start: 'Top', center: 'Center', end: 'Bottom' })}${note}`);
    if (lay.align === 'center' || lay.align === 'end') args.push(`horizontalAlignment = Alignment.${lay.align === 'center' ? 'CenterHorizontally' : 'End'}`);
    return call('Column', args, body);
  }
  if (lay.mode === 'grid') {
    args.unshift(`columns = GridCells.Fixed(${Math.max(1, lay.columns)})`);
    args.push(`horizontalArrangement = Arrangement.spacedBy(${dp(lay.gap)})`, `verticalArrangement = Arrangement.spacedBy(${dp(lay.crossGap)})`);
    return call('LazyVerticalGrid', args, body);
  }
  return count === 0 ? call('Box', args) : call('Box', args, body);
}

export function compose(layer: SnapNode, parent: SnapNode | null): string {
  const node = lineAsBox(layer);
  if (node.kind === 'text' && node.text) return text(node, node.text, parent);
  const image = node.fills.filter((p) => p.kind === 'image')[0];
  if (node.kind === 'vector') {
    const fill = topSolid(node.fills) || (node.stroke ? topSolid(node.stroke.paints) : null);
    return call('Icon', [`painter = painterResource(R.drawable.${drawableName(node.name)})`, `contentDescription = ${node.alt ? quoted(node.alt) : 'null'}`, `modifier = Modifier.size(width = ${dp(node.width)}, height = ${dp(node.height)})`, ...(fill ? [`tint = ${composeColor(fill.color)}${named(fill.variable || node.fillStyle)}`] : [])]);
  }
  if (image && image.kind === 'image' && node.children.length === 0) {
    return call('Image', [
      `painter = painterResource(R.drawable.${drawableName(node.name)})`,
      `contentDescription = ${node.alt ? quoted(node.alt) : 'null'}`,
      `modifier = ${chain(modifiers({ ...node, fills: [] }, parent, false).concat(shapeOf(node) === 'RectangleShape' ? [] : [`.clip(${shapeOf(node)})`]), '    ')}`,
      `contentScale = ContentScale.${image.scaleMode === 'fit' ? 'Fit' : 'Crop'}`,
    ]);
  }
  return container(node, parent);
}

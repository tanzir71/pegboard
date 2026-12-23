// Styles as plain data: what a typography, shadow or gradient token turns into, and what Scales writes.
// A field can carry a variable to bind to beside its value, so the style follows the variable from then on.
import type { RGBA } from '@ofp/shared';
import { parseColor } from './colorparse';
import { ExprError, type ExprValue } from './expr';
import { weightFromStyle } from './model';

/** A variable by collection and name, the way a plan names one that may not exist yet. */
export interface VarRef {
  collection: string;
  name: string;
}

export type TextBindField = 'fontFamily' | 'fontSize' | 'fontStyle' | 'fontWeight' | 'letterSpacing' | 'lineHeight' | 'paragraphSpacing' | 'paragraphIndent';

export interface TextSpec {
  kind: 'text';
  name: string;
  description: string;
  family: string;
  /** A style name such as "Semi Bold". '' picks one by weight. */
  style: string;
  weight: number;
  size: number;
  lineHeight: { unit: 'AUTO' } | { unit: 'PIXELS' | 'PERCENT'; value: number };
  letterSpacing: { unit: 'PIXELS' | 'PERCENT'; value: number };
  paragraphSpacing?: number;
  paragraphIndent?: number;
  textCase?: 'ORIGINAL' | 'UPPER' | 'LOWER' | 'TITLE' | 'SMALL_CAPS';
  decoration?: 'NONE' | 'UNDERLINE' | 'STRIKETHROUGH';
  bind: Partial<Record<TextBindField, VarRef>>;
}

export type ShadowField = 'color' | 'x' | 'y' | 'blur' | 'spread';
export interface ShadowSpec {
  inner: boolean;
  x: number;
  y: number;
  blur: number;
  spread: number;
  color: RGBA;
  bind: Partial<Record<ShadowField, VarRef>>;
}
export interface EffectSpec {
  kind: 'effect';
  name: string;
  description: string;
  shadows: ShadowSpec[];
}

export interface GradientStop {
  /** 0 to 1. */
  position: number;
  color: RGBA;
  bind?: VarRef;
}
export interface PaintSpec {
  kind: 'paint';
  name: string;
  description: string;
  paint: { type: 'solid'; color: RGBA; bind?: VarRef } | { type: 'linear' | 'radial'; /** CSS degrees: 0 points up, 90 right. */ angle: number; stops: GradientStop[] };
}

export type StyleSpec = TextSpec | EffectSpec | PaintSpec;
export type StyleKind = StyleSpec['kind'];

export interface StyleNames {
  text: string[];
  effect: string[];
  paint: string[];
}

export const STYLE_WORD: Record<StyleKind, string> = { text: 'Text style', effect: 'Effect style', paint: 'Colour style' };

// ---------------------------------------------------------------------------------------------
// Composite tokens as written in a file
// ---------------------------------------------------------------------------------------------

export interface ParsedShadow {
  inner: boolean;
  x: string;
  y: string;
  blur: string;
  spread: string;
  color: string;
}

/** A composite token with every field still as text: a value, a reference or a formula. */
export type ParsedStyle =
  | { kind: 'text'; fields: Record<string, string> }
  | { kind: 'effect'; shadows: ParsedShadow[] }
  | { kind: 'paint'; type: 'linear' | 'radial'; angle: number; stops: Array<{ color: string; position: string }> }
  /** "{typography.body}": the same as another composite token. */
  | { kind: 'same'; ref: string };

type Obj = { [key: string]: unknown };
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

/** One field as text. Objects are the { value, unit } and { components } forms. */
function fieldText(raw: unknown): string {
  if (typeof raw === 'string') return raw.trim();
  if (typeof raw === 'number') return String(raw);
  if (Array.isArray(raw)) return fieldText(raw[0]);
  if (!isObj(raw)) return '';
  if (typeof raw.value === 'number') return `${raw.value}${typeof raw.unit === 'string' ? raw.unit : ''}`;
  if (Array.isArray(raw.components) && raw.components.length === 3) {
    const a = typeof raw.alpha === 'number' ? raw.alpha : 1;
    const c = raw.components.map((v) => (typeof v === 'number' ? v : 0));
    if (raw.colorSpace === 'srgb') return `rgb(${c.map((v) => v * 255).join(' ')} / ${a})`;
    if (raw.colorSpace === 'oklch') return `oklch(${c.join(' ')} / ${a})`;
    if (typeof raw.hex === 'string') return `rgba(${raw.hex}, ${a})`;
  }
  return '';
}

const pick = (o: Obj, ...keys: string[]): string => {
  for (const key of keys) if (o[key] !== undefined) return fieldText(o[key]);
  return '';
};

/** Splits on commas or spaces that are not inside brackets or braces. */
export function splitTop(text: string, by: ',' | ' '): string[] {
  const out: string[] = [];
  let depth = 0;
  let buf = '';
  for (let i = 0; i < text.length; i++) {
    const ch = text.charAt(i);
    if (ch === '(' || ch === '{') depth++;
    if (ch === ')' || ch === '}') depth--;
    if (depth === 0 && (by === ',' ? ch === ',' : /\s/.test(ch))) {
      if (buf.trim() !== '') out.push(buf.trim());
      buf = '';
    } else buf += ch;
  }
  if (buf.trim() !== '') out.push(buf.trim());
  return out;
}

const LENGTH = /^(?:[-+]?(?:\d+\.?\d*|\.\d+)(?:px|rem)?|calc\([\s\S]*\))$/i;

/** "0 1px 2px rgb(0 0 0 / 0.05), 0 0 0 1px var(--ring)" as shadows, or null when it is not a shadow list. */
export function shadowFromCss(text: string): ParsedShadow[] | null {
  const out: ParsedShadow[] = [];
  for (const part of splitTop(text, ',')) {
    const words = splitTop(part, ' ');
    const inner = words.some((w) => w.toLowerCase() === 'inset');
    const lengths: string[] = [];
    const rest: string[] = [];
    for (const w of words) {
      if (w.toLowerCase() === 'inset') continue;
      if (LENGTH.test(w)) lengths.push(w);
      else rest.push(w);
    }
    if (lengths.length < 2 || lengths.length > 4 || rest.length > 1) return null;
    out.push({ inner, x: lengths[0], y: lengths[1], blur: lengths[2] || '0', spread: lengths[3] || '0', color: rest[0] || '#000000' });
  }
  return out.length > 0 ? out : null;
}

const SIDES: Record<string, number> = { 'to top': 0, 'to top right': 45, 'to right': 90, 'to bottom right': 135, 'to bottom': 180, 'to bottom left': 225, 'to left': 270, 'to top left': 315 };

/** "linear-gradient(90deg, {color.a} 0%, #fff 100%)" as stops, or null. */
export function gradientFromCss(text: string): ParsedStyle | null {
  const m = /^(linear|radial)-gradient\(([\s\S]*)\)$/i.exec(text.trim());
  if (!m) return null;
  const type = m[1].toLowerCase() as 'linear' | 'radial';
  const parts = splitTop(m[2], ',');
  let angle = 180;
  const first = (parts[0] || '').toLowerCase().replace(/\s+/g, ' ');
  const degrees = /^(-?[\d.]+)deg$/.exec(first);
  const side = SIDES[first] !== undefined ? SIDES[first] : SIDES[first.replace(/^to (left|right) (top|bottom)$/, 'to $2 $1')];
  if (degrees || side !== undefined) {
    angle = degrees ? parseFloat(degrees[1]) : side;
    parts.shift();
  } else if (type === 'radial' && /^(circle|ellipse|closest|farthest|at )/.test(first)) parts.shift();
  if (parts.length < 2) return null;
  const stops = parts.map((part, i) => {
    const words = splitTop(part, ' ');
    return { color: words[0], position: words[1] || `${(i / (parts.length - 1)) * 100}%` };
  });
  return { kind: 'paint', type, angle, stops };
}

/** Reads a composite token's value. A string says why it cannot become a style. */
export function readStyle(hint: string, raw: unknown): ParsedStyle | string {
  if (typeof raw === 'string') {
    const ref = /^\{([^{}]+)\}$/.exec(raw.trim());
    if (ref) return { kind: 'same', ref: ref[1].trim() };
    const css = hint === 'gradient' ? gradientFromCss(raw) : hint === 'shadow' || hint === 'boxshadow' ? shadowFromCss(raw) : null;
    if (Array.isArray(css)) return { kind: 'effect', shadows: css };
    return css || 'Is written in a way this tool cannot read';
  }
  if (hint === 'typography') {
    if (!isObj(raw)) return 'Has no fields';
    const fields: Record<string, string> = {
      family: pick(raw, 'fontFamily', 'fontFamilies'),
      weight: pick(raw, 'fontWeight', 'fontWeights', 'fontStyle'),
      size: pick(raw, 'fontSize', 'fontSizes'),
      lineHeight: pick(raw, 'lineHeight', 'lineHeights'),
      letterSpacing: pick(raw, 'letterSpacing'),
      paragraphSpacing: pick(raw, 'paragraphSpacing'),
      paragraphIndent: pick(raw, 'paragraphIndent'),
      textCase: pick(raw, 'textCase', 'textTransform'),
      decoration: pick(raw, 'textDecoration'),
    };
    if (fields.family === '' && fields.size === '') return 'Has neither a font nor a size';
    return { kind: 'text', fields };
  }
  if (hint === 'gradient') {
    if (!Array.isArray(raw) || raw.length < 2) return 'Has fewer than two colours';
    const stops = raw.map((s, i) => (isObj(s) ? { color: fieldText(s.color), position: s.position === undefined ? String(i / (raw.length - 1)) : fieldText(s.position) } : { color: '', position: '0' }));
    // The token format gives no direction. Left to right is the one its own examples draw.
    return { kind: 'paint', type: 'linear', angle: 90, stops };
  }
  const list = Array.isArray(raw) ? raw : [raw];
  const shadows: ParsedShadow[] = [];
  for (const item of list) {
    if (!isObj(item)) return 'Has a shadow that cannot be read';
    shadows.push({
      inner: item.inset === true || fieldText(item.type).toLowerCase().indexOf('inner') === 0,
      x: pick(item, 'x', 'offsetX') || '0',
      y: pick(item, 'y', 'offsetY') || '0',
      blur: pick(item, 'blur') || '0',
      spread: pick(item, 'spread') || '0',
      color: pick(item, 'color') || '#000000',
    });
  }
  return shadows.length > 0 ? { kind: 'effect', shadows } : 'Has no shadows';
}

/** A border token as the two variables Figma can hold: its colour and its width. */
export function readBorder(raw: unknown): { color: string; width: string } | null {
  if (!isObj(raw)) return null;
  const color = pick(raw, 'color');
  const width = pick(raw, 'width');
  return color === '' && width === '' ? null : { color, width };
}

// ---------------------------------------------------------------------------------------------
// From text fields to a finished style
// ---------------------------------------------------------------------------------------------

export interface StyleContext {
  /** Works out a value, a reference or a formula. Throws an ExprError with the reason. */
  work: (text: string) => ExprValue;
  /** The variable a whole-value reference lands on, or null. */
  variable: (text: string) => VarRef | null;
  /** Another composite token. */
  style: (ref: string) => ParsedStyle | null;
}

const CASES: Record<string, TextSpec['textCase']> = { none: 'ORIGINAL', original: 'ORIGINAL', uppercase: 'UPPER', upper: 'UPPER', lowercase: 'LOWER', lower: 'LOWER', capitalize: 'TITLE', title: 'TITLE', 'small-caps': 'SMALL_CAPS', small_caps: 'SMALL_CAPS' };
const LINES: Record<string, TextSpec['decoration']> = { none: 'NONE', underline: 'UNDERLINE', 'line-through': 'STRIKETHROUGH', strikethrough: 'STRIKETHROUGH' };

function amount(value: ExprValue, what: string): { value: number; unit: string } {
  if (value.kind === 'number') return { value: value.value, unit: value.unit };
  throw new ExprError(`Has a ${what} that is not a number`);
}
function pixels(value: ExprValue, what: string): number {
  const n = amount(value, what);
  if (n.unit !== '' && n.unit !== 'px') throw new ExprError(`Has a ${what} in "${n.unit}", which has no fixed pixel value`);
  return n.value;
}
const wordOf = (value: ExprValue): string => (value.kind === 'string' ? value.value : value.kind === 'number' ? String(value.value) : '');

/** A bare 1.5 is a multiple of the font size; anything above 4 can only be pixels. */
export function toLineHeight(n: { value: number; unit: string }): TextSpec['lineHeight'] {
  if (n.unit === '%') return { unit: 'PERCENT', value: n.value };
  if (n.unit === 'em' || (n.unit === '' && n.value <= 4)) return { unit: 'PERCENT', value: Math.round(n.value * 10000) / 100 };
  return { unit: 'PIXELS', value: n.value };
}

export function buildStyle(name: string, description: string, parsed: ParsedStyle, ctx: StyleContext, depth = 0): StyleSpec {
  if (parsed.kind === 'same') {
    const other = depth < 10 ? ctx.style(parsed.ref) : null;
    if (!other) throw new ExprError(`Points to ${parsed.ref}, which is not a style in this import`);
    return buildStyle(name, description, other, ctx, depth + 1);
  }
  if (parsed.kind === 'effect') {
    const shadows = parsed.shadows.map((s): ShadowSpec => {
      const color = ctx.work(s.color);
      if (color.kind !== 'color') throw new ExprError('Has a shadow colour that is not a colour');
      const bind: ShadowSpec['bind'] = {};
      for (const field of ['color', 'x', 'y', 'blur', 'spread'] as ShadowField[]) {
        const ref = ctx.variable(s[field]);
        if (ref) bind[field] = ref;
      }
      return { inner: s.inner, x: pixels(ctx.work(s.x), 'shadow offset'), y: pixels(ctx.work(s.y), 'shadow offset'), blur: Math.max(0, pixels(ctx.work(s.blur), 'shadow blur')), spread: pixels(ctx.work(s.spread), 'shadow spread'), color: color.color, bind };
    });
    return { kind: 'effect', name, description, shadows };
  }
  if (parsed.kind === 'paint') {
    const stops = parsed.stops.map((s): GradientStop => {
      const color = ctx.work(s.color);
      if (color.kind !== 'color') throw new ExprError('Has a gradient stop that is not a colour');
      const at = amount(ctx.work(s.position), 'gradient position');
      const ref = ctx.variable(s.color);
      const stop: GradientStop = { position: Math.min(1, Math.max(0, at.unit === '%' ? at.value / 100 : at.value)), color: color.color };
      if (ref) stop.bind = ref;
      return stop;
    });
    return { kind: 'paint', name, description, paint: { type: parsed.type, angle: parsed.angle, stops } };
  }

  const f = parsed.fields;
  const bind: TextSpec['bind'] = {};
  const bound = (field: TextBindField, text: string) => {
    const ref = ctx.variable(text);
    if (ref) bind[field] = ref;
  };
  // A stack such as "Geist, sans-serif" keeps its first family: Figma sets one.
  const familyText = splitTop(f.family, ',')[0] || '';
  const family = (/[{]|^var\(|^\$/.test(familyText) ? wordOf(ctx.work(familyText)).split(',')[0] : familyText).replace(/^["']|["']$/g, '').trim();
  if (family === '') throw new ExprError('Has no font family');
  bound('fontFamily', familyText);

  let weight = 400;
  let style = '';
  if (f.weight !== '') {
    const plain = /^[a-z][a-z\s-]*$/i.test(f.weight);
    const value: ExprValue = plain ? { kind: 'string', value: f.weight } : ctx.work(f.weight);
    const named = value.kind === 'string' && !/^\d+$/.test(value.value);
    if (named) {
      style = wordOf(value);
      weight = weightFromStyle(style);
    } else weight = parseFloat(wordOf(value)) || 400;
    bound(named ? 'fontStyle' : 'fontWeight', f.weight);
  }

  const size = f.size === '' ? 16 : pixels(ctx.work(f.size), 'font size');
  if (!(size >= 1)) throw new ExprError('Has a font size below 1');
  bound('fontSize', f.size);

  let lineHeight: TextSpec['lineHeight'] = { unit: 'AUTO' };
  if (f.lineHeight !== '' && !/^(auto|normal)$/i.test(f.lineHeight)) {
    lineHeight = toLineHeight(amount(ctx.work(f.lineHeight), 'line height'));
    // A bound line height is read as pixels, so only a pixel value may be bound.
    if (lineHeight.unit === 'PIXELS') bound('lineHeight', f.lineHeight);
  }
  let letterSpacing: TextSpec['letterSpacing'] = { unit: 'PIXELS', value: 0 };
  if (f.letterSpacing !== '' && !/^normal$/i.test(f.letterSpacing)) {
    const n = amount(ctx.work(f.letterSpacing), 'letter spacing');
    letterSpacing = n.unit === '%' ? { unit: 'PERCENT', value: n.value } : n.unit === 'em' ? { unit: 'PERCENT', value: Math.round(n.value * 10000) / 100 } : { unit: 'PIXELS', value: n.value };
    if (letterSpacing.unit === 'PIXELS') bound('letterSpacing', f.letterSpacing);
  }
  const spec: TextSpec = { kind: 'text', name, description, family, style, weight, size, lineHeight, letterSpacing, bind };
  if (f.paragraphSpacing !== '') {
    spec.paragraphSpacing = Math.max(0, pixels(ctx.work(f.paragraphSpacing), 'paragraph spacing'));
    bound('paragraphSpacing', f.paragraphSpacing);
  }
  if (f.paragraphIndent !== '') {
    spec.paragraphIndent = Math.max(0, pixels(ctx.work(f.paragraphIndent), 'paragraph indent'));
    bound('paragraphIndent', f.paragraphIndent);
  }
  const word = (text: string) => (/[{]|^var\(|^\$/.test(text) ? wordOf(ctx.work(text)) : text).toLowerCase();
  if (f.textCase !== '') spec.textCase = CASES[word(f.textCase)] || 'ORIGINAL';
  if (f.decoration !== '') spec.decoration = LINES[word(f.decoration)] || 'NONE';
  return spec;
}

// ---------------------------------------------------------------------------------------------
// Helpers for writing them
// ---------------------------------------------------------------------------------------------

const flatName = (s: string) => s.toLowerCase().replace(/[\s_-]+/g, '');

/** The font style to use: the one named, or the closest weight in the family. Null when the family is not installed. */
export function pickFontStyle(styles: ReadonlyArray<string>, wanted: string, weight: number): string | null {
  if (styles.length === 0) return null;
  if (wanted !== '') {
    const exact = styles.find((s) => flatName(s) === flatName(wanted));
    if (exact) return exact;
  }
  const italic = /italic|oblique/i.test(wanted);
  const same = styles.filter((s) => /italic|oblique/i.test(s) === italic);
  const pool = same.length > 0 ? same : styles;
  let best = pool[0];
  for (const s of pool) {
    const gap = Math.abs(weightFromStyle(s) - weight);
    const bestGap = Math.abs(weightFromStyle(best) - weight);
    // "Regular" beats "Condensed Regular" at the same weight.
    if (gap < bestGap || (gap === bestGap && s.length < best.length)) best = s;
  }
  return best;
}

/** Figma's gradient matrix for a CSS angle: it maps the layer's unit square onto a gradient that runs left to right. */
export function gradientTransform(angle: number): [[number, number, number], [number, number, number]] {
  const rad = (angle * Math.PI) / 180;
  const dx = Math.sin(rad);
  const dy = -Math.cos(rad);
  // Long enough that the first and last colour land in the corners, as CSS does.
  const length = Math.abs(dx) + Math.abs(dy);
  const sx = 0.5 - (dx * length) / 2;
  const sy = 0.5 - (dy * length) / 2;
  const clean = (v: number) => (Math.abs(v) < 1e-9 ? 0 : v);
  return [
    [clean(dx / length), clean(dy / length), clean(-(sx * dx + sy * dy) / length)],
    [clean(-dy / length), clean(dx / length), clean(0.5 - (-sx * dy + sy * dx) / length)],
  ];
}

/** A CSS background for a style's preview tile. */
export function paintCss(spec: PaintSpec): string {
  const css = (c: RGBA) => `rgba(${Math.round(c.r * 255)}, ${Math.round(c.g * 255)}, ${Math.round(c.b * 255)}, ${c.a})`;
  if (spec.paint.type === 'solid') return css(spec.paint.color);
  const stops = spec.paint.stops.map((s) => `${css(s.color)} ${s.position * 100}%`).join(', ');
  return spec.paint.type === 'linear' ? `linear-gradient(${spec.paint.angle}deg, ${stops})` : `radial-gradient(${stops})`;
}

export function shadowCss(shadows: ReadonlyArray<ShadowSpec>): string {
  return shadows.map((s) => `${s.inner ? 'inset ' : ''}${s.x}px ${s.y}px ${s.blur}px ${s.spread}px rgba(${Math.round(s.color.r * 255)}, ${Math.round(s.color.g * 255)}, ${Math.round(s.color.b * 255)}, ${Math.round(s.color.a * 1000) / 1000})`).join(', ');
}

/** True for a colour value that is really a gradient. */
export const looksLikeGradient = (text: string): boolean => /^(linear|radial)-gradient\(/i.test(text.trim()) && parseColor(text) === null;

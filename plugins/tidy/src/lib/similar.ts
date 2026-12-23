// Select similar: what is compared between two layers, and how. Pure data in, booleans out.
import { num, rgbToCss, rgbToHex, type RGBA } from '@ofp/shared';
import { typeLabel } from './labels';

export type TraitKey =
  | 'type'
  | 'fill'
  | 'stroke'
  | 'strokeWeight'
  | 'radius'
  | 'opacity'
  | 'effects'
  | 'fontFamily'
  | 'fontStyle'
  | 'fontSize'
  | 'textStyle'
  | 'fillStyle'
  | 'component'
  | 'size'
  | 'name'
  | 'text';

/** In the order the panel lists them. */
export const TRAIT_KEYS: ReadonlyArray<TraitKey> = [
  'type',
  'fill',
  'stroke',
  'strokeWeight',
  'radius',
  'opacity',
  'effects',
  'fontFamily',
  'fontStyle',
  'fontSize',
  'textStyle',
  'fillStyle',
  'component',
  'size',
  'name',
  'text',
];

export const TRAIT_LABELS: Record<TraitKey, string> = {
  type: 'Layer type',
  fill: 'Fill colour',
  stroke: 'Stroke colour',
  strokeWeight: 'Stroke weight',
  radius: 'Corner radius',
  opacity: 'Opacity',
  effects: 'Effects',
  fontFamily: 'Font family',
  fontStyle: 'Font style',
  fontSize: 'Font size',
  textStyle: 'Text style',
  fillStyle: 'Fill style',
  component: 'Main component',
  size: 'Width and height',
  name: 'Name pattern',
  text: 'Text',
};

/** Cheapest checks first, so a scan can drop most layers before it reads their paints. */
export const TRAIT_COST: ReadonlyArray<TraitKey> = [
  'type',
  'name',
  'size',
  'opacity',
  'fontSize',
  'text',
  'fontFamily',
  'fontStyle',
  'textStyle',
  'fillStyle',
  'strokeWeight',
  'radius',
  'fill',
  'stroke',
  'effects',
  'component',
];

/** One visible paint. Solid colours carry their paint opacity as alpha; everything else is compared by a key. */
export type PaintSig = { kind: 'solid'; color: RGBA } | { kind: 'other'; type: string; key: string };

/**
 * What can be compared on one layer. A missing field means the layer does not have that property,
 * or has several values at once (mixed), so it can neither be ticked nor matched.
 */
export interface Traits {
  type?: string;
  /** Visible fills, bottom first. Empty when the layer has no visible fill. */
  fill?: PaintSig[];
  stroke?: PaintSig[];
  /** One weight, or top, right, bottom, left. [0] when no stroke is visible. */
  strokeWeight?: number[];
  /** One radius, or the four corners clockwise from top left. */
  radius?: number[];
  opacity?: number;
  /** One key per visible effect. Each starts with the effect type. */
  effects?: string[];
  fontFamily?: string;
  /** The weight and slant as Figma names them, such as "Semi Bold Italic". */
  fontStyle?: string;
  fontSize?: number;
  /** Style id, or '' when no style is applied. */
  textStyle?: string;
  fillStyle?: string;
  /** Main component id. Instances only. */
  component?: string;
  size?: [number, number];
  name?: string;
  /** What a text layer says. */
  text?: string;
}

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

/** A 0 to 1 channel as the 8-bit value Figma shows. */
export function to8(channel: number): number {
  return Math.round(clamp01(channel) * 255);
}

/**
 * Colours are equal when their 8-bit channels are. `tolerance` (0 to 100, in percent of the full range)
 * widens that: at 2 every channel may differ by up to 5 steps of 255.
 */
export function sameColor(a: RGBA, b: RGBA, tolerance = 0): boolean {
  const limit = Math.round((Math.max(0, tolerance) / 100) * 255);
  return (
    Math.abs(to8(a.r) - to8(b.r)) <= limit &&
    Math.abs(to8(a.g) - to8(b.g)) <= limit &&
    Math.abs(to8(a.b) - to8(b.b)) <= limit &&
    Math.abs(to8(a.a) - to8(b.a)) <= limit
  );
}

/** The shape of a Figma paint that this file reads. */
export interface PaintLike {
  type: string;
  visible?: boolean;
  opacity?: number;
  color?: { r: number; g: number; b: number };
  gradientStops?: ReadonlyArray<{ position: number; color: { r: number; g: number; b: number; a: number } }>;
  imageHash?: string | null;
  scaleMode?: string;
}

/** Null for a paint that draws nothing: hidden, or fully transparent. */
export function paintSig(paint: PaintLike): PaintSig | null {
  if (paint.visible === false) return null;
  const opacity = paint.opacity === undefined ? 1 : paint.opacity;
  if (opacity <= 0) return null;
  if (paint.type === 'SOLID' && paint.color) {
    return { kind: 'solid', color: { r: paint.color.r, g: paint.color.g, b: paint.color.b, a: opacity } };
  }
  const parts: string[] = [String(to8(opacity))];
  if (paint.gradientStops) parts.push(paint.gradientStops.map((s) => `${Math.round(s.position * 100)}:${rgbToHex(s.color)}`).join(','));
  if (paint.imageHash !== undefined) parts.push(`${paint.imageHash || ''}:${paint.scaleMode || ''}`);
  return { kind: 'other', type: paint.type, key: parts.join('|') };
}

export function paintSigs(paints: ReadonlyArray<PaintLike>): PaintSig[] {
  const out: PaintSig[] = [];
  for (const p of paints) {
    const sig = paintSig(p);
    if (sig) out.push(sig);
  }
  return out;
}

export function samePaints(a: ReadonlyArray<PaintSig>, b: ReadonlyArray<PaintSig>, tolerance = 0): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    const y = b[i];
    if (x.kind === 'solid' && y.kind === 'solid') {
      if (!sameColor(x.color, y.color, tolerance)) return false;
    } else if (x.kind === 'other' && y.kind === 'other') {
      if (x.type !== y.type || x.key !== y.key) return false;
    } else {
      return false;
    }
  }
  return true;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

function signature(value: unknown, depth: number): string {
  if (typeof value === 'number') return String(round2(value));
  if (typeof value === 'string' || typeof value === 'boolean') return String(value);
  if (value === null || value === undefined || depth > 4) return '';
  if (Array.isArray(value)) return `[${value.map((v) => signature(v, depth + 1)).join(',')}]`;
  if (typeof value === 'object') {
    const o = value as Record<string, unknown>;
    if (typeof o.r === 'number' && typeof o.g === 'number' && typeof o.b === 'number') {
      return rgbToHex({ r: o.r, g: o.g, b: o.b, a: typeof o.a === 'number' ? o.a : 1 });
    }
    const keys = Object.keys(o)
      .filter((k) => k !== 'visible' && k !== 'boundVariables' && k !== 'type')
      .sort();
    return keys.map((k) => `${k}=${signature(o[k], depth + 1)}`).join(' ');
  }
  return '';
}

/**
 * A key for one effect: its type followed by every setting, with numbers rounded to two places and colours to 8 bits.
 * Null for a hidden effect.
 */
export function effectKey<T extends { type: string; visible?: boolean }>(effect: T): string | null {
  if (effect.visible === false) return null;
  const rest = signature(effect, 0);
  return rest ? `${effect.type} ${rest}` : effect.type;
}

export function effectKeys<T extends { type: string; visible?: boolean }>(effects: ReadonlyArray<T>): string[] {
  const out: string[] = [];
  for (const e of effects) {
    const key = effectKey(e);
    if (key !== null) out.push(key);
  }
  return out;
}

/** Compare one value or four with a small allowance for float noise. [8] equals [8, 8, 8, 8]. */
export function sameNumbers(a: ReadonlyArray<number>, b: ReadonlyArray<number>, epsilon = 0.01): boolean {
  const four = (list: ReadonlyArray<number>) => (list.length === 1 ? [list[0], list[0], list[0], list[0]] : list);
  const x = four(a);
  const y = four(b);
  if (x.length !== y.length) return false;
  for (let i = 0; i < x.length; i++) {
    if (Math.abs(x[i] - y[i]) > epsilon) return false;
  }
  return true;
}

/** A layer name with every run of digits replaced, so "Card 01" and "Card 12" share the pattern "Card #". */
export function namePattern(name: string): string {
  return name
    .replace(/\s+/g, ' ')
    .replace(/^ | $/g, '')
    .replace(/\d+/g, '#');
}

function sameList(a: ReadonlyArray<string>, b: ReadonlyArray<string>): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** Text without the differences nobody means: capitals and extra spaces. */
const plainText = (text: string) => text.replace(/\s+/g, ' ').trim().toLowerCase();

/**
 * Whether two layers agree on one property. A property either side lacks never matches.
 * `tolerance` is for colours, in percent. `spread` is for sizes, weights and radii, in pixels.
 */
export function sameTrait(key: TraitKey, a: Traits, b: Traits, tolerance = 0, spread = 0): boolean {
  const near = Math.max(0, spread) + 0.01;
  switch (key) {
    case 'type':
      return a.type !== undefined && a.type === b.type;
    case 'fill':
      return !!a.fill && !!b.fill && samePaints(a.fill, b.fill, tolerance);
    case 'stroke':
      return !!a.stroke && !!b.stroke && samePaints(a.stroke, b.stroke, tolerance);
    case 'strokeWeight':
      return !!a.strokeWeight && !!b.strokeWeight && sameNumbers(a.strokeWeight, b.strokeWeight, near);
    case 'radius':
      return !!a.radius && !!b.radius && sameNumbers(a.radius, b.radius, near);
    case 'opacity':
      return a.opacity !== undefined && b.opacity !== undefined && Math.round(a.opacity * 100) === Math.round(b.opacity * 100);
    case 'effects':
      return !!a.effects && !!b.effects && sameList(a.effects, b.effects);
    case 'fontFamily':
      return a.fontFamily !== undefined && a.fontFamily === b.fontFamily;
    case 'fontStyle':
      return a.fontStyle !== undefined && a.fontStyle === b.fontStyle;
    case 'text':
      return a.text !== undefined && b.text !== undefined && plainText(a.text) === plainText(b.text);
    case 'fontSize':
      return a.fontSize !== undefined && b.fontSize !== undefined && Math.abs(a.fontSize - b.fontSize) <= near;
    case 'textStyle':
      return a.textStyle !== undefined && a.textStyle === b.textStyle;
    case 'fillStyle':
      return a.fillStyle !== undefined && a.fillStyle === b.fillStyle;
    case 'component':
      return a.component !== undefined && a.component === b.component;
    case 'size':
      return !!a.size && !!b.size && sameNumbers(a.size, b.size, near);
    case 'name':
      return a.name !== undefined && b.name !== undefined && namePattern(a.name) === namePattern(b.name);
  }
}

/** True when the layers agree on every listed property. An empty list matches nothing. */
export function matches(ref: Traits, other: Traits, keys: ReadonlyArray<TraitKey>, tolerance = 0, spread = 0): boolean {
  if (keys.length === 0) return false;
  for (const key of keys) if (!sameTrait(key, ref, other, tolerance, spread)) return false;
  return true;
}

/** The properties a layer has, in panel order. */
export function availableTraits(traits: Traits): TraitKey[] {
  return TRAIT_KEYS.filter((key) => traits[key] !== undefined);
}

/** Sort the ticked properties so the cheap ones are checked first. */
export function byCost(keys: ReadonlyArray<TraitKey>): TraitKey[] {
  return TRAIT_COST.filter((key) => keys.indexOf(key) !== -1);
}

const PAINT_NAMES: Record<string, string> = {
  GRADIENT_LINEAR: 'Linear gradient',
  GRADIENT_RADIAL: 'Radial gradient',
  GRADIENT_ANGULAR: 'Angular gradient',
  GRADIENT_DIAMOND: 'Diamond gradient',
  IMAGE: 'Image',
  VIDEO: 'Video',
  PATTERN: 'Pattern',
};

function describePaints(paints: ReadonlyArray<PaintSig>, plural: string): string {
  if (paints.length === 0) return 'None';
  if (paints.length > 1) return `${paints.length} ${plural}`;
  const p = paints[0];
  return p.kind === 'solid' ? rgbToHex(p.color) : PAINT_NAMES[p.type] || typeLabel(p.type);
}

/** Names the sandbox looks up for ids: styles and the main component. */
export interface TraitNames {
  textStyle?: string;
  fillStyle?: string;
  component?: string;
}

/** The reference layer's value for one property, as shown beside its checkbox. */
export function describeTrait(key: TraitKey, traits: Traits, names: TraitNames = {}): string {
  switch (key) {
    case 'type':
      return typeLabel(traits.type || '');
    case 'fill':
      return describePaints(traits.fill || [], 'fills');
    case 'stroke':
      return describePaints(traits.stroke || [], 'strokes');
    case 'strokeWeight': {
      const w = traits.strokeWeight || [0];
      return w.length === 1 ? (w[0] === 0 ? 'None' : num(w[0])) : w.map((v) => num(v)).join(', ');
    }
    case 'radius':
      return (traits.radius || [0]).map((v) => num(v)).join(', ');
    case 'opacity':
      return `${Math.round((traits.opacity === undefined ? 1 : traits.opacity) * 100)}%`;
    case 'effects': {
      const e = traits.effects || [];
      if (e.length === 0) return 'None';
      return e.length === 1 ? typeLabel(e[0].split(' ')[0]) : `${e.length} effects`;
    }
    case 'fontFamily':
      return traits.fontFamily || '';
    case 'fontStyle':
      return traits.fontStyle || '';
    case 'text':
      return traits.text || '';
    case 'fontSize':
      return num(traits.fontSize || 0);
    case 'textStyle':
      return traits.textStyle ? names.textStyle || 'Unnamed style' : 'None';
    case 'fillStyle':
      return traits.fillStyle ? names.fillStyle || 'Unnamed style' : 'None';
    case 'component':
      return names.component || 'Unnamed component';
    case 'size': {
      const s = traits.size || [0, 0];
      return `${num(s[0])} × ${num(s[1])}`;
    }
    case 'name':
      return namePattern(traits.name || '');
  }
}

/** A CSS colour for the swatch beside a fill or stroke, when it is one solid colour. */
export function swatchOf(key: TraitKey, traits: Traits): string | null {
  const paints = key === 'fill' ? traits.fill : key === 'stroke' ? traits.stroke : undefined;
  if (!paints || paints.length !== 1 || paints[0].kind !== 'solid') return null;
  return rgbToCss(paints[0].color);
}

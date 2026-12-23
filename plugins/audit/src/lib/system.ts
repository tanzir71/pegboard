// The design system a layer is held against: which variable or style is nearest to a raw value, and which numbers are on a scale.
// Pure functions. tools/system.main.ts reads the variables and styles out of Figma and hands them over as plain tokens.
import { num, rgbToHex, words, type RGB, type RGBA } from '@ofp/shared';
import { deltaE2000, rgbToLab } from './perceptual';

export type NumberUse = 'space' | 'radius' | 'stroke' | 'size' | 'opacity' | 'fontSize' | 'lineHeight' | 'letterSpacing' | 'paragraphSpacing' | 'blur';
/** Where a solid paint sits. Frames, components and sections are "frame"; everything else that is not text is "shape". */
export type ColourUse = 'frame' | 'shape' | 'text' | 'stroke';

export interface NumberToken {
  ref: string;
  name: string;
  value: number;
  scopes: ReadonlyArray<string>;
}

export interface ColourToken {
  ref: string;
  kind: 'variable' | 'style';
  name: string;
  color: RGBA;
  scopes: ReadonlyArray<string>;
}

// ---------- What a variable is for ----------

const NUMBER_SCOPE: Record<NumberUse, string> = {
  space: 'GAP',
  radius: 'CORNER_RADIUS',
  stroke: 'STROKE_FLOAT',
  size: 'WIDTH_HEIGHT',
  opacity: 'OPACITY',
  fontSize: 'FONT_SIZE',
  lineHeight: 'LINE_HEIGHT',
  letterSpacing: 'LETTER_SPACING',
  paragraphSpacing: 'PARAGRAPH_SPACING',
  blur: 'EFFECT_FLOAT',
};
const COLOUR_SCOPE: Record<ColourUse, string> = { frame: 'FRAME_FILL', shape: 'SHAPE_FILL', text: 'TEXT_FILL', stroke: 'STROKE_COLOR' };

// Words that say what a number is for when its scopes do not. Checked in order: "line-height" before "height".
const NAME_HINTS: ReadonlyArray<[NumberUse | 'other', ReadonlyArray<string>]> = [
  ['lineHeight', ['line height', 'lineheight', 'leading']],
  ['letterSpacing', ['letter spacing', 'letterspacing', 'tracking', 'kerning']],
  ['paragraphSpacing', ['paragraph']],
  ['fontSize', ['font size', 'fontsize', 'text size', 'type size', 'typography', 'font', 'type']],
  ['radius', ['radius', 'radii', 'rounded', 'corner', 'round']],
  ['stroke', ['stroke', 'border', 'outline']],
  ['opacity', ['opacity', 'alpha']],
  ['space', ['space', 'spacing', 'gap', 'padding', 'inset', 'gutter', 'margin']],
  ['size', ['size', 'sizes', 'sizing', 'width', 'height', 'icon', 'breakpoint']],
  ['blur', ['blur', 'elevation', 'shadow']],
  ['other', ['duration', 'motion', 'weight', 'z', 'index', 'columns', 'depth']],
];

/** What a number variable is for, judging by its name. Null when the name does not say. */
export function useFromName(name: string): NumberUse | 'other' | null {
  const flat = ` ${words(name).join(' ')} `;
  for (const [use, hints] of NAME_HINTS) if (hints.some((h) => flat.indexOf(` ${h} `) !== -1)) return use;
  return null;
}

/** Whether a number variable may be offered for a value. One scoped to everything is held back when its name says it is for something else. */
export function allowsNumber(token: Pick<NumberToken, 'name' | 'scopes'>, use: NumberUse): boolean {
  if (token.scopes.indexOf(NUMBER_SCOPE[use]) !== -1) return true;
  if (token.scopes.indexOf('ALL_SCOPES') === -1) return false;
  const named = useFromName(token.name);
  return named === null || named === use;
}

export function allowsColour(token: Pick<ColourToken, 'scopes' | 'kind'>, use: ColourUse): boolean {
  if (token.kind === 'style' || token.scopes.indexOf('ALL_SCOPES') !== -1) return true;
  if (use !== 'stroke' && token.scopes.indexOf('ALL_FILLS') !== -1) return true;
  return token.scopes.indexOf(COLOUR_SCOPE[use]) !== -1;
}

// ---------- The nearest token ----------

/** Differences below this are rounding, not a different value. */
const SAME = 0.01;

/** Fewer scopes and a name that fits mean a more deliberate choice by whoever set the variable up. */
function rank(token: { name: string; scopes: ReadonlyArray<string> }): number {
  return (token.scopes.indexOf('ALL_SCOPES') !== -1 ? 100 : token.scopes.length) + token.name.length / 1000;
}

export interface NumberMatch {
  token: NumberToken;
  exact: boolean;
}

export function nearestNumber(value: number, use: NumberUse, tokens: ReadonlyArray<NumberToken>): NumberMatch | null {
  let best: NumberToken | null = null;
  let away = Infinity;
  for (const token of tokens) {
    if (!allowsNumber(token, use)) continue;
    const d = Math.abs(token.value - value);
    if (best === null || d < away - SAME || (Math.abs(d - away) <= SAME && rank(token) < rank(best))) {
      best = token;
      away = d;
    }
  }
  return best ? { token: best, exact: away < SAME } : null;
}

export interface ColourMatch {
  token: ColourToken;
  /** The very same colour, so binding it changes nothing on screen. */
  exact: boolean;
  /** CIEDE2000. 0 for the same hex. */
  away: number;
}

const sameHex = (a: RGB, b: RGB) => rgbToHex({ r: a.r, g: a.g, b: a.b }) === rgbToHex({ r: b.r, g: b.g, b: b.b });

/**
 * The nearest colour token for a paint, or null when none is close enough to be a sensible offer.
 * An opaque variable leaves the paint's own opacity alone. A style, or a see-through variable, brings its own,
 * so those only stand in for a paint of the same opacity.
 */
export function nearestColour(color: RGB, opacity: number, use: ColourUse, tokens: ReadonlyArray<ColourToken>, limit = 25): ColourMatch | null {
  const lab = rgbToLab(color);
  let best: ColourMatch | null = null;
  for (const token of tokens) {
    if (!allowsColour(token, use)) continue;
    if ((token.kind === 'style' || token.color.a < 0.995) && Math.abs(token.color.a - opacity) > 0.005) continue;
    const exact = sameHex(color, token.color);
    const away = exact ? 0 : deltaE2000(lab, rgbToLab(token.color));
    if (away > limit) continue;
    const better =
      best === null ||
      away < best.away - 1e-6 ||
      // Equally near: a variable before a style, then the one made for this use.
      (Math.abs(away - best.away) <= 1e-6 && (token.kind === best.token.kind ? rank(token) < rank(best.token) : token.kind === 'variable'));
    if (better) best = { token, exact, away };
  }
  return best;
}

// ---------- Scales typed by hand ----------

export type ScaleId = 'space' | 'radius' | 'stroke' | 'size' | 'opacity' | 'fontSize';

export const DEFAULT_SCALES: Record<ScaleId, string> = {
  space: '2, 6, 4n',
  radius: '2, 4, 6, 8, 10, 12, 16, 20, 24, 28, 32',
  stroke: '0.5, 1, 1.5, 2, 3, 4',
  size: '4n',
  opacity: '5n',
  fontSize: '10, 11, 12, 13, 14, 15, 16, 18, 20, 24, 28, 30, 32, 36, 40, 48, 56, 64, 72, 80, 96',
};

export interface Scale {
  steps: number[];
  /** "4n" means every multiple of 4. */
  multiples: number[];
}

/** "2, 6, 4n" -> 2, 6 and every multiple of 4. Anything that is not a number is left out. */
export function parseScale(text: string): Scale {
  const steps: number[] = [];
  const multiples: number[] = [];
  for (const part of text.split(/[\s,;]+/)) {
    const m = /^(\d+(?:\.\d+)?|\.\d+)(n?)$/i.exec(part);
    if (!m) continue;
    const v = parseFloat(m[1]);
    if (m[2] === '') steps.push(v);
    else if (v > 0) multiples.push(v);
  }
  return { steps: Array.from(new Set(steps)).sort((a, b) => a - b), multiples };
}

/** The step nearest to a value, or null for an empty scale. */
export function nearestStep(value: number, scale: Scale): number | null {
  const options = scale.steps.concat(scale.multiples.map((m) => Math.round(value / m) * m));
  let best: number | null = null;
  // A nearest step of 0 would delete the padding or the stroke, so it is only offered when 0 is written on the scale.
  for (const v of options) if ((v > 0 || scale.steps.indexOf(0) !== -1) && (best === null || Math.abs(v - value) < Math.abs(best - value))) best = v;
  if (best === null && scale.multiples.length > 0) best = Math.min(...scale.multiples);
  return best;
}

export function onScale(value: number, scale: Scale): boolean {
  if (scale.steps.some((s) => Math.abs(s - value) < SAME)) return true;
  return scale.multiples.some((m) => Math.abs(value / m - Math.round(value / m)) * m < SAME);
}

const SCALE_OF: Partial<Record<NumberUse, ScaleId>> = { space: 'space', radius: 'radius', stroke: 'stroke', size: 'size', opacity: 'opacity', fontSize: 'fontSize' };

// ---------- The verdict on one number ----------

/** What the person chose to count as the system. Kept in storage, so every field has to survive an older or odd value. */
export interface SystemChoice {
  /** Ids of the local collections that count. Null means all of them. */
  collections: string[] | null;
  /** Keys of library collections that count as well. */
  libraries: string[];
  /** True: a raw value is an issue even when it equals a variable. False: equal values are fine. */
  strict: boolean;
  scales: Partial<Record<ScaleId, string>>;
}

export const DEFAULT_CHOICE: SystemChoice = { collections: null, libraries: [], strict: true, scales: {} };

export function mergeChoice(stored: unknown): SystemChoice {
  if (!stored || typeof stored !== 'object') return DEFAULT_CHOICE;
  const bag = stored as Record<string, unknown>;
  const strings = (v: unknown): string[] | null => (Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string') : null);
  const scales: Partial<Record<ScaleId, string>> = {};
  if (bag.scales && typeof bag.scales === 'object') {
    for (const id of Object.keys(DEFAULT_SCALES) as ScaleId[]) {
      const v = (bag.scales as Record<string, unknown>)[id];
      if (typeof v === 'string') scales[id] = v;
    }
  }
  return { collections: strings(bag.collections), libraries: strings(bag.libraries) || [], strict: bag.strict !== false, scales };
}

export const scaleText = (choice: Pick<SystemChoice, 'scales'>, id: ScaleId): string => choice.scales[id] ?? DEFAULT_SCALES[id];

export type NumberVerdict = { ok: true } | { ok: false; to: { kind: 'variable'; token: NumberToken; exact: boolean } | { kind: 'scale'; value: number } | null };

/**
 * Whether a raw number is an issue. Variables made for this kind of value decide when there are any;
 * without them the typed scale does. A kind with neither is never judged.
 */
export function judgeNumber(value: number, use: NumberUse, tokens: ReadonlyArray<NumberToken>, choice: Pick<SystemChoice, 'strict' | 'scales'>, extraSteps: ReadonlyArray<number> = []): NumberVerdict {
  const match = nearestNumber(value, use, tokens);
  if (match) return match.exact && !choice.strict ? { ok: true } : { ok: false, to: { kind: 'variable', token: match.token, exact: match.exact } };
  const id = SCALE_OF[use];
  if (!id) return { ok: true };
  const scale = parseScale(scaleText(choice, id));
  scale.steps = scale.steps.concat(extraSteps);
  if (scale.steps.length === 0 && scale.multiples.length === 0) return { ok: true };
  if (onScale(value, scale)) return { ok: true };
  const step = nearestStep(value, scale);
  return { ok: false, to: step === null ? null : { kind: 'scale', value: step } };
}

// ---------- Text styles and effects ----------

export interface TypeSpec {
  family: string;
  style: string;
  size: number;
  /** "AUTO", "24px" or "150%". */
  lineHeight: string;
  letterSpacing: string;
}

export interface TypeToken extends TypeSpec {
  ref: string;
  name: string;
}

/** The nearest text style in the same family. A different weight costs as much as a few pixels of size. */
export function nearestType(spec: TypeSpec, styles: ReadonlyArray<TypeToken>): { token: TypeToken; exact: boolean } | null {
  let best: TypeToken | null = null;
  let cost = Infinity;
  for (const style of styles) {
    if (style.family !== spec.family) continue;
    const c = Math.abs(style.size - spec.size) * 10 + (style.style === spec.style ? 0 : 25) + (style.lineHeight === spec.lineHeight ? 0 : 2) + (style.letterSpacing === spec.letterSpacing ? 0 : 1);
    if (c < cost) {
      best = style;
      cost = c;
    }
  }
  // More than a third off in size is another role in the scale, not this style done by hand.
  if (!best || Math.abs(best.size - spec.size) > spec.size / 3) return null;
  return { token: best, exact: cost < SAME };
}

export interface EffectSpec {
  type: string;
  radius: number;
  spread: number;
  x: number;
  y: number;
  color: RGBA | null;
}

export interface EffectToken {
  ref: string;
  name: string;
  effects: EffectSpec[];
}

/** How different two effect lists are, or null when they are not the same kinds in the same order. */
export function effectDistance(a: ReadonlyArray<EffectSpec>, b: ReadonlyArray<EffectSpec>): number | null {
  if (a.length !== b.length || a.some((e, i) => e.type !== b[i].type)) return null;
  let sum = 0;
  a.forEach((e, i) => {
    const o = b[i];
    sum += Math.abs(e.radius - o.radius) + Math.abs(e.spread - o.spread) + Math.abs(e.x - o.x) + Math.abs(e.y - o.y);
    if (e.color && o.color) sum += (sameHex(e.color, o.color) ? 0 : 5) + Math.abs(e.color.a - o.color.a) * 20;
  });
  return sum;
}

export function nearestEffect(effects: ReadonlyArray<EffectSpec>, styles: ReadonlyArray<EffectToken>): { token: EffectToken; exact: boolean } | null {
  let best: EffectToken | null = null;
  let away = Infinity;
  for (const style of styles) {
    const d = effectDistance(effects, style.effects);
    if (d !== null && d < away) {
      best = style;
      away = d;
    }
  }
  return best ? { token: best, exact: away < 0.05 } : null;
}

const EFFECT_WORD: Record<string, string> = { DROP_SHADOW: 'Drop shadow', INNER_SHADOW: 'Inner shadow', LAYER_BLUR: 'Layer blur', BACKGROUND_BLUR: 'Background blur', NOISE: 'Noise', TEXTURE: 'Texture', GLASS: 'Glass' };

/** "Drop shadow 0 4 12" for one effect, "2 effects" for several. */
export function effectLabel(effects: ReadonlyArray<EffectSpec>): string {
  if (effects.length !== 1) return `${effects.length} effects`;
  const e = effects[0];
  const word = EFFECT_WORD[e.type] || 'Effect';
  return e.type.indexOf('SHADOW') !== -1 ? `${word} ${num(e.x)} ${num(e.y)} ${num(e.radius)}` : `${word}${e.radius > 0 ? ` ${num(e.radius)}` : ''}`;
}

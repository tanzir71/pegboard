// Layered shadows: several drop shadows stacked so the result has a tight dark edge near the object
// and a wide soft fade further out, the way a real shadow does.
import { hexToRgb, num, type RGB } from '@ofp/shared';
import { medianCut, sampleOpaque, settle, type PaletteColor } from './palette';

/** "even" spaces the shadows evenly and gives every one the full strength, for a solid block. */
export type Easing = 'linear' | 'in' | 'out' | 'inout' | 'even';

export interface ShadowSettings {
  /** 1 to 8 shadows. */
  layers: number;
  /** How far the last, widest shadow is pushed away from the light, in px. */
  distance: number;
  /** Blur of the widest shadow, in px. */
  blur: number;
  /** Spread of the widest shadow, in px. May be negative. */
  spread: number;
  /** 0 to 100: how dark the whole stack is where every shadow overlaps. */
  opacity: number;
  /** Where the light comes from, in degrees clockwise from straight above. */
  angle: number;
  /** "#RRGGBB". */
  color: string;
  /** How offset, blur and strength are shared out from the first shadow to the last. */
  easing: Easing;
  inner: boolean;
  /** 0 to 100: the strength of a white copy of the stack on the opposite side, for soft, moulded shapes. */
  highlight: number;
  /** 0 to 100: the strength of one thin shadow all the way round, which draws the edge of the object. */
  edge: number;
  /** 0 to 100: shading inside the object, lit on one side and dark on the other, as if it were soft clay. */
  clay: number;
}

/** The most shadows Figma puts on one layer. */
const MOST = 8;

export interface ShadowLayer {
  x: number;
  y: number;
  blur: number;
  spread: number;
  /** 0 to 1. */
  alpha: number;
  inner: boolean;
  /** White instead of the shadow colour. */
  light?: boolean;
}

export const DEFAULT_SHADOW: ShadowSettings = { layers: 5, distance: 24, blur: 48, spread: 0, opacity: 18, angle: 0, color: '#12181F', easing: 'in', inner: false, highlight: 0, edge: 0, clay: 0 };

/** Progress 0 to 1 bent by an easing curve. Always 0 at 0 and 1 at 1. */
export function ease(t: number, easing: Easing): number {
  const x = Math.min(1, Math.max(0, t));
  if (easing === 'in') return x * x;
  if (easing === 'out') return 1 - (1 - x) * (1 - x);
  if (easing === 'inout') return x < 0.5 ? 2 * x * x : 1 - 2 * (1 - x) * (1 - x);
  return x;
}

/** The darkness where every layer overlaps: stacking alphas a and b gives 1 - (1 - a)(1 - b). */
export function combinedAlpha(layers: ShadowLayer[]): number {
  let clear = 1;
  for (const layer of layers) clear *= 1 - layer.alpha;
  return 1 - clear;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** The stack of shadows for these settings, tightest first. */
export function buildShadows(settings: ShadowSettings): ShadowLayer[] {
  const clay = settings.inner ? 0 : Math.min(1, Math.max(0, settings.clay / 100));
  const room = MOST - (settings.edge > 0 ? 1 : 0) - (clay > 0 ? 2 : 0);
  const count = Math.min(settings.highlight > 0 ? Math.floor(room / 2) : room, Math.max(1, Math.round(settings.layers)));
  const even = settings.easing === 'even';
  const target = Math.min(1, Math.max(0, settings.opacity / 100));
  const angle = (settings.angle * Math.PI) / 180;
  // The light sits at (sin, -cos) from the object, so the shadow falls the other way.
  const dirX = -Math.sin(angle);
  const dirY = Math.cos(angle);

  const progress: number[] = [];
  const weights: number[] = [];
  for (let i = 0; i < count; i++) {
    const e = ease((i + 1) / count, settings.easing);
    progress.push(e);
    // Tight shadows are stronger than wide ones.
    weights.push(1 - 0.6 * e);
  }

  // Find the one strength that makes the stacked alphas add up to the requested opacity.
  const stacked = (k: number) => {
    let clear = 1;
    for (const w of weights) clear *= 1 - Math.min(1, k * w);
    return 1 - clear;
  };
  let low = 0;
  let high = 1 / Math.min(...weights);
  for (let i = 0; i < 50; i++) {
    const mid = (low + high) / 2;
    if (stacked(mid) < target) low = mid;
    else high = mid;
  }
  const strength = target >= 1 ? high : (low + high) / 2;

  const stack: ShadowLayer[] = progress.map((e, i) => ({
    x: round2(dirX * settings.distance * e) + 0,
    y: round2(dirY * settings.distance * e) + 0,
    blur: round2(Math.max(0, settings.blur) * e),
    spread: round2(settings.spread * e) + 0,
    alpha: even ? target : Math.min(1, Math.max(0, Math.round(strength * weights[i] * 1000) / 1000)),
    inner: settings.inner,
  }));
  if (settings.edge > 0) stack.unshift({ x: 0, y: 0, blur: 2, spread: 0, alpha: Math.min(1, settings.edge / 100), inner: settings.inner });
  if (settings.highlight > 0) {
    const share = Math.min(1, settings.highlight / 100);
    const top = Math.max(...stack.map((l) => l.alpha), 0.001);
    // The light side falls off the way the dark side does, starting from its own strength.
    for (const l of stack.slice(settings.edge > 0 ? 1 : 0)) stack.push({ ...l, x: 0 - l.x + 0, y: 0 - l.y + 0, alpha: Math.round((share * l.alpha * 1000) / top) / 1000, light: true });
  }
  if (clay > 0) {
    // An inner shadow falls from the side it is pushed away from, so the dark one is pushed towards the light.
    const size = 6 + settings.distance * 0.2;
    const dark = { x: round2(-dirX * size) + 0, y: round2(-dirY * size) + 0, blur: round2(size * 1.8), spread: 0, alpha: Math.round(clay * 400) / 1000, inner: true };
    const lit = { x: 0 - dark.x + 0, y: 0 - dark.y + 0, blur: dark.blur, spread: 0, alpha: Math.round(clay * 700) / 1000, inner: true, light: true };
    stack.push(dark, lit);
  }
  return stack;
}

/**
 * A shadow colour taken from a picture: its strongest colour, by how much of it there is and how vivid it is, made dark.
 * Null when nothing in the picture is solid.
 */
export function shadowColour(data: Uint8ClampedArray): string | null {
  const samples = sampleOpaque(data);
  let best: PaletteColor | null = null;
  let most = -1;
  const colours = settle(samples, medianCut(samples, 8));
  const counts = colours.map(() => 0);
  for (let i = 0; i < samples.length; i++) {
    const [r, g, b] = [(samples[i] >> 16) & 255, (samples[i] >> 8) & 255, samples[i] & 255];
    let near = 0;
    let gap = Infinity;
    colours.forEach((c, k) => {
      const d = (c.r - r) * (c.r - r) + (c.g - g) * (c.g - g) + (c.b - b) * (c.b - b);
      if (d < gap) {
        gap = d;
        near = k;
      }
    });
    counts[near]++;
  }
  colours.forEach((c, k) => {
    const top = Math.max(c.r, c.g, c.b);
    const vivid = top > 24 ? (top - Math.min(c.r, c.g, c.b)) / top : 0;
    const score = (counts[k] / samples.length) * (0.05 + vivid * vivid);
    if (counts[k] > 0 && score > most) {
      most = score;
      best = c;
    }
  });
  if (!best) return null;
  const { r, g, b } = best as PaletteColor;
  const scale = 112 / Math.max(112, r, g, b);
  return `#${[r, g, b].map((v) => Math.round(v * scale).toString(16).padStart(2, '0')).join('')}`.toUpperCase();
}

function rgbOf(color: string): RGB {
  const parsed = hexToRgb(color);
  return parsed ? { r: parsed.r, g: parsed.g, b: parsed.b } : { r: 0, g: 0, b: 0 };
}

const px = (n: number) => (num(n) === '0' ? '0' : `${num(n)}px`);

/** One CSS box-shadow value per layer, each length multiplied by `scale` (for a shrunken preview). */
export function cssShadows(layers: ShadowLayer[], color: string, scale = 1): string[] {
  const c = rgbOf(color);
  const dark = `${Math.round(c.r * 255)}, ${Math.round(c.g * 255)}, ${Math.round(c.b * 255)}`;
  return layers.map((l) => `${l.inner ? 'inset ' : ''}${px(l.x * scale)} ${px(l.y * scale)} ${px(l.blur * scale)} ${px(l.spread * scale)} rgba(${l.light ? '255, 255, 255' : dark}, ${num(l.alpha, 3)})`);
}

/** The stack as a CSS declaration, one shadow per line. */
export function toCss(layers: ShadowLayer[], color: string): string {
  if (layers.length === 0) return 'box-shadow: none;';
  return `box-shadow:\n  ${cssShadows(layers, color).join(',\n  ')};`;
}

/** The same shape as Figma's drop and inner shadow effects, built without the plugin API so it can be tested. */
export interface ShadowEffect {
  type: 'DROP_SHADOW' | 'INNER_SHADOW';
  color: { r: number; g: number; b: number; a: number };
  offset: { x: number; y: number };
  radius: number;
  spread: number;
  visible: true;
  blendMode: 'NORMAL';
}

export function toEffects(layers: ShadowLayer[], color: string): ShadowEffect[] {
  const c = rgbOf(color);
  return layers.map((l) => ({
    type: l.inner ? 'INNER_SHADOW' : 'DROP_SHADOW',
    color: l.light ? { r: 1, g: 1, b: 1, a: l.alpha } : { r: c.r, g: c.g, b: c.b, a: l.alpha },
    offset: { x: l.x, y: l.y },
    radius: l.blur,
    spread: l.spread,
    visible: true,
    blendMode: 'NORMAL',
  }));
}

/**
 * How much to shrink the preview so the whole shadow fits in `room` px around the sample card.
 * 1 when it fits as it is.
 */
export function previewScale(settings: ShadowSettings, room: number): number {
  if (settings.inner) return 1;
  const reach = Math.abs(settings.distance) + Math.max(0, settings.blur) + Math.max(0, settings.spread);
  return reach <= room || reach <= 0 ? 1 : Math.max(0.1, Math.round((room / reach) * 100) / 100);
}

/** The scale a shadow is drawn at on a preset tile. Big ones shrink to fit; small ones are drawn up to twice their size to be seen. */
export function tileScale(settings: ShadowSettings): number {
  const reach = Math.abs(settings.distance) + Math.max(0, settings.blur) + Math.max(0, settings.spread);
  return reach <= 0 ? 1 : Math.min(2, Math.max(0.1, 16 / reach));
}

/** Stored settings, checked and held inside the ranges the panel offers. */
export function cleanSettings(value: unknown): ShadowSettings {
  const base = DEFAULT_SHADOW;
  if (!value || typeof value !== 'object') return base;
  const v = value as Partial<ShadowSettings>;
  const n = (raw: unknown, lo: number, hi: number, fallback: number) => (typeof raw === 'number' && isFinite(raw) ? Math.min(hi, Math.max(lo, raw)) : fallback);
  const easings: Easing[] = ['linear', 'in', 'out', 'inout', 'even'];
  return {
    layers: Math.round(n(v.layers, 1, 8, base.layers)),
    distance: n(v.distance, 0, 200, base.distance),
    blur: n(v.blur, 0, 200, base.blur),
    spread: n(v.spread, -50, 50, base.spread),
    opacity: n(v.opacity, 0, 100, base.opacity),
    angle: n(v.angle, 0, 359, base.angle),
    color: typeof v.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(v.color) ? v.color.toUpperCase() : base.color,
    easing: easings.indexOf(v.easing as Easing) === -1 ? base.easing : (v.easing as Easing),
    inner: v.inner === true,
    highlight: n(v.highlight, 0, 100, 0),
    edge: n(v.edge, 0, 100, 0),
    clay: n(v.clay, 0, 100, 0),
  };
}

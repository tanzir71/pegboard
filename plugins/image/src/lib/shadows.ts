// Layered shadows: several drop shadows stacked so the result has a tight dark edge near the object
// and a wide soft fade further out, the way a real shadow does.
import { hexToRgb, num, type RGB } from '@ofp/shared';

export type Easing = 'linear' | 'in' | 'out' | 'inout';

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
}

export interface ShadowLayer {
  x: number;
  y: number;
  blur: number;
  spread: number;
  /** 0 to 1. */
  alpha: number;
  inner: boolean;
}

export type ShadowPreset = 'soft' | 'crisp' | 'floating' | 'long' | 'inner';

export const SHADOW_PRESETS: Record<ShadowPreset, ShadowSettings> = {
  soft: { layers: 5, distance: 24, blur: 48, spread: 0, opacity: 18, angle: 0, color: '#12181F', easing: 'in', inner: false },
  crisp: { layers: 3, distance: 6, blur: 8, spread: 0, opacity: 28, angle: 0, color: '#12181F', easing: 'linear', inner: false },
  floating: { layers: 6, distance: 64, blur: 80, spread: -8, opacity: 26, angle: 0, color: '#12181F', easing: 'in', inner: false },
  long: { layers: 8, distance: 120, blur: 60, spread: 0, opacity: 24, angle: 315, color: '#12181F', easing: 'inout', inner: false },
  inner: { layers: 3, distance: 8, blur: 16, spread: 0, opacity: 22, angle: 0, color: '#12181F', easing: 'out', inner: true },
};

export function matchShadowPreset(s: ShadowSettings): ShadowPreset | 'custom' {
  const names = Object.keys(SHADOW_PRESETS) as ShadowPreset[];
  for (const name of names) {
    const p = SHADOW_PRESETS[name];
    if (p.layers === s.layers && p.distance === s.distance && p.blur === s.blur && p.spread === s.spread && p.opacity === s.opacity && p.angle === s.angle && p.color.toUpperCase() === s.color.toUpperCase() && p.easing === s.easing && p.inner === s.inner) {
      return name;
    }
  }
  return 'custom';
}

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
  const count = Math.min(8, Math.max(1, Math.round(settings.layers)));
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

  return progress.map((e, i) => ({
    x: round2(dirX * settings.distance * e) + 0,
    y: round2(dirY * settings.distance * e) + 0,
    blur: round2(Math.max(0, settings.blur) * e),
    spread: round2(settings.spread * e) + 0,
    alpha: Math.min(1, Math.max(0, Math.round(strength * weights[i] * 1000) / 1000)),
    inner: settings.inner,
  }));
}

function rgbOf(color: string): RGB {
  const parsed = hexToRgb(color);
  return parsed ? { r: parsed.r, g: parsed.g, b: parsed.b } : { r: 0, g: 0, b: 0 };
}

const px = (n: number) => (num(n) === '0' ? '0' : `${num(n)}px`);

/** One CSS box-shadow value per layer, each length multiplied by `scale` (for a shrunken preview). */
export function cssShadows(layers: ShadowLayer[], color: string, scale = 1): string[] {
  const c = rgbOf(color);
  const rgb = `${Math.round(c.r * 255)}, ${Math.round(c.g * 255)}, ${Math.round(c.b * 255)}`;
  return layers.map((l) => `${l.inner ? 'inset ' : ''}${px(l.x * scale)} ${px(l.y * scale)} ${px(l.blur * scale)} ${px(l.spread * scale)} rgba(${rgb}, ${num(l.alpha, 3)})`);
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
    color: { r: c.r, g: c.g, b: c.b, a: l.alpha },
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

/** Stored settings, checked and held inside the ranges the panel offers. */
export function cleanSettings(value: unknown): ShadowSettings {
  const base = SHADOW_PRESETS.soft;
  if (!value || typeof value !== 'object') return base;
  const v = value as Partial<ShadowSettings>;
  const n = (raw: unknown, lo: number, hi: number, fallback: number) => (typeof raw === 'number' && isFinite(raw) ? Math.min(hi, Math.max(lo, raw)) : fallback);
  const easings: Easing[] = ['linear', 'in', 'out', 'inout'];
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
  };
}

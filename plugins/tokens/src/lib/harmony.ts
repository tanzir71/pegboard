// Palettes from one brand colour: colours that go with it, a grey with a hint of it, and success, warning and danger
// colours as vivid as it is. All in OKLCH, so turning the hue does not make a colour look lighter or darker.
import type { RGB } from '@ofp/shared';
import { oklchToRgb, rgbToOklch, type Oklch } from './oklch';
import { hueName } from './scales';

export type Harmony = 'single' | 'mono' | 'complementary' | 'split' | 'analogous' | 'triadic' | 'tetradic' | 'square';

export interface HarmonyInfo {
  id: Harmony;
  label: string;
  /** Degrees from the base hue, the base itself first. */
  turns: number[];
}

export const HARMONIES: HarmonyInfo[] = [
  { id: 'single', label: 'One colour', turns: [0] },
  { id: 'mono', label: 'Monochrome', turns: [0, 0, 0] },
  { id: 'complementary', label: 'Complementary', turns: [0, 180] },
  { id: 'split', label: 'Split complementary', turns: [0, 150, 210] },
  { id: 'analogous', label: 'Analogous', turns: [0, 330, 30] },
  { id: 'triadic', label: 'Triadic', turns: [0, 120, 240] },
  { id: 'tetradic', label: 'Tetradic', turns: [0, 60, 180, 240] },
  { id: 'square', label: 'Square', turns: [0, 90, 180, 270] },
];

export interface NamedColor {
  name: string;
  color: RGB;
}

const turn = (h: number, by: number) => (((h + by) % 360) + 360) % 360;
/** How far apart two hues are, 0 to 180. */
export const hueGap = (a: number, b: number): number => {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
};

/** Gives every colour its own name: "blue", "blue-2". */
export function uniqueNames(colors: ReadonlyArray<NamedColor>): NamedColor[] {
  const taken = new Set<string>();
  return colors.map((c) => {
    let name = c.name;
    for (let i = 2; taken.has(name); i++) name = `${c.name}-${i}`;
    taken.add(name);
    return { name, color: c.color };
  });
}

/** The colours of a harmony, named after their hue. The base colour comes first and is not changed. */
export function harmonyColors(base: RGB, id: Harmony): NamedColor[] {
  const lch = rgbToOklch(base);
  const info = HARMONIES.find((h) => h.id === id) || HARMONIES[0];
  // One hue in three strengths: full, half and nearly grey.
  if (id === 'mono') {
    const name = hueName(base);
    return [
      { name, color: base },
      { name: `${name}-soft`, color: oklchToRgb({ l: lch.l, c: lch.c * 0.55, h: lch.h }) },
      { name: `${name}-muted`, color: oklchToRgb({ l: lch.l, c: lch.c * 0.25, h: lch.h }) },
    ];
  }
  return uniqueNames(
    info.turns.map((by) => {
      const color = by === 0 ? base : oklchToRgb({ l: lch.l, c: lch.c, h: turn(lch.h, by) });
      return { name: hueName(color), color };
    }),
  );
}

/** A grey that leans towards the brand colour. `tint` is 0 for a pure grey to 1 for a clearly coloured one. */
export function tintedNeutral(brand: RGB, tint = 0.4): RGB {
  const lch = rgbToOklch(brand);
  // A brand that is itself grey has no hue to lean to.
  return oklchToRgb({ l: 0.55, c: Math.min(0.045, lch.c * 0.3) * Math.min(1, Math.max(0, tint)), h: lch.h });
}

export type StatusName = 'success' | 'warning' | 'danger';
interface Status {
  name: StatusName;
  l: number;
  /** The hue people read as this meaning, and how far it can move before they no longer do. */
  h: number;
  from: number;
  to: number;
  /** Chroma next to a brand of the same vividness: yellow needs less to look as strong. */
  strength: number;
}
const STATUSES: Status[] = [
  { name: 'success', l: 0.62, h: 150, from: 135, to: 165, strength: 0.95 },
  { name: 'warning', l: 0.76, h: 72, from: 58, to: 88, strength: 0.9 },
  { name: 'danger', l: 0.58, h: 26, from: 10, to: 34, strength: 1.1 },
];
/** Closer than this, a status colour is mistaken for the brand. */
const APART = 18;

/** Success, warning and danger, as vivid as the brand and moved off its hue when the two would be confused. */
export function statusColors(brand: RGB): NamedColor[] {
  const lch = rgbToOklch(brand);
  const vivid = Math.min(0.19, Math.max(0.11, lch.c));
  return STATUSES.map((s) => {
    let h = s.h;
    if (lch.c > 0.04 && hueGap(lch.h, s.h) < APART) {
      // Go to whichever end of the range is further from the brand.
      h = hueGap(lch.h, s.from) >= hueGap(lch.h, s.to) ? s.from : s.to;
    }
    const color: Oklch = { l: s.l, c: vivid * s.strength, h };
    return { name: s.name, color: oklchToRgb(color) };
  });
}

/** True when a status colour still sits next to the brand's hue after moving as far as it can. */
export function closeToBrand(brand: RGB, status: RGB): boolean {
  const a = rgbToOklch(brand);
  return a.c > 0.04 && hueGap(a.h, rgbToOklch(status).h) < APART - 4;
}

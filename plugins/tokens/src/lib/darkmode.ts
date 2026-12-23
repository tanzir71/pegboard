// Makes a dark mode from a light one by mirroring OKLCH lightness: L becomes 1 − L, hue and chroma stay.
// A contrast floor then lifts any colour that was readable on the light background but would not be on the dark one.
// An optional black point keeps the dark end off pure black, so light surfaces that sat close together stay apart.
import { contrastRatio, rgbToHex, words, type RGB, type RGBA } from '@ofp/shared';
import type { Token } from './model';
import { oklchToRgb, rgbToOklch } from './oklch';

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/**
 * The same hue and chroma at the opposite lightness. Alpha is kept.
 * `blackPoint` is the lightness white lands on: 0 is the plain mirror (L becomes 1 − L), 0.15 turns white into a
 * dark grey and squeezes everything else in above it. Black still becomes white.
 */
export function mirrorLightness(color: RGBA, blackPoint = 0): RGBA {
  const lch = rgbToOklch(color);
  const rgb = oklchToRgb({ l: clamp01(1 - lch.l * (1 - clamp01(blackPoint))), c: lch.c, h: lch.h });
  return { r: rgb.r, g: rgb.g, b: rgb.b, a: color.a };
}

/**
 * Moves a colour's lightness away from the background until it reaches the contrast ratio.
 * Returns the colour unchanged when it already passes, and the lightest or darkest it can get when nothing does.
 */
export function liftToContrast(color: RGBA, background: RGB, ratio: number): RGBA {
  if (contrastRatio(color, background) >= ratio) return color;
  const lch = rgbToOklch(color);
  const up = lch.l >= rgbToOklch(background).l;
  const at = (l: number): RGB => oklchToRgb({ l, c: lch.c, h: lch.h });
  let near = lch.l;
  let far = up ? 1 : 0;
  if (contrastRatio(at(far), background) < ratio) {
    const end = at(far);
    return { r: end.r, g: end.g, b: end.b, a: color.a };
  }
  // Halve the gap between a lightness that fails and one that passes.
  for (let i = 0; i < 20; i++) {
    const mid = (near + far) / 2;
    if (contrastRatio(at(mid), background) >= ratio) far = mid;
    else near = mid;
  }
  const out = at(far);
  return { r: out.r, g: out.g, b: out.b, a: color.a };
}

export interface DarkRow {
  name: string;
  before: RGBA;
  after: RGBA;
  /** Contrast against the background, before in the light mode and after in the dark one. */
  contrastBefore: number;
  contrastAfter: number;
  /** True when the contrast floor moved this colour further than the mirror alone. */
  lifted: boolean;
}

export interface DarkPlan {
  /** The colour taken as the page background, or null when the mode has no solid colours. */
  background: { name: string; before: RGBA; after: RGBA } | null;
  rows: DarkRow[];
  /** Colour variables that point at another variable. They keep pointing at it. */
  aliases: number;
  /** Colours that differed before and share a hex code after. A sign the black point is too low. */
  collapsed: number;
}

const SURFACE = ['bg', 'background', 'surface', 'canvas', 'page'];

/**
 * Plans the dark values for every colour token that holds a plain colour in `fromModeId`.
 * The background is the lightest opaque colour whose name says surface or background, or the lightest of all.
 * `floor` is a WCAG ratio such as 4.5; 0 turns the floor off.
 */
export function planDark(tokens: ReadonlyArray<Token>, fromModeId: string, floor: number, blackPoint = 0): DarkPlan {
  const solids: Array<{ name: string; color: RGBA }> = [];
  let aliases = 0;
  for (const token of tokens) {
    if (token.type !== 'color') continue;
    const value = token.values[fromModeId];
    if (!value) continue;
    if (value.kind === 'alias') aliases++;
    else if (value.kind === 'color') solids.push({ name: token.name, color: value.color });
  }

  const lightest = (list: typeof solids) => {
    let best: (typeof solids)[number] | null = null;
    let bestL = -1;
    for (const item of list) {
      if (item.color.a < 0.999) continue;
      const l = rgbToOklch(item.color).l;
      if (l > bestL + 1e-6) {
        best = item;
        bestL = l;
      }
    }
    return best;
  };
  const named = solids.filter((s) => words(s.name).some((w) => SURFACE.indexOf(w) !== -1));
  const bg = lightest(named) || lightest(solids);
  if (!bg) {
    const plain = solids.map((s): DarkRow => ({ name: s.name, before: s.color, after: mirrorLightness(s.color, blackPoint), contrastBefore: 1, contrastAfter: 1, lifted: false }));
    return { background: null, aliases, rows: plain, collapsed: countCollapsed(plain) };
  }

  const bgAfter = mirrorLightness(bg.color, blackPoint);
  const rows = solids.map((s): DarkRow => {
    const mirrored = mirrorLightness(s.color, blackPoint);
    const contrastBefore = contrastRatio(s.color, bg.color);
    let after = mirrored;
    // Only opaque colours are held to the floor: what a translucent colour looks like depends on what is under it.
    if (floor > 0 && s.color.a >= 0.999 && contrastBefore >= floor) after = liftToContrast(mirrored, bgAfter, floor);
    return { name: s.name, before: s.color, after, contrastBefore, contrastAfter: contrastRatio(after, bgAfter), lifted: after !== mirrored };
  });
  return { background: { name: bg.name, before: bg.color, after: bgAfter }, rows, aliases, collapsed: countCollapsed(rows) };
}

/** How many colours land on a hex code that an earlier, different colour already landed on. */
function countCollapsed(rows: ReadonlyArray<DarkRow>): number {
  const seen = new Map<string, string>();
  let count = 0;
  for (const row of rows) {
    const after = rgbToHex(row.after);
    const before = rgbToHex(row.before);
    const first = seen.get(after);
    if (first === undefined) seen.set(after, before);
    else if (first !== before) count++;
  }
  return count;
}

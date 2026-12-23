// Contrast maths that need no Figma: flattening the layers behind a text, WCAG and APCA readings, and the suggested fix.
// The colour formulas themselves live in @ofp/shared; this file only arranges them.
import { apca, contrastRatio, hexToRgb, hslToRgb, isLargeText, luminance, num, rgbToHex, rgbToHsl, suggestPassing, wcag, composite, type RGB } from '@ofp/shared';
import { readMeasured, type Measured } from './measured';
import type { ScopeInfo } from './scope';

// ---------- What sits behind a text ----------

/** A visible paint. Invisible and zero-opacity paints never reach this file. */
export type LayerPaint = { kind: 'solid'; color: RGB; opacity: number } | { kind: 'gradient' | 'image' | 'other' };

/** One level around the text: what is painted under it there, and the opacity of that level as a whole. */
export interface Backdrop {
  /** Topmost first. */
  paints: LayerPaint[];
  /** Opacity of the ancestor layer. It fades everything inside it, the text included. */
  opacity: number;
}

export type Blocker = 'gradient' | 'image' | 'other';

export type Flattened = { ok: true; color: RGB; alpha: number } | { ok: false; reason: Blocker | 'none' };

const OPAQUE = 0.999;
const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

/**
 * A stack of paints (topmost first) as one colour and one alpha.
 * A gradient or image that shows through makes the stack unmeasurable; an empty stack has reason 'none'.
 */
export function flattenPaints(paints: ReadonlyArray<LayerPaint>): Flattened {
  let r = 0;
  let g = 0;
  let b = 0;
  let a = 0;
  for (const p of paints) {
    if (p.kind !== 'solid') {
      if (a < OPAQUE) return { ok: false, reason: p.kind };
      continue;
    }
    const k = clamp01(p.opacity) * (1 - a);
    r += p.color.r * k;
    g += p.color.g * k;
    b += p.color.b * k;
    a += k;
  }
  if (a <= 0) return { ok: false, reason: 'none' };
  return { ok: true, color: { r: r / a, g: g / a, b: b / a }, alpha: a };
}

export type Resolved =
  | {
      ok: true;
      /** The text colour as it ends up on screen. */
      fg: RGB;
      /** The colour right beside the glyphs. */
      bg: RGB;
      /** How much of the on-screen text colour comes from the text paint: fg = weight * paint + under. */
      weight: number;
      under: RGB;
    }
  | { ok: false; reason: Blocker };

/**
 * Follow a text colour and the pixel beside it out through every level to the page.
 * Levels run from the text's parent outwards. Normal blending only: blend modes, masks and effects are not modelled.
 */
export function resolveColors(text: { color: RGB; alpha: number }, chain: ReadonlyArray<Backdrop>, page: RGB): Resolved {
  // Premultiplied running totals. The text pixel is weight * text.color + (ur, ug, ub) with coverage ta.
  let weight = clamp01(text.alpha);
  let ta = weight;
  let ur = 0;
  let ug = 0;
  let ub = 0;
  let br = 0;
  let bg = 0;
  let bb = 0;
  let ba = 0;
  for (const level of chain) {
    for (const p of level.paints) {
      if (p.kind !== 'solid') {
        // Hidden behind something opaque it does not matter. Showing through, it cannot be measured.
        if (ba < OPAQUE) return { ok: false, reason: p.kind };
        continue;
      }
      const a = clamp01(p.opacity);
      const kb = a * (1 - ba);
      br += p.color.r * kb;
      bg += p.color.g * kb;
      bb += p.color.b * kb;
      ba += kb;
      const kt = a * (1 - ta);
      ur += p.color.r * kt;
      ug += p.color.g * kt;
      ub += p.color.b * kt;
      ta += kt;
    }
    const o = clamp01(level.opacity);
    if (o < 1) {
      weight *= o;
      ta *= o;
      ur *= o;
      ug *= o;
      ub *= o;
      br *= o;
      bg *= o;
      bb *= o;
      ba *= o;
    }
  }
  const restB = 1 - ba;
  const restT = 1 - ta;
  const under = { r: ur + page.r * restT, g: ug + page.g * restT, b: ub + page.b * restT };
  return {
    ok: true,
    fg: { r: weight * text.color.r + under.r, g: weight * text.color.g + under.g, b: weight * text.color.b + under.b },
    bg: { r: br + page.r * restB, g: bg + page.g * restB, b: bb + page.b * restB },
    weight,
    under,
  };
}

// ---------- Readings ----------

export interface Measure {
  ratio: number;
  /** APCA lightness contrast. Positive for dark text on light, negative for light on dark. */
  lc: number;
  large: boolean;
  /** WCAG 2 AA and AAA for this text size. */
  aa: boolean;
  aaa: boolean;
  /** The AA ratio this text has to reach: 3 for large text, 4.5 otherwise. */
  required: number;
}

/** The WCAG 2 level a check is held to. */
export type Level = 'aa' | 'aaa';

/** The ratio text has to reach: 3 (large) or 4.5 for AA, 4.5 (large) or 7 for AAA. */
export function requiredAt(level: Level, large: boolean): number {
  if (level === 'aaa') return large ? 4.5 : 7;
  return large ? 3 : 4.5;
}

/**
 * The run that decides a layer's result. A run that fails its own bar beats one that passes, whatever the ratios:
 * small text at 4 to 1 fails while a large heading at 3.5 to 1 passes. Ties go to the one closest to its bar.
 */
export function worstRun<T extends { result: Measure }>(runs: ReadonlyArray<T>): T {
  const passes = (r: Measure) => (r.aa ? 1 : 0) + (r.aaa ? 1 : 0);
  const margin = (r: Measure) => r.ratio / requiredAt('aa', r.large);
  return runs.reduce((worst, run) => {
    const diff = passes(run.result) - passes(worst.result);
    return diff < 0 || (diff === 0 && margin(run.result) < margin(worst.result)) ? run : worst;
  }, runs[0]);
}

export function measure(fg: RGB, bg: RGB, fontSize: number, fontWeight: number): Measure {
  const w = wcag(fg, bg);
  const large = isLargeText(fontSize, fontWeight);
  return { ratio: w.ratio, lc: apca(fg, bg), large, aa: large ? w.aaLarge : w.aa, aaa: large ? w.aaaLarge : w.aaa, required: large ? 3 : 4.5 };
}

/** "2.9 : 1". Cut, not rounded, so 4.499 never reads as a passing 4.5. */
export function formatRatio(ratio: number): string {
  return `${num(Math.floor(ratio * 100 + 1e-9) / 100, 2)} : 1`;
}

export function formatLc(lc: number): string {
  return `Lc ${num(lc, 1)}`;
}

export const passFail = (ok: boolean) => (ok ? 'pass' : 'fail');

// ---------- Suggested fix ----------

export interface PaintFix {
  /** The colour to put on the text paint. Whole 8-bit steps, so the hex is exactly what gets applied. */
  color: RGB;
  hex: string;
  /** The paint opacity to use. The current one, unless no colour could pass through it. */
  opacity: number;
  opacityRaised: boolean;
  /** The ratio the text reaches with this fix. */
  ratio: number;
}

/** suggestPassing only moves away from the background's side. Some mid-tone backgrounds pass only the other way, so try that too. */
export function nearestPassing(fg: RGB, bg: RGB, target: number): RGB | null {
  const direct = suggestPassing(fg, bg, target);
  if (direct) return direct;
  const { h, s, l } = rgbToHsl(fg);
  const towardsDark = luminance(bg) <= 0.5;
  for (let i = 1; i <= 100; i++) {
    const nl = towardsDark ? l - (l * i) / 100 : l + ((1 - l) * i) / 100;
    const candidate = hslToRgb(h, s, clamp01(nl));
    if (contrastRatio(candidate, bg) >= target) return candidate;
  }
  return null;
}

const quantize = (c: RGB): RGB => ({ r: Math.round(clamp01(c.r) * 255) / 255, g: Math.round(clamp01(c.g) * 255) / 255, b: Math.round(clamp01(c.b) * 255) / 255 });
const inGamut = (c: RGB) => [c.r, c.g, c.b].every((v) => v >= -0.002 && v <= 1.002);

export interface FixInput {
  /** The text paint as it is now. */
  color: RGB;
  paintOpacity: number;
  /** Opacity of the text layer itself. */
  layerOpacity: number;
  chain: ReadonlyArray<Backdrop>;
  page: RGB;
  /** The ratio to reach. */
  target: number;
}

/**
 * The nearest text paint that reaches the target where the text actually sits.
 * Works back from the colour that has to end up on screen to the paint that produces it,
 * so translucent text and faded parents are handled. Returns null when no shade of the hue can pass.
 */
export function suggestFix(input: FixInput): PaintFix | null {
  const attempt = (paintOpacity: number): PaintFix | null => {
    const base = resolveColors({ color: input.color, alpha: paintOpacity * input.layerOpacity }, input.chain, input.page);
    if (!base.ok || base.weight < 0.01) return null;
    // Rounding to 8-bit can land a hair under the target, so ask for a little more until the rounded colour passes.
    for (let step = 0; step < 6; step++) {
      const wanted = nearestPassing(base.fg, base.bg, input.target + step * 0.05);
      if (!wanted) return null;
      const raw = { r: (wanted.r - base.under.r) / base.weight, g: (wanted.g - base.under.g) / base.weight, b: (wanted.b - base.under.b) / base.weight };
      if (!inGamut(raw)) return null;
      const color = quantize(raw);
      const fg = { r: base.weight * color.r + base.under.r, g: base.weight * color.g + base.under.g, b: base.weight * color.b + base.under.b };
      const ratio = contrastRatio(fg, base.bg);
      if (ratio >= input.target) return { color, hex: rgbToHex(color), opacity: paintOpacity, opacityRaised: paintOpacity !== input.paintOpacity, ratio };
    }
    return null;
  };
  return attempt(input.paintOpacity) || (input.paintOpacity < 1 ? attempt(1) : null);
}

// ---------- The manual checker ----------

export interface PairCheck {
  fg: RGB;
  bg: RGB;
  ratio: number;
  lc: number;
  normal: { aa: boolean; aaa: boolean };
  large: { aa: boolean; aaa: boolean };
}

/** Two hex colours typed by hand. A translucent text colour is flattened over the background first. Null when either is not a hex colour. */
export function checkPair(textHex: string, backgroundHex: string): PairCheck | null {
  const text = hexToRgb(textHex);
  const back = hexToRgb(backgroundHex);
  if (!text || !back) return null;
  const bg = { r: back.r, g: back.g, b: back.b };
  const fg = composite(text, bg);
  const w = wcag(fg, bg);
  return { fg, bg, ratio: w.ratio, lc: apca(fg, bg), normal: { aa: w.aa, aaa: w.aaa }, large: { aa: w.aaLarge, aaa: w.aaaLarge } };
}

// ---------- Rows ----------

export interface ContrastRow {
  id: string;
  name: string;
  path: string;
  fontSize: number;
  fontWeight: number;
  /** On-screen colours as hex, for the sample chip. */
  fg: string;
  bg: string;
  ratio: number;
  lc: number;
  large: boolean;
  aa: boolean;
  aaa: boolean;
  required: number;
  /** Differently coloured or sized runs in the layer. The row reports the worst one. */
  runs: number;
  /** For rows that fail AA: the fix on offer, or null when no shade of the colour can pass. */
  fix: { hex: string; ratio: number; opacityRaised: boolean } | null;
  /** For rows that fail AAA: the colour that reaches AAA, or null when none can. */
  fixAaa: { hex: string; ratio: number; opacityRaised: boolean } | null;
  /** Read off the rendered pixels, because no single colour is behind the text. */
  measured?: Measured;
}

export interface UnmeasuredRow {
  id: string;
  name: string;
  path: string;
  reason: string;
  /** The smallest text in the layer, for judging it once it is measured off pixels. */
  fontSize: number;
  fontWeight: number;
}

export interface ContrastResult {
  scope: ScopeInfo;
  rows: ContrastRow[];
  unmeasured: UnmeasuredRow[];
  /** Hidden or empty text layers that were left out. */
  hidden: number;
}

/** A row for a layer that was measured off pixels. It is judged by its weakest part, and has no one-colour fix. */
export function measuredRow(row: UnmeasuredRow, m: Measured): ContrastRow {
  const r = readMeasured(m);
  const large = isLargeText(row.fontSize, row.fontWeight);
  return {
    id: row.id,
    name: row.name,
    path: row.path,
    fontSize: row.fontSize,
    fontWeight: row.fontWeight,
    fg: r.fg,
    bg: r.bg,
    ratio: r.low,
    lc: r.lc,
    large,
    aa: r.low >= requiredAt('aa', large),
    aaa: r.low >= requiredAt('aaa', large),
    required: requiredAt('aa', large),
    runs: 1,
    fix: null,
    fixAaa: null,
    measured: m,
  };
}

export type SortMode = 'wcag' | 'apca';

/** Worst first: lowest ratio in WCAG mode, lowest Lc magnitude in APCA mode. */
export function sortRows(rows: ReadonlyArray<ContrastRow>, mode: SortMode): ContrastRow[] {
  const key = (r: ContrastRow) => (mode === 'apca' ? Math.abs(r.lc) : r.ratio);
  return rows.slice().sort((a, b) => key(a) - key(b) || a.ratio - b.ratio || a.name.localeCompare(b.name));
}

export interface ContrastSummary {
  total: number;
  failing: number;
  passing: number;
  /** Lowest ratio among measured rows, or null when there are none. */
  lowest: number | null;
  /** Failing rows that have a fix on offer. */
  fixable: string[];
}

export function summarize(rows: ReadonlyArray<ContrastRow>): ContrastSummary {
  let failing = 0;
  let lowest: number | null = null;
  const fixable: string[] = [];
  for (const row of rows) {
    if (!row.aa) {
      failing++;
      if (row.fix) fixable.push(row.id);
    }
    if (lowest === null || row.ratio < lowest) lowest = row.ratio;
  }
  return { total: rows.length, failing, passing: rows.length - failing, lowest, fixable };
}

export const BLOCKER_TEXT: Record<Blocker, string> = {
  gradient: 'Gradient behind the text',
  image: 'Image behind the text',
  other: 'Pattern or shader behind the text',
};

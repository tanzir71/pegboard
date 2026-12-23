// Fonts: tallying what a scope uses and mapping the styles of one family onto another.
import { naturalCompare } from './order';

export interface FontRef {
  family: string;
  style: string;
}

/** A font as one run of text uses it. */
export interface FontUse extends FontRef {
  size?: number;
}

export interface SizeUse {
  size: number;
  layers: number;
}

/** The fonts of one text layer. */
export interface TextFonts {
  fonts: FontUse[];
  /** The layer sits inside an instance, where it is listed but never changed. */
  inInstance: boolean;
}

export interface StyleUse {
  style: string;
  /** Text layers that use this style at least once. */
  layers: number;
  inInstances: number;
  /** Local text styles set in this font. */
  textStyles: number;
  /** The font is not installed or enabled for this file. */
  missing: boolean;
  /** Sizes it is used at, small to large. Left out when the layers came without sizes. */
  sizes?: SizeUse[];
}

export interface FamilyUse {
  family: string;
  /** Text layers that use any style of the family. Not the sum of its styles: one layer can use two. */
  layers: number;
  inInstances: number;
  textStyles: number;
  /** True when any used style is missing. */
  missing: boolean;
  styles: StyleUse[];
  /** Values of local variables that name this family. */
  variables?: number;
  /** A short text layer set in the family, to show it by. */
  sample?: { id: string; text: string };
}

export interface AvailableFamily {
  family: string;
  styles: string[];
}

export function fontKey(family: string, style: string): string {
  return `${family}\n${style}`;
}

/** Lower case, no spaces, hyphens or underscores, and no redundant "regular": "Semi Bold" and "SemiBold" compare equal. */
export function normalizeStyle(style: string): string {
  const s = style.toLowerCase().replace(/[\s_-]+/g, '');
  const bare = s.replace(/regular|normal|roman/g, '');
  return bare === '' ? 'regular' : bare;
}

// Longer names first: "extrabold" must be seen before "bold", "semilight" before "light".
const WEIGHTS: ReadonlyArray<[string, number]> = [
  ['extrablack', 950],
  ['ultrablack', 950],
  ['extrabold', 800],
  ['ultrabold', 800],
  ['semibold', 600],
  ['demibold', 600],
  ['extralight', 200],
  ['ultralight', 200],
  ['semilight', 350],
  ['demilight', 350],
  ['hairline', 100],
  ['black', 900],
  ['heavy', 900],
  ['bold', 700],
  ['demi', 600],
  ['medium', 500],
  ['light', 300],
  ['thin', 100],
];

const WIDTH_WORDS = /(semi|demi|extra|ultra)?(condensed|compressed|narrow|extended|expanded|wide)/g;

/** The CSS weight a style name stands for. 400 when the name says nothing about weight. */
export function styleWeight(style: string): number {
  // Width words go first, or "SemiCondensed" and "ExtraExpanded" would read as weights.
  const s = style
    .toLowerCase()
    .replace(/[\s_-]+/g, '')
    .replace(WIDTH_WORDS, '');
  for (const [word, weight] of WEIGHTS) {
    if (s.indexOf(word) !== -1) return weight;
  }
  return 400;
}

export function isItalic(style: string): boolean {
  return /italic|oblique/i.test(style);
}

/** -1 condensed, 0 normal, 1 extended. */
export function styleWidth(style: string): number {
  if (/condensed|compressed|narrow/i.test(style)) return -1;
  if (/extended|expanded|wide/i.test(style)) return 1;
  return 0;
}

export interface StyleMatch {
  from: string;
  to: string;
  /** True when the new family has a style of the same name. False when the nearest weight was used. */
  exact: boolean;
}

/**
 * The style of the new family that best stands in for `style`: the same name if there is one,
 * otherwise the nearest weight, keeping italic and width where the family allows.
 */
export function matchStyle(style: string, available: ReadonlyArray<string>): StyleMatch | null {
  if (available.length === 0) return null;
  const wanted = normalizeStyle(style);
  for (const candidate of available) {
    if (normalizeStyle(candidate) === wanted) return { from: style, to: candidate, exact: true };
  }
  const weight = styleWeight(style);
  const italic = isItalic(style);
  const width = styleWidth(style);
  let best = available[0];
  let bestScore = Infinity;
  let bestWeight = 0;
  for (const candidate of available) {
    const w = styleWeight(candidate);
    const score = Math.abs(w - weight) + (isItalic(candidate) === italic ? 0 : 1000) + (styleWidth(candidate) === width ? 0 : 500);
    // On a tie, light text falls back to the lighter style and bold text to the bolder one, as CSS does.
    const tieWins = score === bestScore && (weight <= 500 ? w < bestWeight : w > bestWeight);
    if (score < bestScore || tieWins) {
      best = candidate;
      bestScore = score;
      bestWeight = w;
    }
  }
  return { from: style, to: best, exact: false };
}

/** Map every used style of the old family to a style of the new one. Empty when the new family has no styles. */
export function mapStyles(used: ReadonlyArray<string>, available: ReadonlyArray<string>): StyleMatch[] {
  const out: StyleMatch[] = [];
  for (const style of used) {
    const match = matchStyle(style, available);
    if (match) out.push(match);
  }
  return out;
}

/** Light to heavy, upright before italic, then by name. */
export function compareStyles(a: string, b: string): number {
  return styleWeight(a) - styleWeight(b) || Number(isItalic(a)) - Number(isItalic(b)) || styleWidth(a) - styleWidth(b) || naturalCompare(a, b);
}

/**
 * Count fonts over a list of text layers.
 * `available` holds fontKey() of every font that can be loaded; `textStyles` the font of every local text style.
 */
export function tallyFonts(layers: ReadonlyArray<TextFonts>, available: { has(key: string): boolean }, textStyles: ReadonlyArray<FontRef> = []): FamilyUse[] {
  const families: Record<string, FamilyUse> = {};
  const styles: Record<string, StyleUse> = {};
  const order: string[] = [];

  const family = (name: string): FamilyUse => {
    let f = families[name];
    if (!f) {
      f = { family: name, layers: 0, inInstances: 0, textStyles: 0, missing: false, styles: [] };
      families[name] = f;
      order.push(name);
    }
    return f;
  };
  const style = (ref: FontRef): StyleUse => {
    const key = fontKey(ref.family, ref.style);
    let s = styles[key];
    if (!s) {
      s = { style: ref.style, layers: 0, inInstances: 0, textStyles: 0, missing: !available.has(key) };
      styles[key] = s;
      const f = family(ref.family);
      f.styles.push(s);
      if (s.missing) f.missing = true;
    }
    return s;
  };

  for (const layer of layers) {
    const seenStyles: Record<string, boolean> = {};
    const seenFamilies: Record<string, boolean> = {};
    const seenSizes: Record<string, boolean> = {};
    for (const ref of layer.fonts) {
      const key = fontKey(ref.family, ref.style);
      if (ref.size !== undefined && !seenSizes[`${key}\n${ref.size}`]) {
        seenSizes[`${key}\n${ref.size}`] = true;
        const s = style(ref);
        const sizes = s.sizes || (s.sizes = []);
        const known = sizes.filter((entry) => entry.size === ref.size)[0];
        if (known) known.layers++;
        else sizes.push({ size: ref.size, layers: 1 });
      }
      if (!seenStyles[key]) {
        seenStyles[key] = true;
        const s = style(ref);
        s.layers++;
        if (layer.inInstance) s.inInstances++;
      }
      if (!seenFamilies[ref.family]) {
        seenFamilies[ref.family] = true;
        const f = family(ref.family);
        f.layers++;
        if (layer.inInstance) f.inInstances++;
      }
    }
  }
  // A text style counts only for fonts some layer in scope uses: the list is about the scope, not the whole file.
  for (const ref of textStyles) {
    const s = styles[fontKey(ref.family, ref.style)];
    if (!s) continue;
    s.textStyles++;
    families[ref.family].textStyles++;
  }

  for (const key of Object.keys(styles)) {
    const sizes = styles[key].sizes;
    if (sizes) sizes.sort((a, b) => a.size - b.size);
  }

  return order
    .sort(naturalCompare)
    .map((name) => families[name])
    .map((f) => ({ ...f, styles: f.styles.slice().sort((a, b) => compareStyles(a.style, b.style)) }));
}

/** Group a flat font list into families, styles ordered light to heavy. */
export function groupAvailable(fonts: ReadonlyArray<FontRef>): AvailableFamily[] {
  const byFamily: Record<string, AvailableFamily> = {};
  const out: AvailableFamily[] = [];
  for (const font of fonts) {
    let f = byFamily[font.family];
    if (!f) {
      f = { family: font.family, styles: [] };
      byFamily[font.family] = f;
      out.push(f);
    }
    if (f.styles.indexOf(font.style) === -1) f.styles.push(font.style);
  }
  for (const f of out) f.styles.sort(compareStyles);
  return out.sort((a, b) => naturalCompare(a.family, b.family));
}

/** Families whose name contains the query. Names that start with it come first. */
export function searchFamilies(families: ReadonlyArray<AvailableFamily>, query: string, limit: number): AvailableFamily[] {
  const q = query.toLowerCase().replace(/^\s+|\s+$/g, '');
  if (q === '') return families.slice(0, limit);
  const starts: AvailableFamily[] = [];
  const contains: AvailableFamily[] = [];
  for (const f of families) {
    const at = f.family.toLowerCase().indexOf(q);
    if (at === 0) starts.push(f);
    else if (at > 0) contains.push(f);
  }
  return starts.concat(contains).slice(0, limit);
}

export interface FontPair {
  from: FontRef;
  to: FontRef;
}

/**
 * The replacements to send to the sandbox. Styles that map onto themselves are left out,
 * unless `keepSame` asks for them because the size changes.
 */
export function buildPairs(fromFamily: string, toFamily: string, mapping: ReadonlyArray<{ from: string; to: string }>, keepSame = false): FontPair[] {
  const out: FontPair[] = [];
  for (const m of mapping) {
    if (!keepSame && fromFamily === toFamily && m.from === m.to) continue;
    out.push({ from: { family: fromFamily, style: m.from }, to: { family: toFamily, style: m.to } });
  }
  return out;
}

/** What needs attention first: missing families, then the most used, then by name. */
export function byAttention(families: ReadonlyArray<FamilyUse>): FamilyUse[] {
  return families.slice().sort((a, b) => Number(b.missing) - Number(a.missing) || b.layers - a.layers || naturalCompare(a.family, b.family));
}

/** The sizes a family is used at, over all its styles or one of them. */
export function sizesOf(family: FamilyUse, style: string | null): SizeUse[] {
  const bySize: Record<string, SizeUse> = {};
  for (const s of family.styles) {
    if (style !== null && s.style !== style) continue;
    for (const entry of s.sizes || []) {
      const known = bySize[entry.size];
      if (known) known.layers += entry.layers;
      else bySize[entry.size] = { ...entry };
    }
  }
  return Object.keys(bySize)
    .map((k) => bySize[k])
    .sort((a, b) => a.size - b.size);
}

/** Which text to change and what into. A size left null means any size, or keep the size. */
export interface FontQuery {
  pairs: FontPair[];
  fromSize: number | null;
  toSize: number | null;
}

/** A stretch of text in one font and size. */
export interface FontRun {
  start: number;
  end: number;
  family: string;
  style: string;
  size: number;
}

export interface FontChange {
  start: number;
  end: number;
  from: Required<FontUse>;
  to: Required<FontUse>;
}

/** The runs a query changes. A run that would come out the same is not a change. */
export function changesFor(runs: ReadonlyArray<FontRun>, query: FontQuery): FontChange[] {
  const out: FontChange[] = [];
  for (const run of runs) {
    if (query.fromSize !== null && Math.abs(run.size - query.fromSize) > 0.01) continue;
    const pair = query.pairs.filter((p) => p.from.family === run.family && p.from.style === run.style)[0];
    if (!pair) continue;
    const size = query.toSize === null ? run.size : query.toSize;
    if (pair.to.family === run.family && pair.to.style === run.style && size === run.size) continue;
    out.push({ start: run.start, end: run.end, from: { family: run.family, style: run.style, size: run.size }, to: { family: pair.to.family, style: pair.to.style, size } });
  }
  return out;
}

/**
 * Whether a text variable holds a font family: its scope says so, or it can be used anywhere and its value is a family
 * this file knows.
 */
export function holdsFamily(scopes: ReadonlyArray<string>, value: unknown, known: { has(family: string): boolean }): value is string {
  if (typeof value !== 'string' || value === '') return false;
  if (scopes.indexOf('FONT_FAMILY') !== -1) return true;
  return scopes.indexOf('ALL_SCOPES') !== -1 && known.has(value);
}

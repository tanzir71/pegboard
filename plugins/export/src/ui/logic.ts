// Small pure decisions the panels make. No DOM and no kit in here, so every one of them is tested.
import { formatBytes } from '@ofp/shared';
import { saving } from '../lib/image';
import { PRESETS, defaultSuffix, isRaster, type BatchFormat, type NameOptions, type Variant } from '../lib/paths';

// ---------------------------------------------------------------------------------------------
// Compress
// ---------------------------------------------------------------------------------------------

/** PNG has no quality dial, so the slider picks its palette: lossless at the top, then 256, 128 and 64 colours. */
export function coloursForQuality(quality: number): 0 | 256 | 128 | 64 {
  if (quality >= 95) return 0;
  if (quality >= 70) return 256;
  if (quality >= 45) return 128;
  return 64;
}

/** True when no pixel is see-through, so the picture can be a JPG without losing anything. */
export function isOpaque(rgba: Uint8Array | Uint8ClampedArray): boolean {
  for (let i = 3; i < rgba.length; i += 4) if (rgba[i] !== 255) return false;
  return true;
}

export interface Candidate<K extends string = string> {
  kind: K;
  size: number;
}

/** The smallest candidate. On a tie the earlier one wins, so list the preferred format first. */
export function smallest<C extends Candidate>(candidates: ReadonlyArray<C>): C | null {
  let best: C | null = null;
  for (const c of candidates) if (!best || c.size < best.size) best = c;
  return best;
}

export interface Change {
  kind: 'pass' | 'warn' | 'neutral';
  /** "−77%", "+12%" or "Same size". */
  text: string;
}

/** A size change in words for a badge. Savings under half a percent count as no change. */
export function changeBadge(before: number, after: number): Change {
  const pct = Math.round(saving(before, after) * 100);
  if (pct >= 1) return { kind: 'pass', text: `\u2212${pct}%` };
  if (pct <= -1) return { kind: 'warn', text: `+${-pct}%` };
  return { kind: 'neutral', text: 'Same size' };
}

/** "412 KB → 96 KB". */
export function sizeArrow(before: number, after: number): string {
  return `${formatBytes(before)} \u2192 ${formatBytes(after)}`;
}

/**
 * Split work into calls. Each call holds at most `maxItems` items and at most `budget` output pixels,
 * except that one item larger than the budget still gets a call of its own. Order is kept.
 */
export function chunkByPixels<T>(items: ReadonlyArray<T>, pixels: (item: T) => number, budget: number, maxItems = 12): T[][] {
  const chunks: T[][] = [];
  let current: T[] = [];
  let used = 0;
  for (const item of items) {
    const cost = Math.max(0, pixels(item));
    if (current.length > 0 && (used + cost > budget || current.length >= maxItems)) {
      chunks.push(current);
      current = [];
      used = 0;
    }
    current.push(item);
    used += cost;
  }
  if (current.length > 0) chunks.push(current);
  return chunks;
}

// ---------------------------------------------------------------------------------------------
// Lists you can pick from and reorder
// ---------------------------------------------------------------------------------------------

/** Move one item to another place in a copy of the list. Out-of-range moves return the list unchanged. */
export function moveItem<T>(list: ReadonlyArray<T>, from: number, to: number): T[] {
  const out = list.slice();
  if (from < 0 || from >= out.length || to < 0 || to >= out.length || from === to) return out;
  const [item] = out.splice(from, 1);
  out.splice(to, 0, item);
  return out;
}

/** Items in the order of a saved id list. Items the list does not know keep their own order at the end. */
export function byIds<T extends { id: string }>(items: ReadonlyArray<T>, ids: ReadonlyArray<string>): T[] {
  const rank = new Map<string, number>();
  ids.forEach((id, i) => rank.set(id, i));
  const known = items.filter((item) => rank.has(item.id)).sort((a, b) => (rank.get(a.id) as number) - (rank.get(b.id) as number));
  return known.concat(items.filter((item) => !rank.has(item.id)));
}

// ---------------------------------------------------------------------------------------------
// Pages
// ---------------------------------------------------------------------------------------------

const PAPER: ReadonlyArray<[string, number, number]> = [
  ['A3', 842, 1191],
  ['A4', 595, 842],
  ['A5', 420, 595],
  ['Letter', 612, 792],
  ['Legal', 612, 1008],
  ['Tabloid', 792, 1224],
];
const RATIOS: ReadonlyArray<[string, number]> = [
  ['16:9', 16 / 9],
  ['16:10', 16 / 10],
  ['4:3', 4 / 3],
  ['3:2', 3 / 2],
  ['1:1', 1],
];

/** A name for a page size in points: "A4", "A4 landscape", "16:9", "9:16", or '' when it is nothing well known. */
export function pageFormat(width: number, height: number): string {
  if (!(width > 0) || !(height > 0)) return '';
  const short = Math.min(width, height);
  const long = Math.max(width, height);
  for (const [name, w, h] of PAPER) {
    if (Math.abs(short - w) <= 1.5 && Math.abs(long - h) <= 1.5) return width > height ? `${name} landscape` : name;
  }
  for (const [name, ratio] of RATIOS) {
    if (Math.abs(long / short - ratio) <= ratio * 0.004) {
      if (ratio === 1 || width > height) return name;
      const [a, b] = name.split(':');
      return `${b}:${a}`;
    }
  }
  return '';
}

/** "A4 · 595 × 842" or just "1200 × 628". */
export function pageLabel(width: number, height: number): string {
  const size = `${Math.round(width)} \u00d7 ${Math.round(height)}`;
  const format = pageFormat(width, height);
  return format ? `${format} \u00b7 ${size}` : size;
}

// ---------------------------------------------------------------------------------------------
// Batch export
// ---------------------------------------------------------------------------------------------

export type Naming = 'suffix' | 'android';
export type BatchPreset = 'ios' | 'android' | 'web' | 'custom';

export interface BatchChoice {
  scales: number[];
  formats: BatchFormat[];
  naming: Naming;
}

export const BATCH_SCALES: ReadonlyArray<number> = [0.5, 1, 1.5, 2, 3, 4];
export const BATCH_FORMATS: ReadonlyArray<BatchFormat> = ['png', 'jpg', 'webp', 'svg', 'pdf'];

export const BATCH_PRESETS: Record<Exclude<BatchPreset, 'custom'>, BatchChoice> = {
  ios: { scales: [1, 2, 3], formats: ['png'], naming: 'suffix' },
  android: { scales: [1, 1.5, 2, 3, 4], formats: ['png'], naming: 'android' },
  web: { scales: [1, 2], formats: ['png', 'svg'], naming: 'suffix' },
};

const DENSITY: Record<string, string> = { '0.75': 'ldpi', '1': 'mdpi', '1.5': 'hdpi', '2': 'xhdpi', '3': 'xxhdpi', '4': 'xxxhdpi' };

/** The Android resource folder for a scale. Scales Android has no bucket for get a plain "drawable-2.5x". */
export function densityFolder(scale: number): string {
  return `drawable-${DENSITY[String(scale)] || `${scale}x`}`;
}

const same = <T>(a: ReadonlyArray<T>, b: ReadonlyArray<T>) => a.length === b.length && a.every((v) => b.indexOf(v) !== -1);

/** Which preset a choice is, or 'custom'. */
export function presetOf(choice: BatchChoice): BatchPreset {
  for (const id of ['ios', 'android', 'web'] as const) {
    const p = BATCH_PRESETS[id];
    if (p.naming === choice.naming && same(p.scales, choice.scales) && same(p.formats, choice.formats)) return id;
  }
  return 'custom';
}

/** Add or remove one value, keeping the order of `all`. */
export function toggled<T>(list: ReadonlyArray<T>, value: T, all: ReadonlyArray<T>): T[] {
  const has = list.indexOf(value) !== -1;
  return all.filter((v) => (v === value ? !has : list.indexOf(v) !== -1));
}

/**
 * The files each layer becomes: every picked scale in every picked raster format, then the vector formats once.
 * A scale shows in the name as "@2x" unless the pattern already says the size, or as an Android density folder.
 */
export function variantsFor(choice: BatchChoice, pattern: string): Variant[] {
  const scales = choice.scales.slice().sort((a, b) => a - b);
  const sized = /\{(scale|w|h)\}/.test(pattern);
  const out: Variant[] = [];
  for (const format of choice.formats) {
    if (!isRaster(format)) continue;
    for (const scale of scales) {
      if (choice.naming === 'android') out.push({ format, scale, suffix: '', folder: densityFolder(scale) });
      else out.push({ format, scale, suffix: sized ? '' : defaultSuffix(format, scale), folder: '' });
    }
  }
  for (const format of choice.formats) if (!isRaster(format)) out.push({ format, scale: 1, suffix: '', folder: '' });
  return out;
}

/** Android resources are snake_case, start with a letter and cannot sit in sub-folders. */
export function nameOptionsFor(choice: BatchChoice, options: NameOptions): NameOptions {
  if (choice.naming !== 'android') return options;
  const android = PRESETS.android;
  return { pattern: options.pattern, nameCase: android.nameCase || 'snake', folders: false, letterFirst: true };
}

// ---------------------------------------------------------------------------------------------
// Favicons
// ---------------------------------------------------------------------------------------------

export type IconGroup = 'ico' | 'svg' | 'apple' | 'android';

const TAG_GROUP: ReadonlyArray<[RegExp, IconGroup]> = [
  [/favicon\.ico"/, 'ico'],
  [/favicon\.svg"/, 'svg'],
  [/rel="apple-touch-icon"/, 'apple'],
  [/rel="manifest"/, 'android'],
];

/** The <link> tags without the lines for icon groups that are switched off. The theme colour always stays. */
export function tagsFor(tags: string, on: ReadonlyArray<IconGroup>): string {
  return tags
    .split('\n')
    .filter((line) => {
      for (const [test, group] of TAG_GROUP) if (test.test(line)) return on.indexOf(group) !== -1;
      return true;
    })
    .join('\n');
}

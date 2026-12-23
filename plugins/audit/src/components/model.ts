// What the panels work out from scan results before drawing them: grades, counts, short labels and small sums.
// Pure functions, no DOM and no Figma, so they are tested beside this file.
import { rgbToHex, rgbToHsl, type RGB } from '@ofp/shared';
import { formatRatio, requiredAt, type ContrastRow, type Level } from '../lib/contrast';
import { RULES, type Finding, type RuleCounts, type RuleId, type RuleSwitches } from '../lib/lint';
import type { TypeRow } from '../lib/typeaudit';

// ---------- Layers ----------

/** Where a layer sits, without its own name: "Checkout / Summary" for "Checkout / Summary / Helper text". */
export function parentPath(path: string, name: string): string {
  if (path === name) return '';
  const tail = ` / ${name}`;
  return path.length > tail.length && path.slice(-tail.length) === tail ? path.slice(0, -tail.length) : path;
}

// ---------- Contrast ----------

/** 'large' passes, but only because the text is large: the same colours fail on body text. */
export type Grade = 'fail' | 'large' | 'pass';

export const GRADES: ReadonlyArray<Grade> = ['fail', 'large', 'pass'];
export const GRADE_TEXT: Record<Grade, string> = { fail: 'Fail', large: 'Large only', pass: 'Pass' };

export function gradeAt(row: Pick<ContrastRow, 'ratio' | 'aa' | 'aaa'>, level: Level): Grade {
  if (!(level === 'aaa' ? row.aaa : row.aa)) return 'fail';
  return row.ratio < requiredAt(level, false) ? 'large' : 'pass';
}

export function fixAt(row: Pick<ContrastRow, 'fix' | 'fixAaa'>, level: Level): ContrastRow['fix'] {
  return level === 'aaa' ? row.fixAaa : row.fix;
}

export interface Graded {
  row: ContrastRow;
  grade: Grade;
}

/** Failing rows first, then large only, then passing; the lowest ratio first inside each. */
export function gradeRows(rows: ReadonlyArray<ContrastRow>, level: Level): Graded[] {
  return rows
    .map((row) => ({ row, grade: gradeAt(row, level) }))
    .sort((a, b) => GRADES.indexOf(a.grade) - GRADES.indexOf(b.grade) || a.row.ratio - b.row.ratio || a.row.name.localeCompare(b.row.name));
}

export interface GradeTally {
  total: number;
  fail: number;
  large: number;
  pass: number;
  /** Failing rows that have a fix on offer at this level. */
  fixable: string[];
}

export function tallyGrades(graded: ReadonlyArray<Graded>, level: Level): GradeTally {
  const out: GradeTally = { total: graded.length, fail: 0, large: 0, pass: 0, fixable: [] };
  for (const g of graded) {
    out[g.grade]++;
    if (g.grade === 'fail' && fixAt(g.row, level)) out.fixable.push(g.row.id);
  }
  return out;
}

/** "2.57": the ratio as rows show it, cut rather than rounded like formatRatio. */
export function shortRatio(ratio: number): string {
  return formatRatio(ratio).replace(' : 1', '');
}

const WEIGHTS: ReadonlyArray<[number, string]> = [
  [100, 'Thin'],
  [200, 'Extra Light'],
  [300, 'Light'],
  [400, 'Regular'],
  [500, 'Medium'],
  [600, 'Semi Bold'],
  [700, 'Bold'],
  [800, 'Extra Bold'],
  [900, 'Black'],
];

/** 600 reads as "Semi Bold". In-between weights of variable fonts take the nearest name. */
export function weightName(weight: number): string {
  let best = WEIGHTS[3];
  for (const w of WEIGHTS) if (Math.abs(w[0] - weight) < Math.abs(best[0] - weight)) best = w;
  return best[1];
}

/** What a ratio is good for, for a pair of colours typed by hand. */
export function pairVerdict(ratio: number): string {
  if (ratio >= 7) return 'Passes AA and AAA at any size';
  if (ratio >= 4.5) return 'Passes AA at any size, AAA for large text';
  if (ratio >= 3) return 'Passes AA for large text only';
  return 'Fails AA at every size';
}

// ---------- Lint ----------

/** Chip labels: short enough for eight of them to sit on two lines. */
export const RULE_SHORT: Record<RuleId, string> = {
  unboundPaint: 'Colour',
  noTextStyle: 'Text style',
  defaultName: 'Names',
  hidden: 'Hidden',
  missingFont: 'Fonts',
  emptyContainer: 'Empty',
  fractional: 'Fractional',
  lowOpacity: 'Faint',
};

/** Distinct layers behind the findings of the rules that are switched on. */
export function layersWithIssues(findings: ReadonlyArray<Finding>, switches: RuleSwitches): number {
  const seen = new Set<string>();
  for (const f of findings) if (switches[f.rule]) seen.add(f.id);
  return seen.size;
}

/** Issue totals by how much they matter, for the bar under the count. */
export function severityCounts(counts: RuleCounts, switches: RuleSwitches): { error: number; warn: number; info: number } {
  const out = { error: 0, warn: 0, info: 0 };
  for (const rule of RULES) if (switches[rule.id]) out[rule.kind] += counts[rule.id];
  return out;
}

/** The first colour a finding names ("Fill #1A1A1A · stroke #E5E5E5"), so its row can show it. */
export function firstHex(detail: string): string | null {
  const m = /#[0-9a-f]{6}\b/i.exec(detail);
  return m ? m[0].toUpperCase() : null;
}

// ---------- Touch targets ----------

/**
 * The size of a target drawn inside a small tile, where the minimum is a square of `unit` px.
 * Clamped so a hairline is still visible and a wide button stops at the tile's edge.
 */
export function sizeSketch(width: number, height: number, min: number, unit = 16, max = 26): { width: number; height: number } {
  const fit = (v: number) => Math.round(Math.min(max, Math.max(3, (v / min) * unit)) * 2) / 2;
  return { width: fit(width), height: fit(height) };
}

// ---------- Type ----------

const WEIGHT_WORDS: ReadonlyArray<[string, number]> = [
  ['hairline', 100],
  ['thin', 100],
  ['extralight', 200],
  ['ultralight', 200],
  ['semibold', 600],
  ['demibold', 600],
  ['extrabold', 800],
  ['ultrabold', 800],
  ['light', 300],
  ['medium', 500],
  ['bold', 700],
  ['black', 900],
  ['heavy', 900],
];

/** A font style name as a CSS weight: "SemiBold" and "Semi Bold Italic" are 600. Unknown names are regular. */
export function weightOf(style: string): number {
  const flat = style.toLowerCase().replace(/[\s_-]+/g, '');
  for (const pair of WEIGHT_WORDS) if (flat.indexOf(pair[0]) !== -1) return pair[1];
  return 400;
}

/** The size a specimen is drawn at in a row: its real size, kept between 9 and 24 px so rows stay close in height. */
export function specimenSize(size: number): number {
  return Math.min(24, Math.max(9, size));
}

/**
 * Rows set by hand at a size that no text style in the scope uses.
 * With no text style in use there is no scale to be off, so nothing is flagged.
 */
export function offScaleKeys(rows: ReadonlyArray<Pick<TypeRow, 'key' | 'size' | 'styled'>>): string[] {
  const scale = new Set<number>();
  for (const row of rows) if (row.styled !== 'none') scale.add(row.size);
  if (scale.size === 0) return [];
  return rows.filter((row) => row.styled === 'none' && !scale.has(row.size)).map((row) => row.key);
}

export type TypeIssue = 'missing' | 'small' | 'offscale' | 'tight' | 'unstyled';

export const ISSUE_TEXT: Record<TypeIssue, string> = { missing: 'Missing font', small: 'Under 12 px', offscale: 'Off scale', tight: 'Tight', unstyled: 'No style' };

/** Every issue of a row, the one that matters most first. */
export function issuesOf(row: Pick<TypeRow, 'flags'>, offScale: boolean): TypeIssue[] {
  const out: TypeIssue[] = [];
  if (row.flags.indexOf('missing') !== -1) out.push('missing');
  if (row.flags.indexOf('small') !== -1) out.push('small');
  if (offScale) out.push('offscale');
  if (row.flags.indexOf('tight') !== -1) out.push('tight');
  if (row.flags.indexOf('unstyled') !== -1) out.push('unstyled');
  return out;
}

/**
 * The layers of a row that have one of the given issues. Off scale and no style are about the text style, so only the
 * layers without one count. Size, line height and font are shared by every layer of the row.
 */
export function layersBehind(row: Pick<TypeRow, 'ids' | 'unstyledIds'>, issues: ReadonlyArray<TypeIssue>): string[] {
  if (issues.length === 0) return [];
  return issues.every((issue) => issue === 'offscale' || issue === 'unstyled') ? row.unstyledIds : row.ids;
}

// ---------- Vision ----------

const dist = (a: RGB, b: RGB) => Math.sqrt((a.r - b.r) * (a.r - b.r) + (a.g - b.g) * (a.g - b.g) + (a.b - b.b) * (a.b - b.b));

/**
 * The colours that carry an image: common ones, with colourful areas ahead of greys (greys look the same to everyone),
 * no two alike, in hue order. `data` is RGBA bytes. Transparent pixels are left out.
 */
export function keyColours(data: ArrayLike<number>, width: number, height: number, count: number): RGB[] {
  const total = width * height;
  if (total <= 0 || count <= 0) return [];
  // About four thousand samples is plenty to find the main colours of a screen.
  const step = Math.max(1, Math.floor(Math.sqrt(total / 4096)));
  const buckets = new Map<number, { n: number; r: number; g: number; b: number }>();
  for (let y = 0; y < height; y += step) {
    for (let x = 0; x < width; x += step) {
      const i = (y * width + x) * 4;
      if (data[i + 3] < 128) continue;
      const key = ((data[i] >> 4) << 8) | ((data[i + 1] >> 4) << 4) | (data[i + 2] >> 4);
      const bucket = buckets.get(key);
      if (bucket) {
        bucket.n++;
        bucket.r += data[i];
        bucket.g += data[i + 1];
        bucket.b += data[i + 2];
      } else {
        buckets.set(key, { n: 1, r: data[i], g: data[i + 1], b: data[i + 2] });
      }
    }
  }
  const list = Array.from(buckets.values()).map((bucket) => {
    const c = { r: bucket.r / bucket.n / 255, g: bucket.g / bucket.n / 255, b: bucket.b / bucket.n / 255 };
    const chroma = Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b);
    return { c, chroma, score: bucket.n * (chroma + 0.02) };
  });
  list.sort((a, b) => b.score - a.score);
  const picked: Array<{ c: RGB; chroma: number }> = [];
  for (const item of list) {
    if (picked.length >= count) break;
    if (picked.every((p) => dist(p.c, item.c) > 0.2)) picked.push(item);
  }
  const hue = (p: { c: RGB; chroma: number }) => (p.chroma < 0.08 ? 2 + rgbToHsl(p.c).l : rgbToHsl(p.c).h / 360);
  return picked.sort((a, b) => hue(a) - hue(b)).map((p) => p.c);
}

export const toHex = (c: RGB): string => rgbToHex(c);

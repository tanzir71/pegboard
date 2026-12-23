// Type audit without Figma: tally every family, style, size and line height in use, then flag what stands out.
import { num } from '@ofp/shared';
import type { ScopeInfo } from './scope';

export interface LineHeightValue {
  unit: 'AUTO' | 'PIXELS' | 'PERCENT';
  value?: number;
}

/** One run of text in one layer. */
export interface TypeUse {
  layerId: string;
  family: string;
  style: string;
  size: number;
  lineHeight: LineHeightValue;
  /** Name of the attached text style, or null when the run has none. */
  styleName: string | null;
  missingFont: boolean;
}

export type TypeFlag = 'small' | 'tight' | 'missing' | 'unstyled';

export const FLAG_TEXT: Record<TypeFlag, string> = {
  small: 'Under 12 px',
  tight: 'Tight line height',
  missing: 'Missing font',
  unstyled: 'No text style',
};

export interface TypeRow {
  key: string;
  family: string;
  style: string;
  size: number;
  /** "24 px", "150%" or "Auto". */
  lineHeight: string;
  /** Line height as a multiple of the size, or null when it is automatic. */
  ratio: number | null;
  /** Distinct layers using this combination. */
  layers: number;
  ids: string[];
  /** Whether those layers take it from a text style. */
  styled: 'all' | 'some' | 'none';
  unstyledLayers: number;
  /** The layers behind that count, so the panel can select just those. */
  unstyledIds: string[];
  styleNames: string[];
  flags: TypeFlag[];
}

export interface TypeSummary {
  combinations: number;
  textLayers: number;
  /** Distinct sizes, smallest first. */
  sizes: number[];
  families: string[];
  tooManySizes: boolean;
  flagged: number;
}

export interface TypeResult {
  scope: ScopeInfo;
  rows: TypeRow[];
  summary: TypeSummary;
  /** Hidden text layers that were left out. */
  hidden: number;
}

export const MIN_SIZE = 12;
export const MAX_SIZES = 8;
export const MIN_LINE_RATIO = 1.2;
/** Line height is only judged on text of this size or smaller. */
export const BODY_SIZE = 16;

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Line height as a multiple of the font size. Null for automatic line height, which depends on the font. */
export function lineHeightRatio(lineHeight: LineHeightValue, size: number): number | null {
  if (lineHeight.unit === 'AUTO' || lineHeight.value === undefined || size <= 0) return null;
  return lineHeight.unit === 'PIXELS' ? lineHeight.value / size : lineHeight.value / 100;
}

export function lineHeightLabel(lineHeight: LineHeightValue): string {
  if (lineHeight.unit === 'AUTO' || lineHeight.value === undefined) return 'Auto';
  return lineHeight.unit === 'PIXELS' ? `${num(lineHeight.value, 2)} px` : `${num(lineHeight.value, 2)}%`;
}

export function flagsFor(row: { size: number; ratio: number | null; missing: boolean; unstyledLayers: number }): TypeFlag[] {
  const flags: TypeFlag[] = [];
  if (row.missing) flags.push('missing');
  if (row.size < MIN_SIZE) flags.push('small');
  // A thousandth of slack: 16.8 / 14 is 1.2000000000000002 or 1.1999999999999997 depending on the day.
  if (row.size <= BODY_SIZE && row.ratio !== null && row.ratio < MIN_LINE_RATIO - 0.001) flags.push('tight');
  if (row.unstyledLayers > 0) flags.push('unstyled');
  return flags;
}

interface Bucket {
  family: string;
  style: string;
  size: number;
  lineHeight: LineHeightValue;
  ids: string[];
  seen: Set<string>;
  styled: Set<string>;
  unstyled: Set<string>;
  styleNames: string[];
  missing: boolean;
}

export interface Tally {
  add(use: TypeUse): void;
  rows(): TypeRow[];
}

/** Collects runs into one row per distinct family, style, size and line height. A layer counts once per row. */
export function createTally(): Tally {
  const buckets = new Map<string, Bucket>();
  return {
    add(use) {
      const size = round2(use.size);
      const lineHeight: LineHeightValue = use.lineHeight.unit === 'AUTO' || use.lineHeight.value === undefined ? { unit: 'AUTO' } : { unit: use.lineHeight.unit, value: round2(use.lineHeight.value) };
      const key = [use.family, use.style, size, lineHeight.unit, lineHeight.value === undefined ? '' : lineHeight.value].join('|');
      let bucket = buckets.get(key);
      if (!bucket) {
        bucket = { family: use.family, style: use.style, size, lineHeight, ids: [], seen: new Set(), styled: new Set(), unstyled: new Set(), styleNames: [], missing: false };
        buckets.set(key, bucket);
      }
      if (!bucket.seen.has(use.layerId)) {
        bucket.seen.add(use.layerId);
        bucket.ids.push(use.layerId);
      }
      if (use.styleName === null) bucket.unstyled.add(use.layerId);
      else {
        bucket.styled.add(use.layerId);
        if (bucket.styleNames.indexOf(use.styleName) === -1) bucket.styleNames.push(use.styleName);
      }
      if (use.missingFont) bucket.missing = true;
    },
    rows() {
      const out: TypeRow[] = [];
      buckets.forEach((b, key) => {
        const ratio = lineHeightRatio(b.lineHeight, b.size);
        const unstyledLayers = b.unstyled.size;
        out.push({
          key,
          family: b.family,
          style: b.style,
          size: b.size,
          lineHeight: lineHeightLabel(b.lineHeight),
          ratio,
          layers: b.ids.length,
          ids: b.ids,
          styled: unstyledLayers === 0 ? 'all' : b.styled.size === 0 ? 'none' : 'some',
          unstyledLayers,
          unstyledIds: Array.from(b.unstyled),
          styleNames: b.styleNames.slice().sort(),
          flags: flagsFor({ size: b.size, ratio, missing: b.missing, unstyledLayers }),
        });
      });
      // Largest first, like a type scale reads.
      return out.sort((a, b) => b.size - a.size || a.family.localeCompare(b.family) || a.style.localeCompare(b.style) || (a.ratio ?? 0) - (b.ratio ?? 0));
    },
  };
}

export function summarizeType(rows: ReadonlyArray<TypeRow>, textLayers: number): TypeSummary {
  const sizes: number[] = [];
  const families: string[] = [];
  let flagged = 0;
  for (const row of rows) {
    if (sizes.indexOf(row.size) === -1) sizes.push(row.size);
    if (families.indexOf(row.family) === -1) families.push(row.family);
    if (row.flags.length > 0) flagged++;
  }
  sizes.sort((a, b) => a - b);
  families.sort();
  return { combinations: rows.length, textLayers, sizes, families, tooManySizes: sizes.length > MAX_SIZES, flagged };
}

/** "16 / 24 px", "12 / Auto" */
export function sizeLabel(row: Pick<TypeRow, 'size' | 'lineHeight'>): string {
  return `${num(row.size, 2)} / ${row.lineHeight}`;
}

/** How the row words its text styles: the names, or that there is none. */
export function styleLabel(row: Pick<TypeRow, 'styled' | 'styleNames' | 'unstyledLayers' | 'layers'>): string {
  if (row.styled === 'none') return 'No text style';
  const names = row.styleNames.length <= 2 ? row.styleNames.join(', ') : `${row.styleNames.slice(0, 2).join(', ')} +${row.styleNames.length - 2}`;
  return row.styled === 'all' ? names : `${names} · ${row.unstyledLayers} of ${row.layers} without`;
}

/** The table as rows for a CSV file. */
export function typeTable(rows: ReadonlyArray<TypeRow>): string[][] {
  const table: string[][] = [['Family', 'Style', 'Size', 'Line height', 'Layers', 'Text styles', 'Layers without a style', 'Flags']];
  for (const r of rows) {
    table.push([r.family, r.style, num(r.size, 2), r.lineHeight, String(r.layers), r.styleNames.join('; '), String(r.unstyledLayers), r.flags.map((f) => FLAG_TEXT[f]).join('; ')]);
  }
  return table;
}

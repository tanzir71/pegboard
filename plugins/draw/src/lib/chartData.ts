// Reads pasted CSV or TSV into chart data, and writes seeded sample data in the same form.
import { parseCsv, pluralize, toCsv } from '@ofp/shared';
import { createRandom } from './random';

export interface Series {
  name: string;
  /** One value per label. null marks an empty or unreadable cell. */
  values: Array<number | null>;
}

export interface ChartData {
  labels: string[];
  series: Series[];
}

export interface ParsedData {
  data: ChartData;
  /** Plain sentences about anything that was left out. Shown to the person, never dropped silently. */
  issues: string[];
}

export const MAX_ROWS = 500;
export const MAX_SERIES = 12;

/** "1,234.5", "$42", "12%", "3,5" and " 7 " as numbers. Returns null for anything else. */
export function parseNumber(raw: string): number | null {
  let s = raw.trim();
  if (s === '') return null;
  s = s.replace(/^[$€£¥]\s*/, '').replace(/\s*%$/, '').replace(/\s+/g, '').replace(/^\u2212/, '-');
  if (/^[+-]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, '');
  else if (/^[+-]?\d+,\d+$/.test(s)) s = s.replace(',', '.');
  if (!/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(s)) return null;
  const n = Number(s);
  return isFinite(n) ? n : null;
}

/**
 * First column: labels. Every other column: one series. A first row that holds text is read as the series names.
 * A single column is read as one series with numbered labels.
 */
export function parseChartData(text: string): ParsedData {
  const issues: string[] = [];
  let rows = parseCsv(text).filter((r) => r.some((c) => c.trim() !== ''));
  if (rows.length === 0) return { data: { labels: [], series: [] }, issues };

  const columns = rows.reduce((max, r) => Math.max(max, r.length), 0);
  const single = columns === 1;
  const first = rows[0];
  // A header holds text in a value column, or leaves the corner cell blank above the labels (",2023,2024").
  const blankCorner = (first[0] ?? '').trim() === '' && first.slice(1).some((c) => c.trim() !== '');
  const hasHeader = single ? parseNumber(first[0] ?? '') === null : blankCorner || first.slice(1).some((c) => c.trim() !== '' && parseNumber(c) === null);
  const header = hasHeader ? first : null;
  if (hasHeader) rows = rows.slice(1);

  if (rows.length > MAX_ROWS) {
    issues.push(`Only the first ${MAX_ROWS} of ${rows.length} rows are used.`);
    rows = rows.slice(0, MAX_ROWS);
  }

  const firstValueColumn = single ? 0 : 1;
  let seriesCount = columns - firstValueColumn;
  if (seriesCount > MAX_SERIES) {
    issues.push(`Only the first ${MAX_SERIES} of ${seriesCount} series are used.`);
    seriesCount = MAX_SERIES;
  }

  let unreadable = 0;
  const series: Series[] = [];
  for (let j = 0; j < seriesCount; j++) {
    const column = firstValueColumn + j;
    const name = (header && header[column] ? header[column].trim() : '') || `Series ${j + 1}`;
    const values = rows.map((r) => {
      const cell = r[column] ?? '';
      const value = parseNumber(cell);
      if (value === null && cell.trim() !== '') unreadable++;
      return value;
    });
    series.push({ name, values });
  }
  if (unreadable > 0) issues.push(`${pluralize(unreadable, 'cell is', 'cells are')} not a number and left empty.`);

  const labels = rows.map((r, i) => (single ? String(i + 1) : (r[0] ?? '').trim()));
  return { data: { labels, series }, issues };
}

/** The labels as numbers, when every one of them is a number. Scatter charts use this as the x axis. */
export function numericLabels(labels: ReadonlyArray<string>): number[] | null {
  const out: number[] = [];
  for (const label of labels) {
    const n = parseNumber(label);
    if (n === null) return null;
    out.push(n);
  }
  return out.length > 0 ? out : null;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const CHANNELS = ['Search', 'Direct', 'Social', 'Email', 'Referral'];

export type SampleKind = 'series' | 'scatter' | 'parts';

/** Sample data as CSV text. The same seed always gives the same table. */
export function sampleCsv(kind: SampleKind, seed: number): string {
  const rand = createRandom(seed);
  const rows: Array<Array<string | number>> = [];
  if (kind === 'parts') {
    rows.push(['channel', 'visits']);
    for (const channel of CHANNELS) rows.push([channel, Math.round(120 + rand() * 480)]);
    return toCsv(rows, ',').replace(/\r\n/g, '\n');
  }
  if (kind === 'scatter') {
    rows.push(['price', 'basic', 'pro']);
    for (let i = 0; i < 14; i++) {
      const price = Math.round(10 + i * 6 + rand() * 4);
      rows.push([price, Math.round(900 - price * 7 + rand() * 160), Math.round(420 - price * 2 + rand() * 120)]);
    }
    return toCsv(rows, ',').replace(/\r\n/g, '\n');
  }
  const count = 2 + Math.floor(rand() * 2);
  const names = ['revenue', 'costs', 'profit'].slice(0, count);
  rows.push(['month'].concat(names));
  const start = Math.floor(rand() * 7);
  const level = names.map((_, j) => 40 + rand() * 30 - j * 12);
  for (let i = 0; i < 6; i++) {
    const row: Array<string | number> = [MONTHS[start + i]];
    for (let j = 0; j < count; j++) {
      level[j] = Math.max(4, level[j] + (rand() - 0.35) * 14);
      row.push(Math.round(level[j]));
    }
    rows.push(row);
  }
  return toCsv(rows, ',').replace(/\r\n/g, '\n');
}

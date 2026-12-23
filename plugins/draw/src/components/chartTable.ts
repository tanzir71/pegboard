// The chart data as a table of raw cell text, for the row editor. It is read from the CSV the chart is drawn from
// and written back to it, so rows, pasted CSV and imported files all edit the same text.
import { parseCsv } from '@ofp/shared';
import { parseNumber } from '../lib/chartData';

export interface TableRow {
  label: string;
  /** One cell per series, as typed. */
  cells: string[];
}

export interface Table {
  /** Series names, one per value column. */
  names: string[];
  rows: TableRow[];
}

/** Read CSV or TSV text with the same rules the chart uses: an optional header row, labels in the first column. */
export function readTable(csv: string): Table {
  let rows = parseCsv(csv).filter((r) => r.some((c) => c.trim() !== ''));
  if (rows.length === 0) return { names: ['Series 1'], rows: [] };
  const columns = rows.reduce((max, r) => Math.max(max, r.length), 0);
  const single = columns === 1;
  const first = rows[0];
  const blankCorner = (first[0] ?? '').trim() === '' && first.slice(1).some((c) => c.trim() !== '');
  const hasHeader = single ? parseNumber(first[0] ?? '') === null : blankCorner || first.slice(1).some((c) => c.trim() !== '' && parseNumber(c) === null);
  const header = hasHeader ? first : null;
  if (hasHeader) rows = rows.slice(1);
  const from = single ? 0 : 1;
  const names: string[] = [];
  for (let j = 0; j < Math.max(1, columns - from); j++) names.push((header && header[from + j] ? header[from + j].trim() : '') || `Series ${j + 1}`);
  return {
    names,
    rows: rows.map((r, i) => ({ label: single ? String(i + 1) : (r[0] ?? '').trim(), cells: names.map((_, j) => (r[from + j] ?? '').trim()) })),
  };
}

const cell = (value: string) => (/[",;\t\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value);

/**
 * Write the table as CSV. The header row always starts with a blank corner cell and every series has a name,
 * which is what marks it as a header whatever the names are. Rows with nothing in them are left out.
 */
export function writeTable(table: Table): string {
  const lines = [[''].concat(table.names.map((n, j) => n.trim() || `Series ${j + 1}`))];
  for (const row of table.rows) {
    if (row.label.trim() === '' && row.cells.every((c) => c.trim() === '')) continue;
    lines.push([row.label].concat(row.cells));
  }
  return lines.map((line) => line.map(cell).join(',')).join('\n');
}

export function setLabel(table: Table, index: number, label: string): Table {
  return { names: table.names, rows: table.rows.map((r, i) => (i === index ? { label, cells: r.cells } : r)) };
}

export function setCell(table: Table, index: number, column: number, value: string): Table {
  return { names: table.names, rows: table.rows.map((r, i) => (i === index ? { label: r.label, cells: r.cells.map((c, j) => (j === column ? value : c)) } : r)) };
}

export function setName(table: Table, column: number, name: string): Table {
  return { names: table.names.map((n, j) => (j === column ? name : n)), rows: table.rows };
}

export function addRow(table: Table): Table {
  return { names: table.names, rows: table.rows.concat([{ label: '', cells: table.names.map(() => '') }]) };
}

export function removeRow(table: Table, index: number): Table {
  return { names: table.names, rows: table.rows.filter((_, i) => i !== index) };
}

export function addSeries(table: Table): Table {
  return { names: table.names.concat([`Series ${table.names.length + 1}`]), rows: table.rows.map((r) => ({ label: r.label, cells: r.cells.concat(['']) })) };
}

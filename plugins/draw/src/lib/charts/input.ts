// What a layout is given: the table with its columns already sorted into slots.
import { pluralize } from '@ofp/shared';
import { columnCells, columnName, isNumeric, numbersOf, parseNumber, seriesOf, type Roles, type Series, type Table } from './table';

export interface Input {
  table: Table;
  roles: Roles;
}

export const pick = (input: Input, slot: string): number | null => {
  const list = input.roles[slot];
  return list && list.length > 0 ? list[0] : null;
};

/** The label of each row. Rows without one are numbered. */
export function labelsOf(input: Input, slot = 'label'): string[] {
  const column = pick(input, slot);
  return column === null ? input.table.rows.map((_, i) => String(i + 1)) : columnCells(input.table, column).map((c) => c.trim());
}

export const seriesFor = (input: Input, slot = 'values'): Series[] => seriesOf(input.table, input.roles[slot] || []);

export function numbers(input: Input, slot: string): Array<number | null> {
  const column = pick(input, slot);
  return column === null ? input.table.rows.map(() => null) : numbersOf(input.table, column);
}

/** The heading of a slot's column, or blank when the person has not written one. */
export function heading(input: Input, slot: string): string {
  const column = pick(input, slot);
  return column === null ? '' : (input.table.head[column] || '').trim();
}

/** Where each series stands among the columns of numbers, so that its colour does not depend on what else is shown. */
export function places(input: Input, series: ReadonlyArray<Series>): number[] {
  const labels = input.roles.label || [];
  const columns = input.table.head.map((_, j) => j).filter((j) => labels.indexOf(j) === -1 && isNumeric(input.table, j));
  return series.map((s, i) => {
    const at = columns.indexOf(s.column);
    return at === -1 ? i : at;
  });
}

export interface Row {
  label: string;
  value: number;
  /** Row of the table it came from. */
  row: number;
}

/** Rows that have a number, in table order. */
export function rowsOf(input: Input, slot = 'values'): Row[] {
  const labels = labelsOf(input);
  const values = numbers(input, slot);
  const out: Row[] = [];
  values.forEach((value, row) => {
    if (value !== null) out.push({ label: labels[row], value, row });
  });
  return out;
}

export const plural = pluralize;
export { columnName, parseNumber };
export type { Series, Table, Roles };

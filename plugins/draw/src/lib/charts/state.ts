// What the panel remembers and what a placed chart carries: the table, which column is which, and the settings.
import { places } from './input';
import { MAX_COLUMNS, columnCells, guessRoles, isNumeric, removeColumn, seriesOf, textToTable, trimRoles, type Roles, type Table } from './table';
import { isSample, sampleFor } from './samples';
import { assignColors, paletteSize, PALETTE_SETS, type PaletteChoice } from './color';
import { optionsFor, SHARED, typeOf, type ChartId, type ChartOptions } from './types';

export interface ChartState {
  v: 1;
  type: ChartId;
  table: Table;
  roles: Roles;
  /** Settings that hold for every type. */
  shared: Partial<ChartOptions>;
  /** Settings a person has changed, by type. */
  own: Partial<Record<ChartId, Partial<ChartOptions>>>;
}

export function startState(type: ChartId = 'column'): ChartState {
  const table = sampleFor(type);
  return { v: 1, type, table, roles: guessRoles(table, typeOf(type).slots), shared: {}, own: {} };
}

export const optionsOf = (s: ChartState): ChartOptions => optionsFor(s.type, s.shared, s.own[s.type]);

/** Change settings, each kept where it belongs: for all types, or only for this one. */
export function setOptions(s: ChartState, next: Partial<ChartOptions>): ChartState {
  const shared: Record<string, unknown> = { ...s.shared };
  const own: Record<string, unknown> = { ...s.own[s.type] };
  for (const key of Object.keys(next) as Array<keyof ChartOptions>) {
    if (SHARED.indexOf(key) !== -1) shared[key] = next[key];
    else own[key] = next[key];
  }
  return { ...s, shared: shared as Partial<ChartOptions>, own: { ...s.own, [s.type]: own as Partial<ChartOptions> } };
}

/** The part of the state that one chart needs, as text to keep on its layer. */
export function writeSaved(s: ChartState): string {
  const own = s.own[s.type];
  return JSON.stringify({ v: 1, type: s.type, table: s.table, roles: s.roles, shared: s.shared, own: own ? { [s.type]: own } : {} });
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** State from storage or from a layer. Anything damaged comes back as null rather than half a chart. */
export function readState(raw: unknown): ChartState | null {
  let value: unknown = raw;
  if (typeof raw === 'string') {
    try {
      value = JSON.parse(raw);
    } catch (_err) {
      return null;
    }
  }
  if (!isRecord(value) || value.v !== 1 || typeof value.type !== 'string' || typeOf(value.type).id !== value.type) return null;
  const t = value.table;
  if (!isRecord(t) || !Array.isArray(t.head) || !Array.isArray(t.rows) || !t.rows.every(Array.isArray)) return null;
  const head = t.head.map(String);
  const rows = (t.rows as unknown[][]).map((r) => head.map((_, j) => String(r[j] === undefined || r[j] === null ? '' : r[j])));
  const roles: Roles = {};
  if (isRecord(value.roles)) for (const id of Object.keys(value.roles)) if (Array.isArray(value.roles[id])) roles[id] = (value.roles[id] as unknown[]).filter((n) => typeof n === 'number') as number[];
  return {
    v: 1,
    type: value.type as ChartId,
    table: { head, rows },
    roles: trimRoles(roles, head.length),
    shared: isRecord(value.shared) ? (value.shared as Partial<ChartOptions>) : {},
    own: isRecord(value.own) ? (value.own as ChartState['own']) : {},
  };
}

/** Settings as the first version of this tool stored them. */
export interface OldOptions {
  type?: string;
  width?: number;
  height?: number;
  stacked?: boolean;
  horizontal?: boolean;
  axis?: boolean;
  grid?: boolean;
  valueLabels?: boolean;
  legend?: boolean;
  background?: boolean;
  theme?: 'light' | 'dark';
  palette?: string[];
}

/** The six old types and their settings in the new form, with the CSV they were drawn from. */
export function fromOld(old: OldOptions | null, csv: string | null): ChartState | null {
  if (!old && !csv) return null;
  const o = old || {};
  const table = csv ? textToTable(csv) : sampleFor('column');
  const series = Math.max(0, table.head.length - 1);
  let type: ChartId = 'column';
  if (o.type === 'line' || o.type === 'area' || o.type === 'scatter' || o.type === 'donut') type = o.type;
  else if (series > 1) type = o.stacked ? 'stacked' : 'grouped';
  else if (o.horizontal) type = 'bar';
  const shared: Partial<ChartOptions> = {};
  if (o.width) shared.width = o.width;
  if (o.height) shared.height = o.height;
  if (o.theme) shared.theme = o.theme;
  if (o.background !== undefined) shared.background = o.background;
  if (o.palette && o.palette.length > 0) shared.palette = fromColors(o.palette);
  const own: Partial<ChartOptions> = {};
  if (o.axis !== undefined) own.axis = o.axis;
  if (o.grid !== undefined) own.grid = o.grid;
  if (o.valueLabels !== undefined) own.values = o.valueLabels ? 'all' : 'none';
  if (o.legend === false) own.legend = 'none';
  if (o.horizontal && type !== 'bar') own.horizontal = true;
  return { v: 1, type, table, roles: guessRoles(table, typeOf(type).slots), shared, own: { [type]: own } };
}

/** A list of colours as a choice, or the tested set it happens to be. */
export function fromColors(colors: ReadonlyArray<string>, name = 'Your colours', links?: Extract<PaletteChoice, { kind: 'own' }>['links']): PaletteChoice {
  const same = PALETTE_SETS.filter((p) => p.light.join() === colors.join())[0];
  if (same) return { kind: 'set', id: same.id };
  return links ? { kind: 'own', name, colors: colors.slice(0, 8), links } : { kind: 'own', name, colors: colors.slice(0, 8) };
}

/** A different type. An untouched sample gives way to the sample of that type; data of the person's own stays. */
export function changeType(s: ChartState, type: ChartId): ChartState {
  if (type === s.type) return s;
  const slots = typeOf(type).slots;
  if (isSample(s.table)) {
    const table = sampleFor(type);
    return { ...s, type, table, roles: guessRoles(table, slots) };
  }
  const old = typeOf(s.type).slots;
  const same = slots.length === old.length && slots.every((slot, i) => slot.id === old[i].id && slot.many === old[i].many);
  return { ...s, type, roles: same ? s.roles : guessRoles(s.table, slots) };
}

/** A whole new table: what each column is for is worked out again. */
export const replaceTable = (s: ChartState, table: Table): ChartState => ({ ...s, table, roles: guessRoles(table, typeOf(s.type).slots) });

/** The same table with changes. Columns that came with them join the series, if the type takes several. */
export function editTable(s: ChartState, table: Table): ChartState {
  const slots = typeOf(s.type).slots;
  const roles: Roles = {};
  let filled = false;
  for (const slot of slots) {
    roles[slot.id] = (s.roles[slot.id] || []).filter((j) => j < table.head.length);
    if (roles[slot.id].length > 0) filled = true;
  }
  if (!filled) return replaceTable(s, table);
  const many = slots.filter((slot) => slot.many && slot.numeric)[0];
  if (many) {
    for (let j = s.table.head.length; j < table.head.length && roles[many.id].length < (many.max || MAX_COLUMNS); j++) {
      if (isNumeric(table, j) || columnCells(table, j).every((c) => c.trim() === '')) roles[many.id].push(j);
    }
  }
  return { ...s, table, roles };
}

export function dropColumn(s: ChartState, column: number): ChartState {
  const roles: Roles = {};
  for (const id of Object.keys(s.roles)) roles[id] = s.roles[id].filter((j) => j !== column).map((j) => (j > column ? j - 1 : j));
  return { ...s, table: removeColumn(s.table, column), roles };
}

/** Give a column to a part of the chart. A column that another part had changes places with the one it replaces. */
export function setRole(s: ChartState, slotId: string, columns: number[]): ChartState {
  const slots = typeOf(s.type).slots;
  const slot = slots.filter((x) => x.id === slotId)[0];
  if (!slot) return s;
  const before = s.roles[slotId] || [];
  const added = columns.filter((j) => before.indexOf(j) === -1);
  const freed = before.filter((j) => columns.indexOf(j) === -1);
  const roles: Roles = { ...s.roles, [slotId]: slot.many ? columns.slice().sort((a, b) => a - b).slice(0, slot.max || MAX_COLUMNS) : columns.slice(0, 1) };
  for (const other of slots) {
    if (other.id === slotId || other.numeric !== slot.numeric) continue;
    const had = roles[other.id] || [];
    if (!had.some((j) => added.indexOf(j) !== -1)) continue;
    const swapped = !slot.many && !other.many && freed.length > 0 ? [freed[0]] : [];
    roles[other.id] = had.filter((j) => added.indexOf(j) === -1).concat(swapped);
  }
  return { ...s, roles };
}

/** The colour each column of the table is drawn in, for the types that colour by column. */
export function columnColors(s: ChartState): Record<number, string> {
  const out: Record<number, string> = {};
  const o = optionsOf(s);
  const input = { table: s.table, roles: s.roles };
  if (s.type === 'heatmap') return out;
  for (const slot of typeOf(s.type).slots) {
    if (!slot.many) continue;
    const list = s.roles[slot.id] || [];
    const at = places(input, seriesOf(s.table, list));
    const size = paletteSize(o.palette);
    const use = at.every((p) => p < size) ? at : at.map((_, i) => i);
    const colors = assignColors(o.palette, Math.max.apply(null, use.concat([0])) + 1, o.theme);
    list.forEach((column, i) => {
      out[column] = colors[use[i]];
    });
  }
  return out;
}

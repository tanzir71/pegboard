// Variants, pure side: decides which variant goes in which cell of the sheet, and how big each track must be.
// Runs in the sandbox too, so it keeps to ES2017.

/**
 * What an axis is made of. Variants have a component per value. The others are set on a copy: a switch, a text,
 * a property of a nested instance that is exposed, or the mode of a variable collection.
 */
export type AxisKind = 'variant' | 'boolean' | 'text' | 'nested' | 'mode';

export interface VariantProp {
  name: string;
  /** In the order the component set lists them. */
  values: string[];
  /** Left out for a variant property. */
  kind?: AxisKind;
  /** The value a copy has when nobody touches it. Left out: the first one. */
  initial?: string;
  /** Figma's own name of the property, or the id of the variable collection. */
  raw?: string;
  /** Nested only: the layer name of the exposed instance, and whether its property is a switch. */
  within?: string;
  /** Which one, when several exposed instances have that name: 0 is the first. */
  nth?: number;
  toggles?: boolean;
  /** Mode only: mode ids in the order of the values. */
  modes?: string[];
}

export interface VariantItem {
  id: string;
  name: string;
  props: Record<string, string>;
  width: number;
  height: number;
}

export interface VariantSet {
  id: string;
  name: string;
  props: VariantProp[];
  items: VariantItem[];
}

export interface SheetGroup {
  /** "State: Hover, Icon: True", or '' when no properties are left over. */
  heading: string;
  /** cells[row][column] is a variant id, or null where the combination does not exist. */
  cells: Array<Array<string | null>>;
  /** Values this table sets on its copies, by property name. Variant values are not in here: they are in the ids. */
  values?: Record<string, string>;
}

export interface SheetPlan {
  columnProp: string | null;
  rowProp: string | null;
  /** Column labels. One empty label when no property runs across. */
  columns: string[];
  rows: string[];
  groups: SheetGroup[];
  filled: number;
  empty: number;
  /** Variants left out: they repeat an earlier combination (only the first is placed) or lack a property. */
  unplaced: number;
}

export const isVariantProp = (p: VariantProp): boolean => p.kind === undefined || p.kind === 'variant';
export const initialOf = (p: VariantProp): string => (p.initial !== undefined ? p.initial : p.values[0] || '');

/** "Size=Large, State=Hover" into { Size: "Large", State: "Hover" }. */
export function parseVariantName(name: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of name.split(',')) {
    const at = part.indexOf('=');
    if (at === -1) continue;
    const key = part.slice(0, at).trim();
    if (key) out[key] = part.slice(at + 1).trim();
  }
  return out;
}

/** Properties and their values worked out from the variants themselves, for sets Figma will not describe. */
export function propsFromItems(items: ReadonlyArray<VariantItem>): VariantProp[] {
  const props: VariantProp[] = [];
  for (const item of items) {
    for (const name of Object.keys(item.props)) {
      let prop = props.filter((p) => p.name === name)[0];
      if (!prop) {
        prop = { name, values: [] };
        props.push(prop);
      }
      if (prop.values.indexOf(item.props[name]) === -1) prop.values.push(item.props[name]);
    }
  }
  return props;
}

/** A sensible first layout: the property with the most values runs across, the next one runs down. */
export function defaultAxes(props: ReadonlyArray<VariantProp>): { columns: string | null; rows: string | null } {
  const ranked = props.filter(isVariantProp).sort((a, b) => b.values.length - a.values.length);
  return { columns: ranked[0] ? ranked[0].name : null, rows: ranked[1] ? ranked[1].name : null };
}

/** The declared values of a property, plus any value a variant uses that the set did not declare. */
function axisValues(set: VariantSet, propName: string | null): string[] {
  if (propName === null) return [''];
  const prop = set.props.filter((p) => p.name === propName)[0];
  const values = prop ? prop.values.slice() : [];
  for (const item of set.items) {
    const v = item.props[propName];
    if (v !== undefined && values.indexOf(v) === -1) values.push(v);
  }
  return values.length > 0 ? values : [''];
}

const joined = (values: string[]) => values.join('\u0001');

/** Every combination of the values, first property slowest, so groups come out in a stable order. */
function combinations(values: string[][]): string[][] {
  let out: string[][] = [[]];
  for (const list of values) {
    const next: string[][] = [];
    for (const start of out) for (const v of list) next.push(start.concat(v));
    out = next;
  }
  return out;
}

/**
 * Lay the variants out as tables. One property runs across, one runs down, and every combination of the group
 * properties that has at least one variant becomes its own table with a heading. Without a list of groups, all
 * variant properties that are not an axis are groups. Any other property stays at its initial value.
 */
export function planSheet(set: VariantSet, columnProp: string | null, rowProp: string | null, groupProps?: ReadonlyArray<string>): SheetPlan {
  const rowName = rowProp === columnProp ? null : rowProp;
  const columns = axisValues(set, columnProp);
  const rows = axisValues(set, rowName);
  const find = (name: string | null) => set.props.filter((p) => p.name === name)[0];
  const across = find(columnProp);
  const down = find(rowName);
  const free = set.props.filter((p) => p !== across && p !== down);
  const rest = free.filter((p) => (groupProps ? groupProps.indexOf(p.name) !== -1 : isVariantProp(p)));
  const fixed = free.filter((p) => rest.indexOf(p) === -1 && isVariantProp(p));
  const parts = rest.filter(isVariantProp);
  const extras = rest.filter((p) => !isVariantProp(p));
  const partValues = parts.map((p) => axisValues(set, p.name));

  const byKey = new Map<string, { picked: string[]; cells: Array<Array<string | null>> }>();
  let unplaced = 0;
  for (const item of set.items) {
    if (fixed.some((p) => item.props[p.name] !== undefined && item.props[p.name] !== initialOf(p))) continue;
    const picked = parts.map((p) => (item.props[p.name] === undefined ? '' : item.props[p.name]));
    const key = joined(picked);
    let table = byKey.get(key);
    if (!table) {
      table = { picked, cells: rows.map(() => columns.map(() => null)) };
      byKey.set(key, table);
    }
    // An axis that is not a variant property repeats the same variant along it.
    const all = (n: number) => Array.from({ length: n }, (_v, i) => i);
    const cs = columnProp === null || (across && !isVariantProp(across)) ? all(columns.length) : [columns.indexOf(item.props[columnProp])];
    const rs = rowName === null || (down && !isVariantProp(down)) ? all(rows.length) : [rows.indexOf(item.props[rowName])];
    if (cs[0] === -1 || rs[0] === -1 || table.cells[rs[0]][cs[0]] !== null) {
      unplaced++;
      continue;
    }
    for (const r of rs) for (const c of cs) table.cells[r][c] = item.id;
  }

  const ordered: Array<{ picked: string[]; cells: Array<Array<string | null>> }> = [];
  // Only combinations that exist are looked up, so a set with many leftover properties stays quick.
  const rank = (picked: string[]) => picked.map((v, i) => partValues[i].indexOf(v)).map((n) => (n === -1 ? 9999 : n));
  byKey.forEach((table) => ordered.push(table));
  ordered.sort((a, b) => {
    const ra = rank(a.picked);
    const rb = rank(b.picked);
    for (let i = 0; i < ra.length; i++) if (ra[i] !== rb[i]) return ra[i] - rb[i];
    return 0;
  });
  const groups: SheetGroup[] = [];
  let filled = 0;
  for (const table of ordered) {
    for (const chosen of combinations(extras.map((p) => p.values))) {
      const values: Record<string, string> = {};
      extras.forEach((p, i) => {
        values[p.name] = chosen[i];
      });
      const heading = rest.map((p) => `${p.name}: ${isVariantProp(p) ? table.picked[parts.indexOf(p)] : values[p.name]}`).join(', ');
      groups.push(extras.length > 0 ? { heading, cells: table.cells, values } : { heading, cells: table.cells });
      for (const row of table.cells) for (const id of row) if (id !== null) filled++;
    }
  }
  const cells = groups.length * rows.length * columns.length;
  return { columnProp, rowProp: rowName, columns, rows, groups, filled, empty: cells - filled, unplaced };
}

/** What has to be set on the copy in one cell, by property name. Variant properties are left out. */
export function cellValues(set: VariantSet, plan: SheetPlan, group: SheetGroup, row: number, column: number): Record<string, string> {
  const out: Record<string, string> = { ...(group.values || {}) };
  const extra = (name: string | null) => name !== null && set.props.some((p) => p.name === name && !isVariantProp(p));
  if (extra(plan.columnProp)) out[plan.columnProp as string] = plan.columns[column];
  if (extra(plan.rowProp)) out[plan.rowProp as string] = plan.rows[row];
  return out;
}

/** "Large, Disabled, Icon true": the values, with the name of the property where the value alone says nothing. */
export function valuesInWords(props: Record<string, string>): string {
  return Object.keys(props)
    .map((name) => (/^(true|false|yes|no|on|off|\d+)$/i.test(props[name]) ? `${name} ${props[name].toLowerCase()}` : props[name]))
    .join(', ');
}

export interface MissingVariant {
  /** "Size=Large, State=Hover", as Figma writes it. */
  name: string;
  props: Record<string, string>;
  /** The variant that is closest, which a copy starts from. */
  from: string;
  /** What has to change on the copy, in words: "State: Hover". */
  differs: string[];
}

/** Above this many combinations a set is not meant to be complete, and a list of what is missing helps nobody. */
export const MAX_COMBINATIONS = 5000;

/** Every combination of the variant properties without a component, each with the closest one there is. Null when there are too many. */
export function missingVariants(set: VariantSet): MissingVariant[] | null {
  const props = set.props.filter(isVariantProp);
  const values = props.map((p) => axisValues(set, p.name));
  if (props.length === 0 || values.reduce((n, v) => n * v.length, 1) > MAX_COMBINATIONS) return props.length === 0 ? [] : null;
  const have = new Map<string, string>();
  for (const item of set.items) {
    const key = joined(props.map((p) => item.props[p.name]));
    if (!have.has(key)) have.set(key, item.id);
  }
  const out: MissingVariant[] = [];
  for (const wanted of combinations(values)) {
    if (have.has(joined(wanted))) continue;
    let best: VariantItem | null = null;
    let score = -1;
    for (const item of set.items) {
      // Earlier properties, such as size, weigh more: a large hover starts from a large default, not from a small hover.
      let s = 0;
      props.forEach((p, i) => {
        if (item.props[p.name] === wanted[i]) s += props.length * 2 + (props.length - i);
      });
      if (s > score) {
        score = s;
        best = item;
      }
    }
    if (!best) continue;
    const from = best;
    const all: Record<string, string> = {};
    props.forEach((p, i) => {
      all[p.name] = wanted[i];
    });
    out.push({ name: props.map((p, i) => `${p.name}=${wanted[i]}`).join(', '), props: all, from: from.id, differs: props.filter((p, i) => from.props[p.name] !== wanted[i]).map((p) => `${p.name}: ${all[p.name]}`) });
  }
  return out;
}

export interface SheetSizes {
  /** One width per column, shared by every group so the tables line up. */
  columnWidths: number[];
  /** rowHeights[group][row]. */
  rowHeights: number[][];
}

/** Track sizes: each column is as wide as its widest variant plus padding, each row as tall as its tallest. */
export function sheetSizes(plan: SheetPlan, items: ReadonlyArray<VariantItem>, padding: number, minCell = 48): SheetSizes {
  const byId = new Map<string, VariantItem>();
  for (const item of items) byId.set(item.id, item);
  const columnWidths = plan.columns.map(() => 0);
  const rowHeights = plan.groups.map((group) =>
    group.cells.map((row) => {
      let tallest = 0;
      row.forEach((id, c) => {
        const item = id === null ? undefined : byId.get(id);
        if (!item) return;
        tallest = Math.max(tallest, item.height);
        columnWidths[c] = Math.max(columnWidths[c], item.width);
      });
      return Math.max(minCell, Math.ceil(tallest + padding * 2));
    }),
  );
  return { columnWidths: columnWidths.map((w) => Math.max(minCell, Math.ceil(w + padding * 2))), rowHeights };
}

/** "4 columns, 3 rows, 2 tables" for the panel. */
export function sheetSummary(plan: SheetPlan): string {
  const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
  return `${count(plan.columns.length, 'column')}, ${count(plan.rows.length, 'row')}, ${count(plan.groups.length, 'table')}`;
}

export type SheetTheme = 'light' | 'dark';

/** The sheet's own colours, for the canvas and for the panel. */
export const SHEET_COLOURS: Record<SheetTheme, { background: string; text: string; muted: string; cell: string; line: string }> = {
  light: { background: '#FFFFFF', text: '#12181F', muted: '#79818D', cell: '#F5F6F8', line: '#C4CAD3' },
  dark: { background: '#12181F', text: '#F5F6F8', muted: '#8A929E', cell: '#1D252E', line: '#4A525E' },
};

/** The ground of one cell. A copy held in a dark mode is judged on a dark cell, and the other way round. */
export function cellTheme(set: VariantSet, values: Record<string, string>, theme: SheetTheme): SheetTheme {
  const held = set.props
    .filter((p) => p.kind === 'mode' && values[p.name] !== undefined)
    .map((p) => values[p.name])
    .join(' ');
  if (/dark|night/i.test(held)) return 'dark';
  return /light|day/i.test(held) ? 'light' : theme;
}

/** "Save | Cancel | A longer label" into three texts. */
export const textList = (line: string): string[] => line.split('|').map((t) => t.trim()).filter((t, i, all) => t !== '' && all.indexOf(t) === i);

/** What a property does on the sheet. 'off' keeps it at the value it starts with. */
export type Role = 'columns' | 'rows' | 'groups' | 'off';

/** Roles for a set that is new here: the two longest variant properties are the axes, other variants are groups. */
export function defaultRoles(set: VariantSet, setup?: SheetSetup | null): Record<string, Role> {
  const out: Record<string, Role> = {};
  const has = (name: string | null) => name !== null && set.props.some((p) => p.name === name);
  if (setup && (has(setup.columns) || has(setup.rows))) {
    for (const p of set.props) out[p.name] = p.name === setup.columns ? 'columns' : p.name === setup.rows ? 'rows' : (setup.groups ? setup.groups.indexOf(p.name) !== -1 : isVariantProp(p)) ? 'groups' : 'off';
    return out;
  }
  const axes = defaultAxes(set.props);
  // A single component has no variants, so the first thing about it that can change runs across.
  const first = set.props.some(isVariantProp) ? null : set.props.filter((p) => p.values.length > 1)[0] || set.props[0];
  for (const p of set.props) out[p.name] = p.name === axes.columns || p === first ? 'columns' : p.name === axes.rows ? 'rows' : isVariantProp(p) ? 'groups' : 'off';
  return out;
}

/** Give a property another role. An axis holds one property, so whatever had it takes the role that came free. */
export function withRole(set: VariantSet, roles: Record<string, Role>, name: string, role: Role): Record<string, Role> {
  const out = { ...roles, [name]: role };
  if (role !== 'columns' && role !== 'rows') return out;
  for (const p of set.props) {
    if (p.name === name || roles[p.name] !== role) continue;
    const free = roles[name];
    out[p.name] = free === 'columns' || free === 'rows' ? free : isVariantProp(p) ? 'groups' : 'off';
  }
  return out;
}

/** How a sheet was laid out, kept on it so the next run starts from there. */
export interface SheetSetup {
  columns: string | null;
  rows: string | null;
  /** Null when the groups were left to the default. */
  groups: string[] | null;
  texts: Record<string, string[]>;
}

export function parseSetup(text: string): SheetSetup | null {
  if (!text) return null;
  const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
  try {
    const data = JSON.parse(text) as Record<string, unknown>;
    if (data === null || typeof data !== 'object') return null;
    const texts: Record<string, string[]> = {};
    const source = (data.texts || {}) as Record<string, unknown>;
    for (const key of Object.keys(source)) texts[key] = strings(source[key]);
    return { columns: typeof data.columns === 'string' ? data.columns : null, rows: typeof data.rows === 'string' ? data.rows : null, groups: Array.isArray(data.groups) ? strings(data.groups) : null, texts };
  } catch (_e) {
    return null;
  }
}

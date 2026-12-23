// Variants, pure side: decides which variant goes in which cell of the sheet, and how big each track must be.
// Runs in the sandbox too, so it keeps to ES2017.

export interface VariantProp {
  name: string;
  /** In the order the component set lists them. */
  values: string[];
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
  const ranked = props.slice().sort((a, b) => b.values.length - a.values.length);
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

/**
 * Lay the variants out as tables. One property runs across, one runs down, and every combination of the
 * remaining properties that has at least one variant becomes its own table with a heading.
 */
export function planSheet(set: VariantSet, columnProp: string | null, rowProp: string | null): SheetPlan {
  const rowName = rowProp === columnProp ? null : rowProp;
  const columns = axisValues(set, columnProp);
  const rows = axisValues(set, rowName);
  const rest = set.props.filter((p) => p.name !== columnProp && p.name !== rowName);
  const restValues = rest.map((p) => axisValues(set, p.name));

  const groups: SheetGroup[] = [];
  const byKey = new Map<string, SheetGroup>();
  // Walk the leftover properties like an odometer, first property slowest, so groups come out in a stable order.
  const total = restValues.reduce((n, values) => n * values.length, 1);
  const order: string[] = [];
  for (let i = 0; i < total; i++) {
    let n = i;
    const picked: string[] = new Array(rest.length);
    for (let p = rest.length - 1; p >= 0; p--) {
      picked[p] = restValues[p][n % restValues[p].length];
      n = Math.floor(n / restValues[p].length);
    }
    order.push(picked.join('\u0001'));
  }

  let unplaced = 0;
  let filled = 0;
  for (const item of set.items) {
    const picked = rest.map((p) => (item.props[p.name] === undefined ? '' : item.props[p.name]));
    const key = picked.join('\u0001');
    let group = byKey.get(key);
    if (!group) {
      group = { heading: rest.map((p, i) => `${p.name}: ${picked[i]}`).join(', '), cells: rows.map(() => columns.map(() => null)) };
      byKey.set(key, group);
    }
    const c = columnProp === null ? 0 : columns.indexOf(item.props[columnProp]);
    const r = rowName === null ? 0 : rows.indexOf(item.props[rowName]);
    if (c === -1 || r === -1 || group.cells[r][c] !== null) {
      unplaced++;
      continue;
    }
    group.cells[r][c] = item.id;
    filled++;
  }
  for (const key of order) {
    const group = byKey.get(key);
    if (group) groups.push(group);
  }
  // A variant missing one of the leftover properties lands in a group the odometer never visits.
  byKey.forEach((group) => {
    if (groups.indexOf(group) === -1) groups.push(group);
  });
  const cells = groups.length * rows.length * columns.length;
  return { columnProp, rowProp: rowName, columns, rows, groups, filled, empty: cells - filled, unplaced };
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

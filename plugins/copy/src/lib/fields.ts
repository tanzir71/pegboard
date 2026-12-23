// Populate, the thinking part: read pasted data, match it to layer names, and plan which layer gets which value.
// Pure functions. The sandbox only reports the selection and writes the planned text.
import { parseCsv, rowsToRecords } from '@ofp/shared';

/** One text layer that could be filled. */
export interface ScanLayer {
  id: string;
  name: string;
  text: string;
}

/** One selected top-level layer. It takes one row of data. */
export interface ScanTarget {
  id: string;
  name: string;
  x: number;
  y: number;
  /** True when the selected layer is itself a text layer. */
  direct: boolean;
  layers: ScanLayer[];
}

export interface ScanResult {
  targets: ScanTarget[];
  /** Hidden text layers that were left out. */
  hidden: number;
  /** True when the selection was too large and only the first part was read. */
  truncated: boolean;
}

export interface DataSet {
  headers: string[];
  records: Array<Record<string, string>>;
}

/** What a layer name asks for: "#First Name", "{first_name}" and "firstName" all give "firstname". */
export function fieldKey(name: string): string {
  return name
    .trim()
    .replace(/^#+/, '')
    .replace(/^\{+|\}+$/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\u00c0-\uffff]+/g, '');
}

/** True when the layer name was written as a field on purpose: "#name" or "{name}". */
export function isMarked(name: string): boolean {
  const n = name.trim();
  return /^#\S/.test(n) || /^\{[^{}]+\}$/.test(n) || /^\{\{[^{}]+\}\}$/.test(n);
}

function cellText(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) return value.every((v) => v === null || typeof v !== 'object') ? value.map(cellText).join(', ') : JSON.stringify(value);
  return JSON.stringify(value);
}

function flatten(value: unknown, prefix: string, out: Record<string, string>): void {
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    const obj = value as Record<string, unknown>;
    for (const key of Object.keys(obj)) flatten(obj[key], prefix ? `${prefix}.${key}` : key, out);
    return;
  }
  out[prefix || 'value'] = cellText(value);
}

function fromJson(text: string): DataSet {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    throw new Error(`That is not valid JSON. ${err instanceof Error ? err.message : ''}`.trim());
  }
  let list: unknown[] | null = null;
  if (Array.isArray(parsed)) list = parsed;
  else if (parsed !== null && typeof parsed === 'object') {
    // { "data": [ ... ] } and similar wrappers: use the first array of objects.
    const obj = parsed as Record<string, unknown>;
    for (const key of Object.keys(obj)) {
      const v = obj[key];
      if (Array.isArray(v) && v.length > 0 && v[0] !== null && typeof v[0] === 'object') {
        list = v;
        break;
      }
    }
    if (!list) list = [parsed];
  }
  if (!list || list.length === 0) throw new Error('That JSON has no rows. Use an array of objects, one per row.');
  const headers: string[] = [];
  const records = list.map((item) => {
    const rec: Record<string, string> = {};
    flatten(item, '', rec);
    for (const key of Object.keys(rec)) if (headers.indexOf(key) === -1) headers.push(key);
    return rec;
  });
  for (const rec of records) for (const h of headers) if (rec[h] === undefined) rec[h] = '';
  return { headers, records };
}

/** Read pasted or dropped data: JSON when it starts with [ or {, otherwise CSV or TSV with a header row. */
export function parseData(input: string): DataSet {
  const text = input.replace(/^\ufeff/, '').trim();
  if (text === '') throw new Error('Paste some rows first, or drop a CSV, TSV or JSON file.');
  if (text[0] === '[' || text[0] === '{') return fromJson(text);
  const rows = parseCsv(text);
  if (rows.length < 2) throw new Error('Add a header row and at least one row of data.');
  const data = rowsToRecords(rows);
  // Two columns with the same header would overwrite each other: number the later ones.
  const seen: Record<string, number> = {};
  const headers = data.headers.map((h) => {
    seen[h] = (seen[h] || 0) + 1;
    return seen[h] === 1 ? h : `${h} ${seen[h]}`;
  });
  const records = rows.slice(1).map((r) => {
    const rec: Record<string, string> = {};
    headers.forEach((h, i) => (rec[h] = r[i] === undefined ? '' : r[i]));
    return rec;
  });
  return { headers, records };
}

export type Order = 'rows' | 'columns' | 'layers';

/** The order in which selected layers take rows: reading order, column by column, or as selected. */
export function orderTargets(targets: ReadonlyArray<ScanTarget>, order: Order): ScanTarget[] {
  const list = targets.slice();
  if (order === 'rows') list.sort((a, b) => a.y - b.y || a.x - b.x);
  if (order === 'columns') list.sort((a, b) => a.x - b.x || a.y - b.y);
  return list;
}

/** Something a layer can be filled from: a generator or a data column. */
export interface Source {
  id: string;
  label: string;
  /** Field keys that select this source automatically. */
  keys: string[];
}

export interface LayerField {
  key: string;
  /** The layer name as written the first time it was seen. */
  label: string;
  layers: number;
  marked: boolean;
}

/**
 * The distinct fields in the selection that are worth showing: names marked with # or {},
 * and plain names that match a source. Other layer names are counted in `other`.
 */
export function listFields(targets: ReadonlyArray<ScanTarget>, sources: ReadonlyArray<Source>): { fields: LayerField[]; other: number } {
  const known: Record<string, boolean> = {};
  for (const s of sources) for (const k of s.keys) known[k] = true;
  const byKey: Record<string, LayerField> = {};
  const fields: LayerField[] = [];
  let other = 0;
  for (const target of targets) {
    for (const layer of target.layers) {
      const key = fieldKey(layer.name);
      const marked = isMarked(layer.name);
      if (key === '' || (!marked && !known[key])) {
        other++;
        continue;
      }
      let field = byKey[key];
      if (!field) {
        field = { key, label: layer.name.trim(), layers: 0, marked };
        byKey[key] = field;
        fields.push(field);
      }
      field.layers++;
      if (marked && !field.marked) {
        field.marked = true;
        field.label = layer.name.trim();
      }
    }
  }
  return { fields, other };
}

/** Field key to source id, for every field a source claims by name. */
export function autoMap(fields: ReadonlyArray<LayerField>, sources: ReadonlyArray<Source>): Record<string, string> {
  const map: Record<string, string> = {};
  for (const field of fields) {
    const source = sources.filter((s) => s.keys.indexOf(field.key) !== -1)[0];
    if (source) map[field.key] = source.id;
  }
  return map;
}

export interface PlanOptions {
  order: Order;
  /** 1 is the first row. */
  startRow: number;
  /** Field key to source id. A missing or empty entry leaves those layers alone. */
  mapping: Record<string, string>;
  /** Source for selected text layers whose name is not a mapped field. Empty leaves them alone. */
  fallback: string;
}

export interface PlanChange {
  id: string;
  target: string;
  layer: string;
  before: string;
  after: string;
}

export interface Plan {
  changes: PlanChange[];
  /** Selected layers that got a row. */
  filled: number;
  /** Selected layers left over because the data ran out. */
  withoutRow: number;
  /** Selected layers with no text layer that matches a field. */
  withoutField: number;
}

/**
 * Decide the new text for every layer. `rowAt(n)` returns the values of row n keyed by source id, or null past the end.
 * Each selected layer that has something to fill takes the next row.
 */
export function planPopulate(targets: ReadonlyArray<ScanTarget>, rowAt: (index: number) => Record<string, string> | null, options: PlanOptions): Plan {
  const plan: Plan = { changes: [], filled: 0, withoutRow: 0, withoutField: 0 };
  let rowIndex = Math.max(0, Math.floor(options.startRow) - 1);
  for (const target of orderTargets(targets, options.order)) {
    const wanted: Array<{ layer: ScanLayer; source: string }> = [];
    for (const layer of target.layers) {
      const source = options.mapping[fieldKey(layer.name)] || (target.direct ? options.fallback : '');
      if (source) wanted.push({ layer, source });
    }
    if (wanted.length === 0) {
      plan.withoutField++;
      continue;
    }
    const row = rowAt(rowIndex);
    if (!row) {
      plan.withoutRow++;
      continue;
    }
    rowIndex++;
    plan.filled++;
    for (const w of wanted) {
      const after = row[w.source];
      if (after === undefined) continue;
      plan.changes.push({ id: w.layer.id, target: target.name, layer: w.layer.name, before: w.layer.text, after });
    }
  }
  return plan;
}

/** Rows from pasted data, by source id (the header). With `repeat`, the data starts again when it runs out. */
export function dataRows(data: DataSet, repeat: boolean): (index: number) => Record<string, string> | null {
  return (index) => {
    const n = data.records.length;
    if (n === 0) return null;
    if (index < n) return data.records[index];
    return repeat ? data.records[index % n] : null;
  };
}

/** Data columns as sources. A column is picked by any layer whose name matches its header. */
export function dataSources(data: DataSet): Source[] {
  return data.headers.map((h) => ({ id: h, label: h, keys: [fieldKey(h)] }));
}

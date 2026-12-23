// Populate, the thinking part: read data, match its columns to layers, and plan what each layer gets:
// text, a picture, a colour, a component property, or being shown or hidden.
// Pure functions. The sandbox only reports the selection and writes the plan.
import { hexToRgb, parseCsv, rgbToHex, rowsToRecords } from '@ofp/shared';

/** A component property of an instance that a column can set. */
export interface ScanProperty {
  /** The full name Figma uses, such as "Label#12:0". */
  key: string;
  /** The name people see. */
  name: string;
  type: 'VARIANT' | 'TEXT' | 'BOOLEAN';
  value: string;
  /** The values a variant property can take. */
  options?: string[];
}

/** One layer that could be filled. Without a `kind` it is a text layer. */
export interface ScanLayer {
  id: string;
  name: string;
  /** The text of a text layer. Empty for the others. */
  text: string;
  /** shape: takes a picture or a colour. group: can only be shown or hidden. */
  kind?: 'shape' | 'instance' | 'group';
  /** The layer, or something it sits in, is hidden. Only layers with a tag are reported while hidden. */
  hidden?: boolean;
  /** Its solid fill now, as a hex colour. */
  color?: string;
  /** It already shows a picture. */
  picture?: boolean;
  properties?: ScanProperty[];
}

/** One selected top-level layer. It takes one row of data. */
export interface ScanTarget {
  id: string;
  name: string;
  x: number;
  y: number;
  /** True when the selected layer is itself the thing to fill: a text layer or a shape. */
  direct: boolean;
  layers: ScanLayer[];
  /** The row it was filled from last time, and where that row came from. */
  row?: string;
  source?: string;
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

/**
 * The tags in a layer name, as they were written. A name can carry several: "#title #alt" or "{first} {last}".
 * A tag after a plain name counts too: "Photo #image". A number does not, so "Order #2041" has no tag.
 */
export function tagsOf(name: string): string[] {
  const n = name.trim();
  if (/^#\S/.test(n)) return n.split(/\s+(?=#\S)/).filter((part) => fieldKey(part) !== '');
  if (/^(\{[^{}]+\}|\{\{[^{}]+\}\})(\s+(\{[^{}]+\}|\{\{[^{}]+\}\}))*$/.test(n)) return n.match(/\{+[^{}]+\}+/g) || [];
  return (n.match(/\s#[^\s#]+/g) || []).map((tag) => tag.trim()).filter((tag) => !/^#\d+$/.test(tag) && fieldKey(tag) !== '');
}

/** True when the layer name was written as a field on purpose: "#name" or "{name}". */
export function isMarked(name: string): boolean {
  return tagsOf(name).length > 0;
}

/** Every field a layer name asks for: its tags, or the whole name when it has none. */
export function layerKeys(name: string): Array<{ key: string; label: string; marked: boolean }> {
  const tags = tagsOf(name);
  if (tags.length > 0) return tags.map((tag) => ({ key: fieldKey(tag), label: tag, marked: true }));
  const key = fieldKey(name);
  return key === '' ? [] : [{ key, label: name.trim(), marked: false }];
}

/** "First name" as a tag: "#first-name". It has no spaces, so it can follow a layer's name. */
export function tagFor(header: string): string {
  const slug = header
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\u00c0-\uffff]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `#${slug || 'field'}`;
}

/**
 * The layer name with a tag added, or taken away when it is already there.
 * `plain` names are thrown away instead of kept in front, for text layers that are named after their text.
 */
export function toggleTag(name: string, tag: string, plain = false): string {
  const tags = tagsOf(name);
  const has = tags.some((t) => fieldKey(t) === fieldKey(tag));
  const rest = tags.filter((t) => fieldKey(t) !== fieldKey(tag));
  const marks = has ? rest : rest.concat(tag);
  const base = tags.length > 0 ? name.trim().slice(0, name.trim().indexOf(tags[0])).trim() : plain ? '' : name.trim();
  return [base].concat(marks).filter((part) => part !== '').join(' ') || fieldKey(tag);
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
  return tableToData(parseCsv(text));
}

/** Rows with headings, from a spreadsheet or a CSV, as records. */
export function tableToData(rows: string[][]): DataSet {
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

/** Records as rows with headings, the other way round. */
export function dataToTable(data: DataSet): string[][] {
  return [data.headers.slice()].concat(data.records.map((rec) => data.headers.map((h) => rec[h] || '')));
}

// ---- What kind of thing a column holds ----

export type ColumnKind = 'text' | 'visible' | 'color' | 'image';

export interface Column {
  kind: ColumnKind;
  /** The distinct values, when there are few enough to compare with the options of a variant. */
  values?: string[];
}

const YES = ['true', 'yes', 'y', 'on', 'show', 'shown', 'visible'];
const NO = ['false', 'no', 'n', 'off', 'hide', 'hidden'];
const PICTURE_NAME = /\.(png|jpe?g|gif|webp|avif|svg|bmp)(\?.*)?$/i;
const FEW = 60;

/** "yes" and "true" are true, "no" and "false" are false, anything else is neither. 1 and 0 count only where `digits` allows it. */
export function readFlag(value: string, digits = false): boolean | null {
  const v = value.trim().toLowerCase();
  if (YES.indexOf(v) !== -1 || (digits && v === '1')) return true;
  if (NO.indexOf(v) !== -1 || (digits && v === '0')) return false;
  return null;
}

/** "#rrggbb" for a hex colour with or without the hash, or null. A plain number such as 123 is not a colour. */
export function readColor(value: string): string | null {
  const v = value.trim();
  if (v[0] !== '#' && !(v.length === 6 && /[a-f]/i.test(v))) return null;
  const rgb = hexToRgb(v);
  return rgb ? rgbToHex(rgb) : null;
}

export const isPictureName = (value: string): boolean => PICTURE_NAME.test(value.trim());

/** What each column holds, judged by its filled cells. `hasPicture` knows the pictures that came with the data. */
export function columnsOf(data: DataSet, hasPicture: (value: string) => boolean): Record<string, Column> {
  const out: Record<string, Column> = {};
  for (const header of data.headers) {
    const values: string[] = [];
    const seen: Record<string, boolean> = {};
    let filled = 0;
    let flags = 0;
    let colors = 0;
    let pictures = 0;
    for (const rec of data.records) {
      const value = (rec[header] || '').trim();
      if (value === '') continue;
      filled++;
      if (readFlag(value) !== null) flags++;
      else if (readColor(value) !== null) colors++;
      else if (isPictureName(value) || hasPicture(value)) pictures++;
      if (!Object.prototype.hasOwnProperty.call(seen, value) && values.length <= FEW) {
        seen[value] = true;
        values.push(value);
      }
    }
    const kind: ColumnKind = filled === 0 ? 'text' : flags === filled ? 'visible' : colors === filled ? 'color' : pictures * 2 > filled ? 'image' : 'text';
    out[header] = values.length <= FEW ? { kind, values } : { kind };
  }
  return out;
}

// ---- What a layer can take ----

export type Use = 'text' | 'image' | 'color' | 'visible' | 'property';

/** What can be done to a layer, the most likely first. */
export function usesFor(layer: ScanLayer): Use[] {
  if (layer.kind === undefined) return ['text', 'color', 'visible'];
  if (layer.kind === 'shape') return ['image', 'color', 'visible'];
  if (layer.kind === 'group') return ['visible'];
  return (layer.properties && layer.properties.length > 0 ? ['property'] : ([] as Use[])).concat('visible', 'image', 'color') as Use[];
}

export interface Picked {
  use: Use;
  /** The full name of the component property, for `property`. */
  property?: string;
}

/** The property of an instance that this field sets: the one with its name, or the variant whose options are exactly what the column holds. */
export function propertyFor(layer: ScanLayer, key: string, column: Column): ScanProperty | null {
  const list = layer.properties || [];
  const named = list.filter((p) => fieldKey(p.name) === key)[0];
  // Built-in sample data has no list of values: it can write text but never guess a variant.
  if (named) return named.type === 'TEXT' || column.values || column.kind !== 'text' ? named : null;
  const values = column.values;
  if (!values || values.length === 0 || layerKeys(layer.name).every((k) => k.key !== key)) return null;
  const fits = list.filter((p) => p.type === 'VARIANT' && p.options !== undefined && values.every((v) => matchOption(p.options as string[], v) !== null));
  return fits[0] || null;
}

/** The option written like this value, whatever its case and spacing. */
export function matchOption(options: ReadonlyArray<string>, value: string): string | null {
  const key = fieldKey(value);
  return options.filter((o) => o === value.trim())[0] || options.filter((o) => fieldKey(o) === key)[0] || null;
}

/** How a column fills a layer. `wanted` is the person's own choice for this field. Null leaves the layer alone. */
export function pickUse(layer: ScanLayer, key: string, column: Column, wanted?: Use): Picked | null {
  const uses = usesFor(layer);
  if (wanted !== undefined && uses.indexOf(wanted) !== -1) {
    if (wanted !== 'property') return { use: wanted };
    const chosen = propertyFor(layer, key, column) || (layer.properties || []).filter((p) => p.type === 'TEXT')[0] || (layer.properties || [])[0];
    return chosen ? { use: 'property', property: chosen.key } : null;
  }
  const property = propertyFor(layer, key, column);
  if (property) return { use: 'property', property: property.key };
  // A property's own name is only ever about that property.
  if (layerKeys(layer.name).every((k) => k.key !== key)) return null;
  if (column.kind === 'visible') return { use: 'visible' };
  if (layer.kind === undefined) {
    // A label that shows a colour code gets the code. Any other text takes the colour itself.
    if (column.kind === 'color' && readColor(layer.text) === null) return { use: 'color' };
    return { use: 'text' };
  }
  if (column.kind === 'color' && uses.indexOf('color') !== -1) return { use: 'color' };
  if (column.kind === 'image' && uses.indexOf('image') !== -1) return { use: 'image' };
  return null;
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

/** Text layers inside an instance win over the text property of the same name, so one label is not filled twice. */
const isDoubled = (target: ScanTarget, layer: ScanLayer, property: ScanProperty): boolean =>
  property.type === 'TEXT' && target.layers.some((l) => l.kind === undefined && l.id.indexOf(`I${layer.id.replace(/^I/, '')};`) === 0 && layerKeys(l.name).some((k) => k.key === fieldKey(property.name)));

/** The fields of one layer: what its name asks for, then the component properties it has. */
function keysOfLayer(target: ScanTarget, layer: ScanLayer): Array<{ key: string; label: string; marked: boolean }> {
  const keys = layerKeys(layer.name);
  for (const p of layer.properties || []) {
    const key = fieldKey(p.name);
    if (key !== '' && !keys.some((k) => k.key === key) && !isDoubled(target, layer, p)) keys.push({ key, label: p.name, marked: false });
  }
  return keys;
}

/**
 * The distinct fields in the selection that are worth showing: names marked with # or {},
 * and plain names that match a source. Other layer names are counted in `other`.
 * With `columns`, a plain name counts only when that column can fill that kind of layer.
 */
export function listFields(targets: ReadonlyArray<ScanTarget>, sources: ReadonlyArray<Source>, columns?: Record<string, Column>): { fields: LayerField[]; other: number } {
  const known: Record<string, string> = {};
  for (const s of sources) for (const k of s.keys) if (known[k] === undefined) known[k] = s.id;
  const byKey: Record<string, LayerField> = {};
  const fields: LayerField[] = [];
  let other = 0;
  for (const target of targets) {
    for (const layer of target.layers) {
      let shown = false;
      for (const { key, label, marked } of keysOfLayer(target, layer)) {
        if (!marked && (known[key] === undefined || !pickUse(layer, key, (columns && columns[known[key]]) || { kind: 'text' }))) continue;
        shown = true;
        let field = byKey[key];
        if (!field) {
          field = { key, label, layers: 0, marked };
          byKey[key] = field;
          fields.push(field);
        }
        field.layers++;
        if (marked && !field.marked) {
          field.marked = true;
          field.label = label;
        }
      }
      if (!shown && layer.kind === undefined) other++;
    }
  }
  return { fields, other };
}

/** The fields that text alone can fill. Built-in sample data has no pictures, colours or states. */
export function textFields(targets: ReadonlyArray<ScanTarget>, fields: ReadonlyArray<LayerField>): LayerField[] {
  const text: Record<string, boolean> = {};
  for (const target of targets) for (const layer of target.layers) for (const { key } of keysOfLayer(target, layer)) if (!text[key] && pickUse(layer, key, { kind: 'text' })) text[key] = true;
  return fields.filter((f) => text[f.key]);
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
  /** Source for selected shapes whose name is not a mapped field: usually a column of pictures. */
  fallbackShape?: string;
  /** What each source holds. Sources that are not listed hold text. */
  columns?: Record<string, Column>;
  /** Field key to the use the person picked for it. */
  uses?: Record<string, Use>;
  /** The picture a cell names, or null when there is none by that name. */
  picture?: (value: string) => string | null;
  /** The row a selected layer keeps, for a refresh. -1 means its row is gone. Without it, rows are dealt out in order. */
  rowOf?: (target: ScanTarget) => number;
}

export interface PlanChange {
  id: string;
  target: string;
  layer: string;
  before: string;
  after: string;
  /** Left out for text. */
  use?: Use;
  property?: string;
}

/** A cell that could not be used, and why. */
export interface PlanProblem {
  layer: string;
  value: string;
  reason: 'picture' | 'color' | 'flag' | 'option';
}

export interface Plan {
  changes: PlanChange[];
  /** Selected layers that got a row. */
  filled: number;
  /** Selected layers left over because the data ran out, or whose row is no longer in the data. */
  withoutRow: number;
  /** Selected layers with nothing in them that matches a field. */
  withoutField: number;
  problems: PlanProblem[];
  /** Which row each selected layer took. */
  rows: Array<{ id: string; index: number }>;
}

export const SHOWN = 'Shown';
export const HIDDEN = 'Hidden';

/** What one cell does to one layer. Null leaves the layer alone; a string is the reason the cell cannot be used. */
function changeFor(target: ScanTarget, layer: ScanLayer, picked: Picked, value: string, options: PlanOptions): PlanChange | PlanProblem['reason'] | null {
  const base = { id: layer.id, target: target.name, layer: layer.name };
  if (picked.use === 'text') return { ...base, before: layer.text, after: value };
  // An empty cell says nothing about a colour, a picture or a state.
  if (value.trim() === '' && picked.use !== 'property') return null;
  if (picked.use === 'visible') {
    const on = readFlag(value, true);
    return on === null ? 'flag' : { ...base, before: layer.hidden ? HIDDEN : SHOWN, after: on ? SHOWN : HIDDEN, use: 'visible' };
  }
  if (picked.use === 'color') {
    const color = readColor(value);
    return color === null ? 'color' : { ...base, before: layer.color || '', after: color, use: 'color' };
  }
  if (picked.use === 'image') {
    const picture = options.picture ? options.picture(value) : null;
    return picture === null ? 'picture' : { ...base, before: '', after: picture, use: 'image' };
  }
  const property = (layer.properties || []).filter((p) => p.key === picked.property)[0];
  if (!property) return null;
  const made = (after: string): PlanChange => ({ ...base, before: property.value, after, use: 'property', property: property.key });
  if (property.type === 'TEXT') return made(value);
  if (value.trim() === '') return null;
  if (property.type === 'BOOLEAN') {
    const on = readFlag(value, true);
    return on === null ? 'flag' : made(String(on));
  }
  const option = matchOption(property.options || [], value);
  return option === null ? 'option' : made(option);
}

/**
 * Decide what every layer gets. `rowAt(n)` returns the values of row n keyed by source id, or null past the end.
 * Each selected layer that has something to fill takes the next row, or keeps its own when `rowOf` says which.
 */
export function planPopulate(targets: ReadonlyArray<ScanTarget>, rowAt: (index: number) => Record<string, string> | null, options: PlanOptions): Plan {
  const plan: Plan = { changes: [], filled: 0, withoutRow: 0, withoutField: 0, problems: [], rows: [] };
  const columns = options.columns || {};
  const uses = options.uses || {};
  let next = Math.max(0, Math.floor(options.startRow) - 1);
  for (const target of orderTargets(targets, options.order)) {
    const wanted: Array<{ layer: ScanLayer; source: string; picked: Picked }> = [];
    for (const layer of target.layers) {
      const before = wanted.length;
      const used: Record<string, boolean> = {};
      for (const { key } of keysOfLayer(target, layer)) {
        const source = options.mapping[key];
        if (!source) continue;
        const picked = pickUse(layer, key, columns[source] || { kind: 'text' }, uses[key]);
        // Two tags on one layer do two different things. A second one that would do the same is ignored.
        const slot = picked ? `${picked.use} ${picked.property || ''}` : '';
        if (!picked || used[slot]) continue;
        used[slot] = true;
        wanted.push({ layer, source, picked });
      }
      if (wanted.length > before || !target.direct) continue;
      if (layer.kind === undefined && options.fallback) wanted.push({ layer, source: options.fallback, picked: { use: 'text' } });
      if (layer.kind === 'shape' && options.fallbackShape) {
        const kind = (columns[options.fallbackShape] || { kind: 'image' }).kind;
        wanted.push({ layer, source: options.fallbackShape, picked: { use: kind === 'color' ? 'color' : kind === 'visible' ? 'visible' : 'image' } });
      }
    }
    if (wanted.length === 0) {
      plan.withoutField++;
      continue;
    }
    const index = options.rowOf ? options.rowOf(target) : next;
    const row = index < 0 ? null : rowAt(index);
    if (!row) {
      plan.withoutRow++;
      continue;
    }
    if (!options.rowOf) next++;
    plan.filled++;
    plan.rows.push({ id: target.id, index });
    const made: PlanChange[] = [];
    for (const w of wanted) {
      const value = row[w.source];
      if (value === undefined) continue;
      const change = changeFor(target, w.layer, w.picked, value, options);
      if (typeof change === 'string') plan.problems.push({ layer: w.layer.name, value, reason: change });
      else if (change) made.push(change);
    }
    for (const change of made) {
      // A hidden layer is only touched when this row shows it.
      const layer = target.layers.filter((l) => l.id === change.id)[0];
      if (layer.hidden && change.use !== 'visible' && !made.some((c) => c.id === change.id && c.use === 'visible' && c.after === SHOWN)) continue;
      plan.changes.push(change);
    }
  }
  return plan;
}

// ---- Rows that can be found again ----

const KEY_NAMES = ['id', 'key', 'uuid', 'guid', 'sku', 'slug', 'code', 'ref', 'reference', 'handle', 'email', 'url'];

/** The column that tells rows apart: one named like an id, or else the first whose cells are all filled and all different. */
export function keyColumn(data: DataSet): string {
  const unique = (header: string): boolean => {
    const seen: Record<string, boolean> = {};
    for (const rec of data.records) {
      const value = (rec[header] || '').trim();
      if (value === '' || Object.prototype.hasOwnProperty.call(seen, value)) return false;
      seen[value] = true;
    }
    return data.records.length > 0;
  };
  const good = data.headers.filter(unique);
  return good.filter((h) => KEY_NAMES.indexOf(fieldKey(h)) !== -1)[0] || good[0] || '';
}

/** One key per row. `ids` are the ids a service gives its records. Without a key column, a row goes by its number. */
export function rowKeys(data: DataSet, column: string, ids?: ReadonlyArray<string>): string[] {
  return data.records.map((rec, i) => (ids && ids[i] ? ids[i] : column !== '' && (rec[column] || '').trim() !== '' ? rec[column].trim() : `row ${i + 1}`));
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

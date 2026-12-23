// Turns component names into a component set: "Button/Primary/Small" becomes Type=Primary, Size=Small.

export interface VariantPart {
  id: string;
  name: string;
}

export interface VariantRow {
  id: string;
  from: string;
  /** One value per property. */
  values: string[];
}

export interface VariantPlan {
  /** What the set is called. */
  set: string;
  properties: string[];
  rows: VariantRow[];
}

const KNOWN: ReadonlyArray<{ name: string; test: RegExp }> = [
  { name: 'Size', test: /^(xx?s|xs|s|sm|small|m|md|medium|default size|l|lg|large|xl|2?xl|xxl|[1-9]xl|tiny|huge|\d+(px)?|\d+×\d+)$/i },
  { name: 'State', test: /^(default|rest|idle|normal|enabled|hover(ed)?|press(ed)?|active|focus(ed)?|disabled|loading|error|success|warning|selected|checked|unchecked|visited|filled|empty|open|closed)$/i },
  { name: 'Theme', test: /^(light|dark)$/i },
  { name: 'Device', test: /^(desktop|tablet|mobile|phone|web|ios|android)$/i },
  { name: 'Selected', test: /^(on|off|true|false|yes|no)$/i },
  { name: 'Type', test: /^(primary|secondary|tertiary|ghost|outline(d)?|solid|link|danger|destructive|subtle|text|plain|brand|neutral)$/i },
  { name: 'Position', test: /^(top|right|bottom|left|start|end|center|middle|first|last)$/i },
];

const clean = (s: string): string => s.replace(/\s+/g, ' ').trim();

/** What a list of values is probably about. */
export function guessProperty(values: ReadonlyArray<string>, taken: ReadonlyArray<string>): string {
  for (const known of KNOWN) {
    if (taken.indexOf(known.name) !== -1) continue;
    const hits = values.filter((v) => known.test.test(v)).length;
    if (hits > 0 && hits >= values.length * 0.6) return known.name;
  }
  if (taken.indexOf('Type') === -1) return 'Type';
  let n = 2;
  while (taken.indexOf(`Property ${n}`) !== -1) n++;
  return `Property ${n}`;
}

/** "Size=Small, State=Hover" as a list, or null when the name is not written that way. */
function pairsOf(name: string): Array<[string, string]> | null {
  const parts = name.split(',');
  const out: Array<[string, string]> = [];
  for (const part of parts) {
    const at = part.indexOf('=');
    if (at <= 0) return null;
    out.push([clean(part.slice(0, at)), clean(part.slice(at + 1))]);
  }
  return out;
}

/** Read the properties out of the names. Names that say less than others get "Default" for what they leave out. */
export function planVariants(parts: ReadonlyArray<VariantPart>): VariantPlan {
  const plan: VariantPlan = { set: 'Component', properties: [], rows: [] };
  if (parts.length === 0) return plan;

  // "Button/Size=Small" names the set before the values.
  const heads = parts.map((p) => {
    const at = p.name.lastIndexOf('/', p.name.indexOf('=') === -1 ? 0 : p.name.indexOf('='));
    return at > 0 ? { head: clean(p.name.slice(0, at)), tail: p.name.slice(at + 1) } : { head: '', tail: p.name };
  });
  const written = heads.map((h) => pairsOf(h.tail));
  if (written.every((w) => w !== null)) {
    for (const list of written) for (const [name] of list || []) if (plan.properties.indexOf(name) === -1) plan.properties.push(name);
    if (heads[0].head !== '') plan.set = heads[0].head;
    plan.rows = parts.map((p, i) => {
      const values = written[i] || [];
      return { id: p.id, from: p.name, values: plan.properties.map((name) => (values.filter((v) => v[0] === name)[0] || ['', 'Default'])[1] || 'Default') };
    });
    return plan;
  }

  const paths = parts.map((p) => p.name.split('/').map(clean).filter((s) => s !== ''));
  let shared = 0;
  const shortest = Math.min(...paths.map((p) => p.length));
  while (shared < shortest && paths.every((p) => p[shared] === paths[0][shared])) shared++;
  // Names without a shared start still belong together when they were picked together.
  plan.set = shared > 0 ? paths[0].slice(0, shared).join(' / ') : clean(paths[0][0] || 'Component');
  const rest = paths.map((p) => p.slice(shared));
  const columns = Math.max(1, ...rest.map((r) => r.length));
  for (let c = 0; c < columns; c++) {
    const values = rest.map((r) => r[c]).filter((v): v is string => !!v);
    plan.properties.push(guessProperty(values, plan.properties));
  }
  plan.rows = parts.map((p, i) => ({ id: p.id, from: p.name, values: plan.properties.map((_name, c) => rest[i][c] || 'Default') }));
  return plan;
}

/** Rows whose combination of values another row already has. Figma shows such a set as broken. */
export function conflicts(rows: ReadonlyArray<VariantRow>): Set<string> {
  const seen: Record<string, string> = {};
  const out = new Set<string>();
  for (const row of rows) {
    const key = JSON.stringify(row.values.map((v) => v.toLowerCase()));
    if (seen[key] !== undefined) {
      out.add(row.id);
      out.add(seen[key]);
    } else seen[key] = row.id;
  }
  return out;
}

const legal = (s: string): string => clean(s.replace(/[=,/]/g, ' ')) || 'Default';

/** The name Figma reads a variant's values from. */
export function variantName(properties: ReadonlyArray<string>, values: ReadonlyArray<string>): string {
  return properties.map((name, i) => `${legal(name)}=${legal(values[i])}`).join(', ');
}

/** Group loose components that share the first part of their name, as candidates for a set. */
export function variantGroups(parts: ReadonlyArray<VariantPart>): Array<{ name: string; parts: VariantPart[] }> {
  const groups: Record<string, VariantPart[]> = {};
  const order: string[] = [];
  for (const part of parts) {
    const slash = part.name.indexOf('/');
    const head = slash > 0 ? clean(part.name.slice(0, slash)) : part.name.indexOf('=') > 0 ? '' : clean(part.name);
    if (!groups[head]) {
      groups[head] = [];
      order.push(head);
    }
    groups[head].push(part);
  }
  return order.filter((name) => groups[name].length > 1).map((name) => ({ name: name || 'Variants', parts: groups[name] }));
}

export interface GridItem {
  id: string;
  values: ReadonlyArray<string>;
  w: number;
  h: number;
}

/** Put variants in a table: one column per value of the last property, one row per combination of the others. */
export function variantGrid(items: ReadonlyArray<GridItem>, gap = 24, padding = 24): { places: Record<string, { x: number; y: number }>; w: number; h: number } {
  const columns: string[] = [];
  const rows: string[] = [];
  const at = items.map((item) => {
    const single = item.values.length < 2;
    const column = item.values[item.values.length - 1] || '';
    const row = single ? '' : JSON.stringify(item.values.slice(0, -1));
    if (columns.indexOf(column) === -1) columns.push(column);
    if (rows.indexOf(row) === -1) rows.push(row);
    return { c: columns.indexOf(column), r: rows.indexOf(row) };
  });
  const widths = columns.map((_c, i) => Math.max(0, ...items.filter((_item, k) => at[k].c === i).map((item) => item.w)));
  const heights = rows.map((_r, i) => Math.max(0, ...items.filter((_item, k) => at[k].r === i).map((item) => item.h)));
  const start = (sizes: number[], i: number) => sizes.slice(0, i).reduce((n, s) => n + s + gap, padding);
  const places: Record<string, { x: number; y: number }> = {};
  items.forEach((item, i) => {
    places[item.id] = { x: start(widths, at[i].c), y: start(heights, at[i].r) };
  });
  return { places, w: start(widths, columns.length) - gap + padding, h: start(heights, rows.length) - gap + padding };
}

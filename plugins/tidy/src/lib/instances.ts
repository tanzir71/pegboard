// Instances: tallying which components a page uses. The sandbox reports one record per instance; the rest is pure.
import { naturalCompare } from './order';

/** One instance on the page, as the sandbox found it. */
export interface InstanceUse {
  /** Main component id, or MISSING_ID when Figma cannot say which component it is. */
  componentId: string;
  /** Component set name for a variant, otherwise the component name. */
  name: string;
  /** The variant's own name ("Size=Large, State=Hover"), or '' for a plain component. */
  variant: string;
  /** True when the main component lives in this file. */
  local: boolean;
  /** True when the main component was deleted or cannot be found. */
  missing: boolean;
  /** True when the instance sits inside another instance, where it cannot be detached or restructured. */
  nested: boolean;
}

export const MISSING_ID = 'missing';

export interface UsageRow {
  id: string;
  name: string;
  variant: string;
  local: boolean;
  missing: boolean;
  /** Instances that can be changed. */
  count: number;
  /** Instances inside other instances. Counted and selectable, never changed. */
  nested: number;
}

export interface UsageTotals {
  components: number;
  instances: number;
  nested: number;
  missing: number;
  library: number;
}

/** "Size=Large, State=Hover" -> "Large, Hover". A name without properties comes back unchanged. */
export function variantLabel(variant: string): string {
  if (variant.indexOf('=') === -1) return variant;
  return variant
    .split(',')
    .map((part) => {
      const eq = part.indexOf('=');
      return (eq === -1 ? part : part.slice(eq + 1)).replace(/^\s+|\s+$/g, '');
    })
    .filter(Boolean)
    .join(', ');
}

/** "Button · Large, Hover" or just "Button". */
export function usageLabel(row: Pick<UsageRow, 'name' | 'variant'>): string {
  const variant = variantLabel(row.variant);
  return variant ? `${row.name} · ${variant}` : row.name;
}

/** Missing components first (they need attention), then the most used, then by name. */
export function sortUsage(rows: ReadonlyArray<UsageRow>): UsageRow[] {
  return rows.slice().sort((a, b) => {
    if (a.missing !== b.missing) return a.missing ? -1 : 1;
    const total = b.count + b.nested - (a.count + a.nested);
    if (total !== 0) return total;
    return naturalCompare(a.name, b.name) || naturalCompare(a.variant, b.variant);
  });
}

/** Group instances by main component and count them. */
export function tallyUsage(uses: ReadonlyArray<InstanceUse>): UsageRow[] {
  const byId: Record<string, UsageRow> = {};
  const rows: UsageRow[] = [];
  for (const use of uses) {
    let row = byId[use.componentId];
    if (!row) {
      row = { id: use.componentId, name: use.name, variant: use.variant, local: use.local, missing: use.missing, count: 0, nested: 0 };
      byId[use.componentId] = row;
      rows.push(row);
    }
    if (use.nested) row.nested++;
    else row.count++;
  }
  return sortUsage(rows);
}

export function usageTotals(rows: ReadonlyArray<UsageRow>): UsageTotals {
  const totals: UsageTotals = { components: rows.length, instances: 0, nested: 0, missing: 0, library: 0 };
  for (const row of rows) {
    totals.instances += row.count;
    totals.nested += row.nested;
    if (row.missing) totals.missing++;
    else if (!row.local) totals.library++;
  }
  return totals;
}

/** Rows whose name or variant contains every word of the query, in any order and case. */
export function filterUsage(rows: ReadonlyArray<UsageRow>, query: string): UsageRow[] {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return rows.slice();
  return rows.filter((row) => {
    const text = `${row.name} ${row.variant}`.toLowerCase();
    return terms.every((term) => text.indexOf(term) !== -1);
  });
}

/** Where a component comes from, in one word for the row. */
export function sourceLabel(row: Pick<UsageRow, 'local' | 'missing'>): string {
  if (row.missing) return 'Missing';
  return row.local ? 'Local' : 'Library';
}

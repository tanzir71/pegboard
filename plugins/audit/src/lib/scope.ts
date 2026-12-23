// What a scan covers, and how the panels word it. Shared by every tool of the suite.
import { pluralize } from '@ofp/shared';

/**
 * What the UI asks a scan to cover:
 * 'auto' is the selection, or the whole page when nothing is selected;
 * 'page' is the whole page whatever is selected;
 * a list of ids repeats an earlier selection scan after a row click has moved the selection.
 */
export type ScopeArg = 'auto' | 'page' | string[];

/** What a scan actually covered. */
export interface ScopeInfo {
  kind: 'selection' | 'page';
  /** Root layer ids for a selection scan. Empty for a page scan. */
  ids: string[];
  /** "Page", the single layer's name, or "3 layers". */
  label: string;
}

export function scopeLabel(kind: 'selection' | 'page', names: ReadonlyArray<string>): string {
  if (kind === 'page') return 'Page';
  return names.length === 1 ? names[0] : pluralize(names.length, 'layer');
}

/** The scope to ask for when the person presses the scan button again. */
export function nextScope(last: ScopeInfo | null, selectionMoved: boolean): ScopeArg {
  if (!last || selectionMoved) return 'auto';
  return last.kind === 'page' ? 'page' : last.ids.slice();
}

/** Footer readout: "Page · 412 layers". */
export function scopeMeta(scope: ScopeInfo, count: number, noun: string, plural?: string): string {
  return `${scope.label} · ${pluralize(count, noun, plural)}`;
}

/** The scan button says what it will cover once the person has picked something else. */
export function scanLabel(selectionMoved: boolean, selectedCount: number): string {
  if (!selectionMoved) return 'Rescan';
  return selectedCount > 0 ? 'Scan selection' : 'Scan page';
}

/** 1204 -> "1,204". Locale-free so tests and every machine agree. */
export function thousands(n: number): string {
  return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

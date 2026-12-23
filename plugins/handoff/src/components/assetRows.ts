// One row per layer for the asset list: what it exports, and what is wrong with it in a word or two. Pure.
import { constraintLabel, type AssetIssue, type AssetIssueKind, type AssetItem } from '../lib/assets';

export interface AssetProblem {
  kind: AssetIssueKind;
  /** For a badge. */
  label: string;
  /** For the line under the name. */
  detail: string;
}

export interface AssetRow {
  item: AssetItem;
  problems: AssetProblem[];
}

const LABELS: Record<AssetIssueKind, string> = { duplicate: 'Same file name', unsafe: 'Unsafe name', no2x: 'No 2x' };

/** "PNG 1x, 2x · SVG": the sizes of each format together. */
export function formatsLabel(item: AssetItem): string {
  const sizes = new Map<string, string[]>();
  for (const s of item.settings) {
    const list = sizes.get(s.format) || [];
    const size = constraintLabel(s);
    if (size) list.push(size);
    sizes.set(s.format, list);
  }
  return Array.from(sizes.entries())
    .map(([format, list]) => (list.length > 0 ? `${format} ${list.join(', ')}` : format))
    .join(' · ');
}

/** The layers in file order, each with its own problems, worst first. */
export function assetRows(items: ReadonlyArray<AssetItem>, issues: ReadonlyArray<AssetIssue>): AssetRow[] {
  const byId = new Map<string, AssetProblem[]>();
  for (const issue of issues) {
    for (const id of issue.ids) {
      const list = byId.get(id) || [];
      // Two settings that clash in the same layer are one problem to the person fixing it.
      if (!list.some((p) => p.kind === issue.kind)) list.push({ kind: issue.kind, label: LABELS[issue.kind], detail: issue.detail });
      byId.set(id, list);
    }
  }
  return items.map((item) => ({ item, problems: byId.get(item.id) || [] }));
}

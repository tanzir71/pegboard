// Lint rules that need no Figma: the rule list, default-name patterns, fractional values and the summaries.
import { num } from '@ofp/shared';
import type { ScopeInfo } from './scope';

export type RuleId = 'unboundPaint' | 'noTextStyle' | 'defaultName' | 'hidden' | 'missingFont' | 'emptyContainer' | 'fractional' | 'lowOpacity';
export type RuleGroup = 'colour' | 'type' | 'layers' | 'layout';
export type RuleKind = 'error' | 'warn' | 'info';

export interface RuleDef {
  id: RuleId;
  title: string;
  hint: string;
  group: RuleGroup;
  kind: RuleKind;
}

export const RULES: ReadonlyArray<RuleDef> = [
  { id: 'unboundPaint', title: 'Colour outside the system', hint: 'A fill or stroke with no style and no variable.', group: 'colour', kind: 'error' },
  { id: 'noTextStyle', title: 'Text with no text style', hint: 'Type set by hand instead of from a text style.', group: 'type', kind: 'error' },
  { id: 'defaultName', title: 'Default layer names', hint: 'Frame 12, Rectangle 3, Group 5 and the like.', group: 'layers', kind: 'info' },
  { id: 'hidden', title: 'Hidden layers', hint: 'Switched off but still in the file. Their contents are not checked.', group: 'layers', kind: 'info' },
  { id: 'missingFont', title: 'Missing fonts', hint: 'Text in a font this machine does not have.', group: 'type', kind: 'error' },
  { id: 'emptyContainer', title: 'Empty frames and groups', hint: 'No children and nothing painted.', group: 'layers', kind: 'warn' },
  { id: 'fractional', title: 'Fractional position or size', hint: 'Values such as 12.5 or 100.33 on layers that set them directly.', group: 'layout', kind: 'warn' },
  { id: 'lowOpacity', title: 'Nearly invisible layers', hint: 'Opacity under 10% on a layer that is still switched on.', group: 'layers', kind: 'warn' },
];

export type RuleSwitches = Record<RuleId, boolean>;
export type RuleCounts = Record<RuleId, number>;

export const DEFAULT_SWITCHES: RuleSwitches = {
  unboundPaint: true,
  noTextStyle: true,
  defaultName: true,
  hidden: true,
  missingFont: true,
  emptyContainer: true,
  fractional: true,
  lowOpacity: true,
};

export function emptyCounts(): RuleCounts {
  return { unboundPaint: 0, noTextStyle: 0, defaultName: 0, hidden: 0, missingFont: 0, emptyContainer: 0, fractional: 0, lowOpacity: 0 };
}

/** Stored switches may come from an older version: keep what is a boolean, default the rest to on. */
export function mergeSwitches(stored: unknown): RuleSwitches {
  const out: RuleSwitches = { ...DEFAULT_SWITCHES };
  if (stored && typeof stored === 'object') {
    const bag = stored as Record<string, unknown>;
    for (const rule of RULES) if (typeof bag[rule.id] === 'boolean') out[rule.id] = bag[rule.id] as boolean;
  }
  return out;
}

export interface Finding {
  rule: RuleId;
  id: string;
  name: string;
  /** Layer path from the page down. */
  path: string;
  /** What exactly is wrong: "Fill #1A1A1A", "X 12.5 · W 100.33". May be empty. */
  detail: string;
}

export interface LintResult {
  scope: ScopeInfo;
  /** Layers checked. */
  layers: number;
  /** At most ROW_CAP findings per rule. `counts` holds the full totals. */
  findings: Finding[];
  counts: RuleCounts;
  /** Fill and stroke slots that carry a colour, split by whether a style or variable sets it. */
  paints: { bound: number; unbound: number };
  /** Layers inside instances are not checked. */
  skipped: { instances: number; layers: number };
}

/** How many rows one rule sends to the panel. The count keeps going past it. */
export const ROW_CAP = 200;

// ---------- Default names ----------

// Names Figma gives a new layer. The numbered form is always a default.
const NUMBERED = 'frame|group|rectangle|ellipse|line|arrow|polygon|star|vector|component|section|slice|image|union|subtract|intersect|exclude';
// Without a number these are still defaults (boolean results, the first pen path) or carry no meaning.
// "Line", "Star", "Arrow", "Image" and "Section" alone can be real names, so they are left out.
const BARE = 'frame|group|rectangle|ellipse|polygon|vector|union|subtract|intersect|exclude|mask group';
const NUMBERED_RE = new RegExp(`^(?:${NUMBERED}) \\d+$`, 'i');
const BARE_RE = new RegExp(`^(?:${BARE})$`, 'i');

export function isDefaultName(name: string): boolean {
  const n = name.trim();
  return NUMBERED_RE.test(n) || BARE_RE.test(n);
}

// ---------- Fractional values ----------

/** Figma shows two decimals. Anything closer to a whole number than this reads as whole. */
export const WHOLE_TOLERANCE = 0.005;

export function isFractional(value: number): boolean {
  return Math.abs(value - Math.round(value)) >= WHOLE_TOLERANCE;
}

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type BoxKey = keyof Box;

/** Which values the layer sets itself. Auto layout positions, hugging and filling sizes are computed, so they are not the layer's fault. */
export interface BoxChecks {
  position: boolean;
  width: boolean;
  height: boolean;
}

const KEYS: ReadonlyArray<BoxKey> = ['x', 'y', 'width', 'height'];

function checked(key: BoxKey, checks: BoxChecks): boolean {
  if (key === 'width') return checks.width;
  if (key === 'height') return checks.height;
  return checks.position;
}

export function fractionalKeys(box: Box, checks: BoxChecks): BoxKey[] {
  return KEYS.filter((key) => checked(key, checks) && isFractional(box[key]));
}

/** The box with every checked fractional value rounded. A size never rounds down to nothing. */
export function roundBox(box: Box, checks: BoxChecks): Box {
  const out: Box = { x: box.x, y: box.y, width: box.width, height: box.height };
  for (const key of fractionalKeys(box, checks)) {
    const rounded = Math.round(box[key]);
    out[key] = key === 'width' || key === 'height' ? Math.max(1, rounded) : rounded;
  }
  return out;
}

const KEY_LABEL: Record<BoxKey, string> = { x: 'X', y: 'Y', width: 'W', height: 'H' };

/** "X 12.5 · W 100.33" */
export function fractionalDetail(box: Box, keys: ReadonlyArray<BoxKey>): string {
  return keys.map((key) => `${KEY_LABEL[key]} ${num(box[key], 2)}`).join(' · ');
}

// ---------- Summaries ----------

export function totalIssues(counts: RuleCounts, switches: RuleSwitches): number {
  let total = 0;
  for (const rule of RULES) if (switches[rule.id]) total += counts[rule.id];
  return total;
}

/** Share of colour slots set by a style or variable, as a whole percent rounded down. Null when there is no colour to judge. */
export function boundShare(paints: { bound: number; unbound: number }): number | null {
  const all = paints.bound + paints.unbound;
  if (all === 0) return null;
  return Math.floor((paints.bound / all) * 100);
}

export interface FindingGroup {
  rule: RuleDef;
  /** Full count for the rule. */
  count: number;
  /** The rows that were sent, at most ROW_CAP. */
  rows: Finding[];
}

/** Findings grouped by rule, in rule order, for one tab. Rules that are off or clean are left out. */
export function groupFindings(result: Pick<LintResult, 'findings' | 'counts'>, switches: RuleSwitches, group: RuleGroup | 'all'): FindingGroup[] {
  const out: FindingGroup[] = [];
  for (const rule of RULES) {
    if (!switches[rule.id] || result.counts[rule.id] === 0) continue;
    if (group !== 'all' && rule.group !== group) continue;
    out.push({ rule, count: result.counts[rule.id], rows: result.findings.filter((f) => f.rule === rule.id) });
  }
  return out;
}

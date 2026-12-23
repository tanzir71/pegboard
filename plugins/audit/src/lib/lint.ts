// Lint rules that need no Figma: the rule list, default-name patterns, fractional values and the summaries.
import { num } from '@ofp/shared';
import type { ScopeInfo } from './scope';

export type RuleId =
  | 'unboundPaint'
  | 'effects'
  | 'noTextStyle'
  | 'textValues'
  | 'missingFont'
  | 'padding'
  | 'gap'
  | 'radius'
  | 'strokeWidth'
  | 'size'
  | 'opacity'
  | 'fractional'
  | 'detached'
  | 'emptyContainer'
  | 'hidden'
  | 'defaultName'
  | 'lowOpacity';
export type RuleGroup = 'colour' | 'type' | 'layout' | 'layers';
export type RuleKind = 'error' | 'warn' | 'info';

export interface RuleDef {
  id: RuleId;
  /** For a chip: short enough that the filters fit on two or three lines. */
  short: string;
  title: string;
  hint: string;
  group: RuleGroup;
  kind: RuleKind;
  /** Off until someone switches it on. */
  off?: boolean;
}

export const RULES: ReadonlyArray<RuleDef> = [
  { id: 'unboundPaint', short: 'Colour', title: 'Colour outside the system', hint: 'A fill or stroke with no style and no variable.', group: 'colour', kind: 'error' },
  { id: 'effects', short: 'Effects', title: 'Effects set by hand', hint: 'Shadows and blurs with no effect style and no variable.', group: 'colour', kind: 'warn' },
  { id: 'opacity', short: 'Opacity', title: 'Opacity off the scale', hint: 'Layer opacity between 10% and 100% that no variable sets.', group: 'colour', kind: 'warn' },
  { id: 'noTextStyle', short: 'Text style', title: 'Text with no text style', hint: 'Type set by hand instead of from a text style.', group: 'type', kind: 'error' },
  { id: 'textValues', short: 'Type values', title: 'Type values off the scale', hint: 'Size, line height or letter spacing set by hand on text with no style.', group: 'type', kind: 'warn' },
  { id: 'missingFont', short: 'Fonts', title: 'Missing fonts', hint: 'Text in a font this machine does not have.', group: 'type', kind: 'error' },
  { id: 'padding', short: 'Padding', title: 'Padding off the scale', hint: 'Auto layout padding that no variable sets.', group: 'layout', kind: 'warn' },
  { id: 'gap', short: 'Gap', title: 'Gap off the scale', hint: 'Space between items, rows and columns that no variable sets.', group: 'layout', kind: 'warn' },
  { id: 'radius', short: 'Radius', title: 'Corner radius off the scale', hint: 'Rounded corners that no variable sets. Full pills are left alone.', group: 'layout', kind: 'warn' },
  { id: 'strokeWidth', short: 'Stroke width', title: 'Stroke width off the scale', hint: 'The width of a visible stroke that no variable sets.', group: 'layout', kind: 'warn' },
  { id: 'size', short: 'Size', title: 'Fixed size off the scale', hint: 'Fixed widths and heights inside a frame. Off to begin with: most files have many.', group: 'layout', kind: 'info', off: true },
  { id: 'fractional', short: 'Fractional', title: 'Off whole pixels', hint: 'Positions and sizes such as 12.5 or 100.33 on layers that set them directly.', group: 'layout', kind: 'warn' },
  { id: 'detached', short: 'Detached', title: 'Detached instances', hint: 'Frames that used to be an instance and no longer follow the component.', group: 'layers', kind: 'error' },
  { id: 'emptyContainer', short: 'Empty', title: 'Empty frames and groups', hint: 'No children and nothing painted.', group: 'layers', kind: 'warn' },
  { id: 'lowOpacity', short: 'Faint', title: 'Nearly invisible layers', hint: 'Opacity under 10% on a layer that is still switched on.', group: 'layers', kind: 'warn' },
  { id: 'hidden', short: 'Hidden', title: 'Hidden layers', hint: 'Switched off but still in the file. Their contents are not checked.', group: 'layers', kind: 'info' },
  { id: 'defaultName', short: 'Names', title: 'Default layer names', hint: 'Frame 12, Rectangle 3, Group 5 and the like.', group: 'layers', kind: 'info' },
];

export const GROUP_TEXT: Record<RuleGroup, string> = { colour: 'Colour', type: 'Type', layout: 'Layout', layers: 'Layers' };

export type RuleSwitches = Record<RuleId, boolean>;
export type RuleCounts = Record<RuleId, number>;

function perRule<T>(value: (rule: RuleDef) => T): Record<RuleId, T> {
  const out = {} as Record<RuleId, T>;
  for (const rule of RULES) out[rule.id] = value(rule);
  return out;
}

export const DEFAULT_SWITCHES: RuleSwitches = perRule((rule) => !rule.off);

export function emptyCounts(): RuleCounts {
  return perRule(() => 0);
}

/** Stored switches may come from an older version: keep what is a boolean, and give the rest their starting value. */
export function mergeSwitches(stored: unknown): RuleSwitches {
  const out: RuleSwitches = { ...DEFAULT_SWITCHES };
  if (stored && typeof stored === 'object') {
    const bag = stored as Record<string, unknown>;
    for (const rule of RULES) if (typeof bag[rule.id] === 'boolean') out[rule.id] = bag[rule.id] as boolean;
  }
  return out;
}

/** What a one-click fix does. */
export interface FindingFix {
  /** The variable, style or number that takes over: "space/4", "Body", "16". */
  to: string;
  /** What that comes to, when `to` is a name: "16", "#0D99FF". */
  value: string;
  kind: 'variable' | 'style' | 'scale' | 'round';
  /** Nothing visible changes: the new value is the old one. */
  exact: boolean;
  /** The colour it would become. */
  hex?: string;
}

export interface Finding {
  rule: RuleId;
  id: string;
  name: string;
  /** Layer path from the page down. */
  path: string;
  /** What exactly is wrong: "Fill #1A1A1A", "X 12.5 · W 100.33". May be empty. */
  detail: string;
  /** The raw number, for the tile at the start of the row. */
  value?: string;
  fix?: FindingFix;
  /** Findings with the same key have the same problem and take the same fix. */
  like?: string;
}

/** One row per rule, layer and value. A layer can break one rule twice, with a fill and a stroke. */
export const findingKey = (f: Pick<Finding, 'rule' | 'id' | 'like' | 'detail'>): string => `${f.rule}:${f.id}:${f.like || f.detail}`;

export interface LintResult {
  scope: ScopeInfo;
  /** Layers checked. */
  layers: number;
  /** At most ROW_CAP findings per rule. `counts` holds the full totals. */
  findings: Finding[];
  counts: RuleCounts;
  /** Per rule, how many findings have a fix that changes nothing visible, or rounds by less than a pixel. */
  safe?: RuleCounts;
  /** How many findings share a `like` key, for keys that more than one finding has. */
  likes?: Record<string, number>;
  /** Findings the person asked not to see again, at most ROW_CAP, and how many there are. */
  ignored?: Finding[];
  ignoredCount?: number;
  /** What the layers were held against. */
  system?: { colours: number; numbers: number; styles: number; notes: string[] };
  /** Fill and stroke slots that carry a colour, split by whether a style or variable sets it. */
  paints: { bound: number; unbound: number };
  /** Layers inside instances are not checked. */
  skipped: { instances: number; layers: number };
}

/** A fix that is safe to do for many layers at once without looking at each. */
export const isSafe = (f: Pick<Finding, 'fix'>): boolean => !!f.fix && (f.fix.exact || f.fix.kind === 'round');

// ---------- Ignored rules ----------

/** Plugin data on a layer: the rules it is not to be reported for. */
export const IGNORE_KEY = 'pegboard.lintIgnore';

/** The rules ignored on a layer, as its plugin data stores them. Anything unreadable means none. */
export function parseIgnored(raw: string): RuleId[] {
  if (!raw) return [];
  try {
    const data = JSON.parse(raw) as unknown;
    return Array.isArray(data) ? RULES.map((r) => r.id).filter((id) => data.indexOf(id) !== -1) : [];
  } catch (_e) {
    return [];
  }
}

/** The stored text after one rule is ignored or checked again. Empty when nothing is ignored, so the layer carries no leftovers. */
export function withIgnored(raw: string, rule: RuleId, on: boolean): string {
  const rest = parseIgnored(raw).filter((id) => id !== rule);
  if (on) rest.push(rule);
  return rest.length > 0 ? JSON.stringify(rest) : '';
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

/**
 * Values of several sides or corners, grouped: [["Left", 16], ["Right", 16], ["Top", 12]] -> "Left and right" 16, "Top" 12.
 * All `total` of them alike come back with an empty label, for the caller to name.
 */
export function groupSides<T extends string>(sides: ReadonlyArray<{ field: T; label: string; value: number }>, total: number): Array<{ fields: T[]; label: string; value: number }> {
  const out: Array<{ fields: T[]; label: string; value: number; parts: string[] }> = [];
  for (const side of sides) {
    const same = out.find((g) => Math.abs(g.value - side.value) < 0.005);
    if (same) {
      same.fields.push(side.field);
      same.parts.push(side.label.toLowerCase());
    } else {
      out.push({ fields: [side.field], label: '', value: side.value, parts: [side.label] });
    }
  }
  return out.map((g) => ({ fields: g.fields, value: g.value, label: g.parts.length === 1 ? g.parts[0] : g.parts.length === total ? '' : `${g.parts.slice(0, -1).join(', ')} and ${g.parts[g.parts.length - 1]}` }));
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

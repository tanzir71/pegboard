// Icons and control edges (WCAG 1.4.11, 3 to 1): which layers count as one, without Figma.
import { interactiveTerm, nameWords } from './targets';
import type { ScopeInfo } from './scope';

export const NONTEXT_RATIO = 3;

/** Controls that need an edge or a fill to be found. Buttons and links are left out: their label is what identifies them. */
const EDGED: ReadonlyArray<string> = ['radio button', 'text field', 'search field', 'text input', 'check box', 'drop down', 'input', 'field', 'textfield', 'textarea', 'select', 'dropdown', 'combobox', 'checkbox', 'radio', 'switch', 'toggle'];

export function edgedTerm(name: string): string | null {
  const term = interactiveTerm(name);
  return term && EDGED.indexOf(term) !== -1 ? term : null;
}

/** Small controls sit beside a label, so the part with the edge is a small one inside. */
export const isSmallControl = (term: string) => ['radio button', 'check box', 'checkbox', 'radio', 'switch', 'toggle'].indexOf(term) !== -1;

/** Switched-off controls are exempt from the rule. */
export const isDisabledName = (name: string) => nameWords(name).some((w) => w === 'disabled' || w === 'inactive');

export const ICON_MIN = 8;
export const ICON_MAX = 64;
/** An icon is small and roughly as wide as it is high. A long thin vector is a divider or an underline. */
export function isIconSize(width: number, height: number): boolean {
  const long = Math.max(width, height);
  const short = Math.min(width, height);
  return long >= ICON_MIN && long <= ICON_MAX && short >= long * 0.4;
}
/** Loose vectors beside this many others are pieces of a drawing, not icons. */
export const DRAWING_PIECES = 6;

export interface ShapeRow {
  id: string;
  name: string;
  path: string;
  kind: 'icon' | 'edge';
  /** What was compared with the background around it. */
  part: 'fill' | 'stroke';
  /** On-screen colours as hex. */
  fg: string;
  bg: string;
  ratio: number;
  ok: boolean;
  /** `adds` means the control has no border yet and the fix draws one. */
  fix: { hex: string; ratio: number; adds: boolean } | null;
}

export interface ShapeResult {
  scope: ScopeInfo;
  rows: ShapeRow[];
  /** Icons over a picture or gradient, for measuring off pixels. */
  unmeasured: Array<{ id: string; name: string; path: string; reason: string }>;
  /** Left out as disabled. */
  disabled: number;
}

export function sortShapes(rows: ReadonlyArray<ShapeRow>): ShapeRow[] {
  return rows.slice().sort((a, b) => a.ratio - b.ratio || a.name.localeCompare(b.name));
}

// Touch targets without Figma: which layer names read as interactive, which sizes are too small, which pairs sit too close.
import { num, words } from '@ofp/shared';
import type { ScopeInfo } from './scope';

// ---------- Names ----------

// Phrases first, so "icon button" is reported as that and not as "button".
const PHRASES: ReadonlyArray<string> = ['icon button', 'radio button', 'menu item', 'nav item', 'nav link', 'tab item', 'text field', 'search field', 'text input', 'check box', 'drop down', 'segmented control'];
const WORDS: ReadonlyArray<string> = [
  'button',
  'btn',
  'cta',
  'fab',
  'link',
  'hyperlink',
  'tab',
  'chip',
  'toggle',
  'switch',
  'checkbox',
  'radio',
  'input',
  'field',
  'textfield',
  'textarea',
  'select',
  'dropdown',
  'combobox',
  'slider',
  'stepper',
  'nav',
];
const TERMS: ReadonlyArray<string[]> = PHRASES.concat(WORDS).map((t) => t.split(' '));

// "Tab bar", "Button group", "Link list": the word right after says this is the holder, not the control.
const HOLDERS: ReadonlyArray<string> = ['bar', 'group', 'list', 'set', 'row', 'stack', 'container', 'wrapper', 'panel', 'content', 'section'];

/** Layer names repeat a lot and every scan asks about each one, so answers are kept. Starts over when it grows large. */
function remembered<T>(work: (name: string) => T): (name: string) => T {
  const known = new Map<string, T>();
  return (name) => {
    let value = known.get(name);
    if (value === undefined) {
      if (known.size > 4000) known.clear();
      value = work(name);
      known.set(name, value);
    }
    return value;
  };
}

/** Lower-case words of a layer name. Digits stuck to a word are split off: "Tab2" -> tab, 2. */
export const nameWords = remembered((name): ReadonlyArray<string> => words(name.replace(/([A-Za-z])(\d)/g, '$1 $2').replace(/(\d)([A-Za-z])/g, '$1 $2')));

/**
 * The interactive term a layer name contains, or null.
 * Whole words only and case-insensitive: "Tab" and "tab-item" match, "Table", "Tabs" and "Tab bar" do not.
 */
export const interactiveTerm = remembered((name): string | null => {
  const tokens = nameWords(name);
  for (let i = 0; i < tokens.length; i++) {
    for (const term of TERMS) {
      if (i + term.length > tokens.length) continue;
      let hit = true;
      for (let k = 0; k < term.length; k++) {
        if (tokens[i + k] !== term[k]) {
          hit = false;
          break;
        }
      }
      if (!hit) continue;
      const next = tokens[i + term.length];
      if (next !== undefined && HOLDERS.indexOf(next) !== -1) break;
      return term.join(' ');
    }
  }
  return null;
});

/** Prototype triggers a person sets off by pointing or tapping. Timers, keys and media cues do not make a target. */
export function isPointerTrigger(type: string | null | undefined): boolean {
  return type === 'ON_CLICK' || type === 'ON_PRESS' || type === 'ON_DRAG' || type === 'ON_HOVER' || type === 'MOUSE_DOWN' || type === 'MOUSE_UP' || type === 'MOUSE_ENTER' || type === 'MOUSE_LEAVE';
}

// ---------- Sizes ----------

export interface TargetBox {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface TargetInfo extends TargetBox {
  name: string;
  path: string;
  /** Why it counts as interactive: "Prototype interaction" or "Named button". */
  why: string;
}

export interface TouchResult {
  scope: ScopeInfo;
  /** Layers looked at. */
  layers: number;
  targets: TargetInfo[];
  /** Hidden layers that were left out, with everything inside them. */
  hidden: number;
}

export type MinSize = 24 | 44 | 48;
export const MIN_SIZES: ReadonlyArray<MinSize> = [24, 44, 48];
export const MIN_GAP = 8;

export const MIN_NOTES: Record<MinSize, string> = {
  24: '24 px is the WCAG 2.2 AA minimum (2.5.8).',
  44: '44 px is the WCAG AAA size (2.5.5) and the iOS guideline.',
  48: '48 px is the Material Design guideline.',
};

/** Half a hundredth of slack, so a 43.999 px target built from fractional parts still counts as 44. */
const SLACK = 0.005;

export function isTooSmall(box: { width: number; height: number }, min: number): boolean {
  return box.width < min - SLACK || box.height < min - SLACK;
}

/** "32 × 20" */
export function formatSize(width: number, height: number): string {
  return `${num(width, 1)} × ${num(height, 1)}`;
}

/** The clear distance between two boxes, or null when they overlap (one inside the other, or stacked). Touching edges are 0 apart. */
export function gapBetween(a: TargetBox, b: TargetBox): number | null {
  const dx = Math.max(a.x - (b.x + b.width), b.x - (a.x + a.width));
  const dy = Math.max(a.y - (b.y + b.height), b.y - (a.y + a.height));
  if (dx < 0 && dy < 0) return null;
  if (dx > 0 && dy > 0) return Math.sqrt(dx * dx + dy * dy);
  return Math.max(dx, dy, 0);
}

export interface ClosePair {
  a: string;
  b: string;
  gap: number;
}

/** Pairs of boxes less than `minGap` apart, nearest first. Overlapping boxes are not pairs. */
export function closePairs(boxes: ReadonlyArray<TargetBox>, minGap: number): ClosePair[] {
  const sorted = boxes.slice().sort((p, q) => p.x - q.x);
  const out: ClosePair[] = [];
  for (let i = 0; i < sorted.length; i++) {
    const a = sorted[i];
    for (let j = i + 1; j < sorted.length; j++) {
      const b = sorted[j];
      // Sorted by left edge: once b starts a full gap right of a, so does everything after it.
      if (b.x - (a.x + a.width) >= minGap) break;
      const gap = gapBetween(a, b);
      if (gap !== null && gap < minGap - SLACK) out.push({ a: a.id, b: b.id, gap });
    }
  }
  return out.sort((p, q) => p.gap - q.gap);
}

export interface Assessment<T extends TargetBox> {
  small: T[];
  fine: T[];
  pairs: Array<{ a: T; b: T; gap: number }>;
}

/** Split targets by the chosen minimum, smallest first, and find flagged targets that crowd each other. */
export function assess<T extends TargetBox>(targets: ReadonlyArray<T>, min: number, minGap = MIN_GAP): Assessment<T> {
  const small: T[] = [];
  const fine: T[] = [];
  for (const t of targets) (isTooSmall(t, min) ? small : fine).push(t);
  small.sort((p, q) => Math.min(p.width, p.height) - Math.min(q.width, q.height) || p.width * p.height - q.width * q.height);
  const byId = new Map<string, T>();
  for (const t of small) byId.set(t.id, t);
  const pairs = closePairs(small, minGap).map((p) => ({ a: byId.get(p.a) as T, b: byId.get(p.b) as T, gap: p.gap }));
  return { small, fine, pairs };
}

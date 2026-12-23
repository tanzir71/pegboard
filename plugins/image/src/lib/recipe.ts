// A stack of effects as something to keep: copied from one image to another, saved under a name, or stored with the
// layer it was applied to. Sizes in px only mean something next to the picture they were set on, so its long side goes along.
import { REFERENCE_SIDE, cleanStack, mixOf, refit, specOf, type Filter } from './filters';
import { cleanNamed, saveNamed, type Named } from './saved';

export interface Recipe {
  stack: Filter[];
  /** Long side in px of the picture the sizes were set on. */
  side: number;
}

export type SavedLook = Recipe & Named;

const sideOf = (value: unknown): number => (typeof value === 'number' && value > 0 && isFinite(value) ? Math.min(20000, Math.round(value)) : REFERENCE_SIDE);

/** A recipe from outside (a layer, the clipboard, storage), checked. Null when nothing usable is in it. */
export function readRecipe(value: unknown): Recipe | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as { stack?: unknown; side?: unknown };
  const stack = cleanStack(raw.stack);
  return stack.length > 0 ? { stack, side: sideOf(raw.side) } : null;
}

/** The stack of a recipe with its sizes fitted to a picture whose long side is `side`. */
export const stackFor = (recipe: Recipe, side: number): Filter[] => refit(recipe.stack, recipe.side, side);

const CLIP_KIND = 'image-effects';

/** What "Copy" puts on the clipboard: text, so it can also be sent to someone. */
export const clipText = (recipe: Recipe): string => JSON.stringify({ kind: CLIP_KIND, side: recipe.side, stack: recipe.stack });

/** Reads copied effects back. Null for any other text. */
export function readClip(text: unknown): Recipe | null {
  if (typeof text !== 'string' || text.indexOf(CLIP_KIND) === -1) return null;
  try {
    const value = JSON.parse(text) as { kind?: unknown } | null;
    return value && value.kind === CLIP_KIND ? readRecipe(value) : null;
  } catch (_e) {
    return null;
  }
}

export const cleanSaved = (value: unknown): SavedLook[] => cleanNamed<Recipe>(value, readRecipe);

/** Adds a look under a name, newest first. The same name again replaces the earlier one. */
export const saveLook = (list: ReadonlyArray<SavedLook>, name: string, recipe: Recipe): SavedLook[] => (recipe.stack.length === 0 ? list.slice() : saveNamed<Recipe>(list, name, { stack: cleanStack(recipe.stack), side: recipe.side }));

/** Whether two filters would do the same to a picture. */
export function sameFilter(a: Filter, b: Filter): boolean {
  const [m, n] = [mixOf(a), mixOf(b)];
  return a.kind === b.kind && a.on === b.on && m.blend === n.blend && m.opacity === n.opacity && specOf(a.kind).params.every((p) => a.values[p.key] === b.values[p.key]);
}

export const sameStack = (a: ReadonlyArray<Filter>, b: ReadonlyArray<Filter>): boolean => a.length === b.length && a.every((f, i) => sameFilter(f, b[i]));

/** Whether an effect answers to what was typed: in its name, its group, or the other words people use for it. */
export function matches(text: string, spec: { label: string; group: string; words?: string }): boolean {
  const hay = `${spec.label} ${spec.group} ${spec.words || ''}`.toLowerCase();
  return text
    .toLowerCase()
    .split(/\s+/)
    .every((word) => hay.indexOf(word) !== -1);
}

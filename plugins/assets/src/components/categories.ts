// Short groups over the bundled starter icons, for the filter chips in the Icons panel.
// Each group also has a search word, used for sets that have no bundled icons and for "search every set".
import { STARTER_ICONS } from './starter';

export type CategoryId = 'all' | 'arrows' | 'edit' | 'people' | 'media';

export interface Category {
  id: Exclude<CategoryId, 'all'>;
  label: string;
  /** Sent to the icon service in place of a typed word. */
  word: string;
  names: ReadonlyArray<string>;
}

export const CATEGORIES: ReadonlyArray<Category> = [
  {
    id: 'arrows',
    label: 'Arrows',
    word: 'arrow',
    names: ['arrow-right', 'arrow-left', 'arrow-up', 'arrow-down', 'chevron-right', 'chevron-down', 'external-link', 'download', 'upload'],
  },
  { id: 'edit', label: 'Edit', word: 'edit', names: ['pencil', 'trash', 'plus', 'minus', 'x', 'check', 'link', 'share-2'] },
  { id: 'people', label: 'People', word: 'user', names: ['user', 'users', 'mail', 'phone', 'message-circle', 'bell', 'heart'] },
  { id: 'media', label: 'Media', word: 'image', names: ['camera', 'image', 'file', 'folder', 'play', 'pause'] },
];

export function categoryOf(id: CategoryId): Category | null {
  for (const c of CATEGORIES) if (c.id === id) return c;
  return null;
}

/** The bundled icon names in a group, in the group's own order. 'all' is every bundled icon. */
export function categoryNames(id: CategoryId): string[] {
  const all = STARTER_ICONS.map(([name]) => name);
  const category = categoryOf(id);
  return category ? category.names.filter((name) => all.indexOf(name) !== -1) : all;
}

/** Bundled icon names that hold every typed word: "arrow r" finds arrow-right. */
export function matchNames(query: string): string[] {
  const words = query.toLowerCase().split(/[\s-]+/).filter((w) => w !== '');
  if (words.length === 0) return [];
  return STARTER_ICONS.map(([name]) => name).filter((name) => words.every((w) => name.indexOf(w) !== -1));
}

// Things the person saved under a name: looks, gradients. Newest first, one per name.

export interface Named {
  id: string;
  name: string;
}

export const MAX_SAVED = 60;
export const MAX_NAME = 24;

export const plainName = (value: unknown): string => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME) : '');

/** A stored list, without anything broken or there twice. `read` returns what was saved, or null when it cannot be used. */
export function cleanNamed<T>(value: unknown, read: (item: unknown) => T | null): Array<T & Named> {
  if (!Array.isArray(value)) return [];
  const out: Array<T & Named> = [];
  for (const item of value as Array<Partial<Named> | null>) {
    const name = plainName(item && item.name);
    const content = read(item);
    if (!item || !content || !name || typeof item.id !== 'string' || out.some((s) => s.id === item.id)) continue;
    out.push(Object.assign({ id: item.id, name }, content));
  }
  return out.slice(0, MAX_SAVED);
}

/** Adds something under a name, first in the list. The same name again replaces the earlier one. */
export function saveNamed<T>(list: ReadonlyArray<T & Named>, name: string, content: T): Array<T & Named> {
  const label = plainName(name);
  if (!label) return list.slice();
  const before = list.filter((s) => s.name.toLowerCase() === label.toLowerCase())[0];
  const used = list.map((s) => Number(s.id.replace(/^own-/, '')) || 0);
  const id = before ? before.id : `own-${Math.max(0, ...used) + 1}`;
  const item: T & Named = Object.assign({ id, name: label }, content);
  return [item].concat(list.filter((s) => s.id !== id)).slice(0, MAX_SAVED);
}

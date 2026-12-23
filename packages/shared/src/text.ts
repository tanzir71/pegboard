// String helpers used by renaming, code output and token export.

/** Split an identifier or layer name into lower-case words: "Button/Primary Large" -> ["button","primary","large"]. */
export function words(input: string): string[] {
  return input
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((w) => w.toLowerCase());
}

const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);

export const kebabCase = (s: string) => words(s).join('-');
export const snakeCase = (s: string) => words(s).join('_');
export const camelCase = (s: string) => words(s).map((w, i) => (i === 0 ? w : cap(w))).join('');
export const pascalCase = (s: string) => words(s).map(cap).join('');
export const titleCase = (s: string) => words(s).map(cap).join(' ');
export const sentenceCase = (s: string) => {
  const w = words(s);
  return w.length === 0 ? '' : cap(w[0]) + (w.length > 1 ? ' ' + w.slice(1).join(' ') : '');
};

/** A safe CSS custom property or class name from any layer or variable name. */
export function cssIdent(name: string): string {
  const id = name
    .trim()
    .replace(/[^A-Za-z0-9_-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .toLowerCase();
  return /^[0-9]/.test(id) ? `_${id}` : id || 'unnamed';
}

/** Round to at most `places` decimals and drop trailing zeros: 12.50 -> "12.5". */
export function num(value: number, places = 2): string {
  const f = Math.pow(10, places);
  const r = Math.round(value * f) / f;
  return Object.is(r, -0) ? '0' : String(r);
}

export function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function pluralize(count: number, singular: string, plural?: string): string {
  return `${count} ${count === 1 ? singular : plural ?? singular + 's'}`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${num(bytes / 1024, 1)} KB`;
  return `${num(bytes / (1024 * 1024), 2)} MB`;
}

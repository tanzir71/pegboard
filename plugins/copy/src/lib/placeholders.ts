// Finds the parts of a string that must survive translation and pseudo-localization untouched:
// {name}, {{count}}, ${value}, %s, %1$d, <b>tags</b>, &entities;, links, email addresses and numbers.

export interface Piece {
  text: string;
  start: number;
  /** True for a placeholder, tag, link or number that must be left exactly as it is. */
  fixed: boolean;
}

const PLACEHOLDER =
  '\\{\\{[^{}]*\\}\\}|\\$\\{[^{}]*\\}|\\{[^{}]*\\}|%(?:\\d+\\$)?[-+0#]*\\d*(?:\\.\\d+)?[sdifuxXoeEgGcS@]|%%|<\\/?[A-Za-z][^<>]*>|&[A-Za-z]+;|&#\\d+;';
const LINK = 'https?:\\/\\/[^\\s<>"]+|[A-Za-z0-9._+-]+@[A-Za-z0-9-]+(?:\\.[A-Za-z0-9-]+)+';
const NUMBER = '\\d+(?:[.,:][0-9]+)*';

function split(text: string, source: string): Piece[] {
  const re = new RegExp(source, 'g');
  const out: Piece[] = [];
  let at = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    if (m[0] === '') {
      re.lastIndex++;
      continue;
    }
    if (m.index > at) out.push({ text: text.slice(at, m.index), start: at, fixed: false });
    out.push({ text: m[0], start: m.index, fixed: true });
    at = m.index + m[0].length;
  }
  if (at < text.length) out.push({ text: text.slice(at), start: at, fixed: false });
  return out;
}

/** Cut a string into free text and fixed pieces, in order. Joining the pieces gives the string back. */
export function splitFixed(text: string): Piece[] {
  return split(text, `${PLACEHOLDER}|${LINK}|${NUMBER}`);
}

/** Placeholders and tags only, sorted, for comparing a translation with its source. */
export function placeholdersOf(text: string): string[] {
  return split(text, PLACEHOLDER)
    .filter((p) => p.fixed)
    .map((p) => p.text)
    .sort();
}

/** True when both strings carry the same placeholders the same number of times. */
export function samePlaceholders(a: string, b: string): boolean {
  return placeholdersOf(a).join('\u0000') === placeholdersOf(b).join('\u0000');
}

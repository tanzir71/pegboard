// Text changes as ranges. The sandbox applies them with insertCharacters and deleteCharacters,
// so the styling around a change survives. Pure functions only.

export interface TextEdit {
  /** First character to replace. */
  start: number;
  /** One past the last character to replace. Equal to start for an insertion. */
  end: number;
  text: string;
}

const isHighSurrogate = (code: number) => code >= 0xd800 && code <= 0xdbff;
const isLowSurrogate = (code: number) => code >= 0xdc00 && code <= 0xdfff;

/** The smallest single edit that turns `before` into `after`, or null when they are the same. */
export function minimalEdit(before: string, after: string): TextEdit | null {
  if (before === after) return null;
  const max = Math.min(before.length, after.length);
  let prefix = 0;
  while (prefix < max && before.charCodeAt(prefix) === after.charCodeAt(prefix)) prefix++;
  // Never cut an emoji or other astral character in half.
  if (prefix > 0 && isHighSurrogate(before.charCodeAt(prefix - 1))) prefix--;
  let suffix = 0;
  while (suffix < max - prefix && before.charCodeAt(before.length - 1 - suffix) === after.charCodeAt(after.length - 1 - suffix)) suffix++;
  if (suffix > 0 && isLowSurrogate(before.charCodeAt(before.length - suffix))) suffix--;
  return { start: prefix, end: before.length - suffix, text: after.slice(prefix, after.length - suffix) };
}

/** Edits in reading order. An insertion sorts before a replacement that starts at the same place. */
export function sortEdits(edits: ReadonlyArray<TextEdit>): TextEdit[] {
  return edits.slice().sort((a, b) => a.start - b.start || a.end - b.end);
}

/** True when no two edits touch the same characters. */
export function editsAreSeparate(edits: ReadonlyArray<TextEdit>): boolean {
  const sorted = sortEdits(edits);
  for (let i = 1; i < sorted.length; i++) if (sorted[i].start < sorted[i - 1].end) return false;
  return true;
}

/** Apply edits to a plain string. The sandbox does the same on a text layer, from the last edit to the first. */
export function applyEdits(text: string, edits: ReadonlyArray<TextEdit>): string {
  if (!editsAreSeparate(edits)) throw new Error('Edits overlap.');
  let out = '';
  let at = 0;
  for (const edit of sortEdits(edits)) {
    out += text.slice(at, edit.start) + edit.text;
    at = edit.end;
  }
  return out + text.slice(at);
}

/** Where `span` sits in `text` right now, or null when it is no longer there. */
export function locateSpan(text: string, span: string): { start: number; end: number } | null {
  if (span === '') return null;
  const start = text.indexOf(span);
  return start === -1 ? null : { start, end: start + span.length };
}

/** Spreadsheets and Windows editors write CRLF. Text layers use a single line feed. */
export function normalizeNewlines(text: string): string {
  return text.replace(/\r\n?/g, '\n');
}

/** True when the character is a letter in any cased script, or a digit or underscore. */
export function isWordChar(ch: string): boolean {
  if (ch === '') return false;
  if ((ch >= '0' && ch <= '9') || ch === '_') return true;
  return ch.toLowerCase() !== ch.toUpperCase();
}

export function isLetter(ch: string): boolean {
  return ch !== '' && ch.toLowerCase() !== ch.toUpperCase();
}

/** Letters without case (Chinese, Japanese, Korean, Thai, Arabic, Hebrew, Indic scripts) still count as text. */
export function hasText(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const ch = value[i];
    if (isLetter(ch)) return true;
    const code = value.charCodeAt(i);
    if ((code >= 0x0590 && code <= 0x0fff) || (code >= 0x3040 && code <= 0x9fff) || (code >= 0xac00 && code <= 0xd7af)) return true;
  }
  return false;
}

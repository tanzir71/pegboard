// A rough width for text set in Inter, for laying out chart margins before any text node exists.
// The canvas uses the real width of each text layer for alignment, so this only has to be close.

const NARROW = "iljI.,:;'|!()[]{}`ft ";
const WIDE = 'mwMW@%';

function charWidth(ch: string): number {
  if (NARROW.indexOf(ch) !== -1) return 0.32;
  if (WIDE.indexOf(ch) !== -1) return 0.88;
  if (ch >= '0' && ch <= '9') return 0.62;
  if (ch >= 'A' && ch <= 'Z') return 0.68;
  if (ch >= 'a' && ch <= 'z') return 0.56;
  if (ch === '-' || ch === '−' || ch === '–') return 0.45;
  return 0.62;
}

/** Estimated width in px of one line of text at the given font size. */
export function textWidth(text: string, size: number): number {
  let total = 0;
  for (const ch of text) total += charWidth(ch);
  return total * size;
}

/** Shorten text with an ellipsis until it fits the width. */
export function fitText(text: string, size: number, maxWidth: number): string {
  if (textWidth(text, size) <= maxWidth) return text;
  const chars = Array.from(text);
  while (chars.length > 1 && textWidth(chars.join('') + '…', size) > maxWidth) chars.pop();
  return chars.join('').replace(/\s+$/, '') + '…';
}

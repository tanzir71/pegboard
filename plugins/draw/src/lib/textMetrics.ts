// The width of text set in Inter, for laying out a chart before any text layer exists. The canvas still uses the real
// width of each layer for alignment, so this only decides margins, wrapping and what fits where.

// Advance widths of the characters from space to "~" in Inter Regular, in hundredths of the font size.
const WIDTHS = [
  28, 29, 47, 63, 64, 98, 64, 30, 36, 36, 50, 66, 29, 46, 29, 36, 63, 41, 61, 62, 65, 59, 62, 57, 62, 62, 29, 30, 66, 66, 66, 51, 97, 69, 65, 73, 72, 60, 59, 75, 74, 27, 57, 67, 57, 90, 75, 76,
  64, 76, 64, 64, 65, 74, 69, 99, 68, 68, 63, 36, 36, 36, 47, 46, 32, 56, 61, 57, 61, 58, 37, 61, 59, 24, 24, 55, 24, 88, 59, 60, 61, 61, 38, 53, 33, 59, 56, 82, 55, 56, 55, 43, 33, 43, 66,
];
const OTHERS: Record<string, number> = { '\u2212': 66, '\u2013': 50, '\u2026': 86, '\u00B7': 29, '\u20AC': 67, '\u00A3': 61, '\u00A5': 55, '\u00D7': 66 };

function charWidth(ch: string): number {
  const code = ch.charCodeAt(0);
  if (code >= 32 && code < 127) return WIDTHS[code - 32];
  if (OTHERS[ch] !== undefined) return OTHERS[ch];
  // Chinese, Japanese and Korean characters are as wide as they are tall. Everything else is close to a Latin letter.
  return code >= 0x2e80 ? 100 : 62;
}

/** Width in px of one line of text at the given font size. Medium is about 1.5 percent wider than Regular. */
export function textWidth(text: string, size: number, weight = 400): number {
  let total = 0;
  for (const ch of text) total += charWidth(ch);
  return (total * size * (weight > 400 ? 1.015 : 1)) / 100;
}

/** Shorten text with an ellipsis until it fits the width. */
export function fitText(text: string, size: number, maxWidth: number): string {
  if (textWidth(text, size) <= maxWidth) return text;
  const chars = Array.from(text);
  while (chars.length > 1 && textWidth(chars.join('') + '\u2026', size) > maxWidth) chars.pop();
  return chars.join('').replace(/\s+$/, '') + '\u2026';
}

/** Break text between words into at most `lines` lines. The last line is shortened when the rest does not fit. */
export function wrapText(text: string, size: number, maxWidth: number, lines: number): string[] {
  if (textWidth(text, size) <= maxWidth || lines <= 1) return [fitText(text, size, maxWidth)];
  const words = text.split(/\s+/).filter((w) => w !== '');
  const out: string[] = [];
  let line = '';
  for (let i = 0; i < words.length; i++) {
    const next = line === '' ? words[i] : `${line} ${words[i]}`;
    if (line === '' || textWidth(next, size) <= maxWidth) {
      line = next;
      continue;
    }
    if (out.length === lines - 1) {
      line = [line].concat(words.slice(i)).join(' ');
      break;
    }
    out.push(line);
    line = words[i];
  }
  out.push(line);
  return out.map((l) => fitText(l, size, maxWidth));
}

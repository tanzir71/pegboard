// Pseudo-localization: makes text look foreign and longer so tight layouts show up before real translation.
// Works word by word and returns range edits, so each word keeps the styling it had.
import { applyEdits, isLetter, type TextEdit } from './edits';
import { splitFixed } from './placeholders';

export interface PseudoOptions {
  /** Swap Latin letters for accented look-alikes. */
  accents: boolean;
  /** Extra length as a percentage of the letters in the text. 0 turns expansion off. */
  expand: number;
  /** Wrap the whole text in [ ] so clipped or concatenated strings are easy to spot. */
  brackets: boolean;
}

export const DEFAULT_PSEUDO: PseudoOptions = { accents: true, expand: 30, brackets: true };

const PLAIN = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
// One precomposed look-alike per letter, written as escapes so the table cannot pick up combining marks.
const ACCENTED =
  '\u00e5\u0180\u00e7\u0111\u00e9\u0192\u011d\u0125\u00ee\u0135\u0137\u013c\u1e3f\u00f1\u00f6\u00fe\u01eb\u0155\u0161\u0163\u00fb\u1e7d\u0175\u1e8b\u00fd\u017e' +
  '\u00c5\u0181\u00c7\u0110\u00c9\u0191\u011c\u0124\u00ce\u0134\u0136\u013b\u1e3e\u00d1\u00d6\u00de\u01ea\u0154\u0160\u0162\u00db\u1e7c\u0174\u1e8a\u00dd\u017d';
const VOWELS = 'aeiouAEIOU\u00e0\u00e1\u00e2\u00e3\u00e4\u00e5\u00e8\u00e9\u00ea\u00eb\u00ec\u00ed\u00ee\u00ef\u00f2\u00f3\u00f4\u00f5\u00f6\u00f9\u00fa\u00fb\u00fc';

export function accentChar(ch: string): string {
  const at = PLAIN.indexOf(ch);
  return at === -1 ? ch : ACCENTED[at];
}

interface Word {
  start: number;
  text: string;
}

/** Runs of letters outside placeholders and numbers. */
function wordsOf(text: string): Word[] {
  const out: Word[] = [];
  for (const piece of splitFixed(text)) {
    if (piece.fixed) continue;
    let from = -1;
    for (let i = 0; i <= piece.text.length; i++) {
      const letter = i < piece.text.length && isLetter(piece.text[i]);
      if (letter && from === -1) from = i;
      if (!letter && from !== -1) {
        out.push({ start: piece.start + from, text: piece.text.slice(from, i) });
        from = -1;
      }
    }
  }
  return out;
}

/**
 * The edits that pseudo-localize `text`. Placeholders, tags, links and numbers are left alone.
 * Text without any letters comes back unchanged (no edits).
 */
export function pseudoEdits(text: string, options: PseudoOptions): TextEdit[] {
  const words = wordsOf(text);
  let letters = 0;
  for (const w of words) letters += w.text.length;
  if (letters === 0) return [];

  // Decide which characters get repeated. Vowels first; a text without vowels repeats the last letter of each word.
  const extra = options.expand > 0 ? Math.ceil((letters * options.expand) / 100) : 0;
  const slots: Array<{ word: number; index: number }> = [];
  words.forEach((w, word) => {
    for (let index = 0; index < w.text.length; index++) if (VOWELS.indexOf(w.text[index]) !== -1) slots.push({ word, index });
  });
  if (slots.length === 0) words.forEach((w, word) => slots.push({ word, index: w.text.length - 1 }));

  // Spread the extra characters evenly over the slots.
  const repeats: number[][] = words.map((w) => new Array<number>(w.text.length).fill(0));
  const each = Math.floor(extra / slots.length);
  const rest = extra % slots.length;
  slots.forEach((slot, i) => {
    const bonus = Math.floor(((i + 1) * rest) / slots.length) - Math.floor((i * rest) / slots.length);
    repeats[slot.word][slot.index] = each + bonus;
  });

  const edits: TextEdit[] = [];
  words.forEach((w, wi) => {
    let next = '';
    for (let i = 0; i < w.text.length; i++) {
      const ch = options.accents ? accentChar(w.text[i]) : w.text[i];
      next += ch;
      for (let r = 0; r < repeats[wi][i]; r++) next += ch;
    }
    if (next !== w.text) edits.push({ start: w.start, end: w.start + w.text.length, text: next });
  });
  if (options.brackets) {
    edits.push({ start: 0, end: 0, text: '[' });
    edits.push({ start: text.length, end: text.length, text: ']' });
  }
  return edits;
}

export function pseudoLocalize(text: string, options: PseudoOptions): string {
  return applyEdits(text, pseudoEdits(text, options));
}

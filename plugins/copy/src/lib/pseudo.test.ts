import { describe, expect, it } from 'vitest';
import { applyEdits } from './edits';
import { DEFAULT_PSEUDO, accentChar, pseudoEdits, pseudoLocalize, type PseudoOptions } from './pseudo';

const opts = (o: Partial<PseudoOptions>): PseudoOptions => ({ accents: false, expand: 0, brackets: false, ...o });

describe('accentChar', () => {
  it('maps every Latin letter to one different character', () => {
    const letters = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
    const seen = new Set<string>();
    for (const ch of letters) {
      const mapped = accentChar(ch);
      expect(mapped).not.toBe(ch);
      expect(mapped.length).toBe(1);
      seen.add(mapped);
    }
    expect(seen.size).toBe(52);
  });
  it('keeps case and leaves other characters alone', () => {
    expect(accentChar('a')).toBe('\u00e5');
    expect(accentChar('A')).toBe('\u00c5');
    expect(accentChar('z')).toBe('\u017e');
    expect(accentChar('Z')).toBe('\u017d');
    expect(accentChar('7')).toBe('7');
    expect(accentChar('\u00e9')).toBe('\u00e9');
    expect(accentChar(' ')).toBe(' ');
  });
});

describe('pseudoLocalize', () => {
  it('accents letters only', () => {
    expect(pseudoLocalize('Save', opts({ accents: true }))).toBe('\u0160\u00e5\u1e7d\u00e9');
    expect(pseudoLocalize('Save', opts({ accents: true, brackets: true }))).toBe('[\u0160\u00e5\u1e7d\u00e9]');
  });
  it('expands by repeating vowels, spread across the text', () => {
    // 11 letters at 30% is 4 extra characters, one on each of the four vowels.
    expect(pseudoLocalize('Save changes', opts({ expand: 30 }))).toBe('Saavee chaangees');
    // 8 letters at 50% is 4 extra over three vowels: the remainder lands on the last one.
    expect(pseudoLocalize('Hello {name}, 3 new', opts({ expand: 50, brackets: true }))).toBe('[Heelloo {name}, 3 neeew]');
  });
  it('hits the requested growth', () => {
    const text = 'Invite your team to this workspace';
    const letters = text.replace(/ /g, '').length;
    for (const expand of [10, 30, 50, 100]) {
      const out = pseudoLocalize(text, opts({ expand }));
      expect(out.length - text.length).toBe(Math.ceil((letters * expand) / 100));
    }
  });
  it('repeats the last letter of each word when there are no vowels', () => {
    expect(pseudoLocalize('Hmm', opts({ expand: 30 }))).toBe('Hmmm');
    expect(pseudoLocalize('Shh pst', opts({ expand: 30 }))).toBe('Shhh pstt');
  });
  it('leaves placeholders, tags, links and numbers intact', () => {
    const text = 'Hi {name}, {{count}} of %d at 09:41 <b>now</b> https://pegboard.example/a';
    const out = pseudoLocalize(text, DEFAULT_PSEUDO);
    for (const fixed of ['{name}', '{{count}}', '%d', '09:41', '<b>', '</b>', 'https://pegboard.example/a']) expect(out).toContain(fixed);
    expect(out.startsWith('[')).toBe(true);
    expect(out.endsWith(']')).toBe(true);
    expect(out).not.toContain('Hi');
    expect(out).not.toContain('now');
  });
  it('does not touch text without letters', () => {
    expect(pseudoEdits('1,284.00', DEFAULT_PSEUDO)).toEqual([]);
    expect(pseudoEdits('{count}', DEFAULT_PSEUDO)).toEqual([]);
    expect(pseudoEdits('', DEFAULT_PSEUDO)).toEqual([]);
    expect(pseudoLocalize('42%', DEFAULT_PSEUDO)).toBe('42%');
  });
  it('returns nothing to do when every option is off', () => {
    expect(pseudoEdits('Save changes', opts({}))).toEqual([]);
  });
});

describe('pseudoEdits', () => {
  it('makes one edit per changed word, against the original offsets', () => {
    const text = 'Save {n} files';
    const edits = pseudoEdits(text, opts({ accents: true }));
    expect(edits).toEqual([
      { start: 0, end: 4, text: '\u0160\u00e5\u1e7d\u00e9' },
      { start: 9, end: 14, text: '\u0192\u00ee\u013c\u00e9\u0161' },
    ]);
    expect(applyEdits(text, edits)).toBe('\u0160\u00e5\u1e7d\u00e9 {n} \u0192\u00ee\u013c\u00e9\u0161');
  });
  it('adds the brackets as insertions at both ends', () => {
    const edits = pseudoEdits('Go', opts({ brackets: true }));
    expect(edits).toEqual([
      { start: 0, end: 0, text: '[' },
      { start: 2, end: 2, text: ']' },
    ]);
  });
  it('keeps line breaks where they were', () => {
    expect(pseudoLocalize('Line one\nLine two', opts({ accents: true, brackets: true }))).toBe('[\u013b\u00ee\u00f1\u00e9 \u00f6\u00f1\u00e9\n\u013b\u00ee\u00f1\u00e9 \u0163\u0175\u00f6]');
  });
});

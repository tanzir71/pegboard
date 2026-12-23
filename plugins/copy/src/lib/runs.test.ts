import { describe, expect, it } from 'vitest';
import { alignPieces, markText, readMarks, stripMarks, type StyledPiece } from './runs';

const TEXT = 'Read the terms of use first';
const at = (text: string, part: string, key: string): StyledPiece => ({ start: text.indexOf(part), end: text.indexOf(part) + part.length, key });
const STYLED = [at(TEXT, 'Read the ', 'plain'), at(TEXT, 'terms of use', 'link'), at(TEXT, ' first', 'plain')];

describe('marking', () => {
  it('leaves the main style bare and numbers the others', () => {
    const marked = markText(TEXT, STYLED);
    expect(marked?.text).toBe('Read the <x1>terms of use</x1> first');
    expect(marked?.keys).toEqual(['plain', 'link']);
    expect(marked?.pieces.map((p) => p.style)).toEqual([0, 1, 0]);
  });
  it('gives the same style the same number, and ignores the style of a space', () => {
    const text = 'Free and fast';
    const marked = markText(text, [at(text, 'Free', 'bold'), at(text, ' ', 'red'), at(text, 'and ', 'plain'), at(text, 'fast', 'bold')]);
    expect(marked?.text).toBe('Free <x1>and </x1>fast');
  });
  it('has nothing to mark in plain text, text that looks marked, or a style per letter', () => {
    expect(markText('Save', [{ start: 0, end: 4, key: 'a' }])).toBeNull();
    expect(markText('Save <x1>', [at('Save <x1>', 'Save', 'a'), at('Save <x1>', '<x1>', 'b')])).toBeNull();
    expect(markText('abcdefghijkl', 'abcdefghijkl'.split('').map((ch, i) => ({ start: i, end: i + 1, key: ch })))).toBeNull();
  });
});

describe('reading marks back', () => {
  it('finds the styles in a new order', () => {
    expect(readMarks('<x1>利用規約</x1>を先にお読みください', 2)).toEqual({
      text: '利用規約を先にお読みください',
      pieces: [
        { start: 0, end: 4, style: 1 },
        { start: 4, end: 14, style: 0 },
      ],
      missing: 0,
    });
    expect(readMarks('<x2>b</x2> a', 3)?.missing).toBe(1);
  });
  it('refuses marks that are not closed, nested, unknown or gone', () => {
    for (const bad of ['Lire <x1>les conditions', 'Lire les</x1> conditions', '<x1>a <x2>b</x2></x1>', '<x3>a</x3>', '<x0>a</x0>', 'Lire les conditions']) expect([bad, readMarks(bad, 3)]).toEqual([bad, null]);
    expect(stripMarks('Lire <x1>les conditions')).toBe('Lire les conditions');
  });
  it('keeps the old stretches when the order is the same, and says so when it is not', () => {
    const before = markText(TEXT, STYLED)!.pieces;
    const same = readMarks('Lisez d’abord les <x1>conditions</x1>', 2)!;
    expect(alignPieces(before, same.pieces, same.text)).toEqual(['Lisez d’abord les ', 'conditions', '']);
    const first = readMarks('<x1>Conditions</x1> à lire', 2)!;
    expect(alignPieces(before, first.pieces, first.text)).toEqual(['', 'Conditions', ' à lire']);
    const twice = readMarks('<x1>a</x1> b <x1>c</x1>', 2)!;
    expect(alignPieces(before, twice.pieces, twice.text)).toBeNull();
  });
});

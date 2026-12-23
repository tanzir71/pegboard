import { describe, expect, it } from 'vitest';
import { placeholdersOf, samePlaceholders, splitFixed } from './placeholders';

const fixed = (text: string) =>
  splitFixed(text)
    .filter((p) => p.fixed)
    .map((p) => p.text);

describe('splitFixed', () => {
  it('finds every placeholder style', () => {
    expect(fixed('Hi {name}, you have {{count}} of ${total}')).toEqual(['{name}', '{{count}}', '${total}']);
    expect(fixed('Copied %s of %1$d files (%.2f%%)')).toEqual(['%s', '%1$d', '%.2f', '%%']);
    expect(fixed('Press <b>Save</b> &amp; close')).toEqual(['<b>', '</b>', '&amp;']);
  });
  it('keeps numbers, times, links and addresses whole', () => {
    expect(fixed('Total 1,284.00 at 09:41')).toEqual(['1,284.00', '09:41']);
    expect(fixed('Write to help@pegboard.example or see https://pegboard.example/docs?id=4')).toEqual(['help@pegboard.example', 'https://pegboard.example/docs?id=4']);
  });
  it('gives the string back when the pieces are joined, with correct offsets', () => {
    const text = 'Welcome back, {name}. 3 new replies since 14:05.';
    const pieces = splitFixed(text);
    expect(pieces.map((p) => p.text).join('')).toBe(text);
    for (const p of pieces) expect(text.slice(p.start, p.start + p.text.length)).toBe(p.text);
    expect(pieces[0]).toEqual({ text: 'Welcome back, ', start: 0, fixed: false });
    expect(pieces[1]).toEqual({ text: '{name}', start: 14, fixed: true });
  });
  it('returns one free piece for plain text and nothing for an empty string', () => {
    expect(splitFixed('Save changes')).toEqual([{ text: 'Save changes', start: 0, fixed: false }]);
    expect(splitFixed('')).toEqual([]);
  });
});

describe('placeholdersOf', () => {
  it('lists placeholders without numbers, sorted', () => {
    expect(placeholdersOf('{b} then {a}, 3 times %s')).toEqual(['%s', '{a}', '{b}']);
  });
  it('compares a source with its translation', () => {
    expect(samePlaceholders('Hello {name}, {count} new', '{count} nouveaux, bonjour {name}')).toBe(true);
    expect(samePlaceholders('Hello {name}', 'Bonjour {nom}')).toBe(false);
    expect(samePlaceholders('Hello {name}', 'Bonjour')).toBe(false);
    expect(samePlaceholders('Save', 'Enregistrer')).toBe(true);
  });
});

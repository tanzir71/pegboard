import { describe, expect, it } from 'vitest';
import { applyEdits, editsAreSeparate, hasText, isWordChar, locateSpan, minimalEdit, normalizeNewlines, sortEdits } from './edits';

describe('minimalEdit', () => {
  it('returns null when nothing changes', () => {
    expect(minimalEdit('Save', 'Save')).toBeNull();
  });
  it('keeps the shared start and end', () => {
    expect(minimalEdit('Save changes now', 'Save drafts now')).toEqual({ start: 5, end: 11, text: 'draft' });
    expect(minimalEdit('Open file', 'Close file')).toEqual({ start: 0, end: 4, text: 'Close' });
    expect(minimalEdit('Hello', 'Hello world')).toEqual({ start: 5, end: 5, text: ' world' });
    expect(minimalEdit('Hello world', 'Hello')).toEqual({ start: 5, end: 11, text: '' });
    expect(minimalEdit('', 'New')).toEqual({ start: 0, end: 0, text: 'New' });
  });
  it('does not let the shared end overlap the shared start', () => {
    expect(minimalEdit('aaa', 'aa')).toEqual({ start: 2, end: 3, text: '' });
    expect(minimalEdit('abab', 'ab')).toEqual({ start: 2, end: 4, text: '' });
  });
  it('rebuilds the target text for every pair', () => {
    const pairs: Array<[string, string]> = [
      ['Total: 14 items', 'Total: 15 items'],
      ['x', 'y'],
      ['Ada Lovelace', 'Grace Hopper'],
      ['line one\nline two', 'line one\nline 2'],
    ];
    for (const [before, after] of pairs) {
      const edit = minimalEdit(before, after);
      expect(edit).not.toBeNull();
      expect(applyEdits(before, [edit!])).toBe(after);
    }
  });
  it('never splits a surrogate pair', () => {
    const before = 'Go \u{1F600} now';
    const after = 'Go \u{1F601} now';
    const edit = minimalEdit(before, after)!;
    expect(edit).toEqual({ start: 3, end: 5, text: '\u{1F601}' });
    expect(applyEdits(before, [edit])).toBe(after);
  });
});

describe('applyEdits', () => {
  it('applies several edits against the original offsets', () => {
    const text = 'the cat sat on the mat';
    const edits = [
      { start: 19, end: 22, text: 'rug' },
      { start: 4, end: 7, text: 'kitten' },
    ];
    expect(applyEdits(text, edits)).toBe('the kitten sat on the rug');
  });
  it('puts an insertion before a replacement at the same start', () => {
    const edits = [
      { start: 0, end: 4, text: 'Šåvé' },
      { start: 0, end: 0, text: '[' },
      { start: 4, end: 4, text: ']' },
    ];
    expect(sortEdits(edits).map((e) => e.text)).toEqual(['[', 'Šåvé', ']']);
    expect(applyEdits('Save', edits)).toBe('[Šåvé]');
  });
  it('refuses overlapping edits', () => {
    const edits = [
      { start: 0, end: 5, text: 'a' },
      { start: 3, end: 6, text: 'b' },
    ];
    expect(editsAreSeparate(edits)).toBe(false);
    expect(() => applyEdits('abcdefgh', edits)).toThrow('Edits overlap.');
  });
});

describe('helpers', () => {
  it('finds a span or reports it gone', () => {
    expect(locateSpan('We recieve orders daily', 'recieve')).toEqual({ start: 3, end: 10 });
    expect(locateSpan('We receive orders daily', 'recieve')).toBeNull();
    expect(locateSpan('anything', '')).toBeNull();
  });
  it('normalises line endings', () => {
    expect(normalizeNewlines('a\r\nb\rc\nd')).toBe('a\nb\nc\nd');
  });
  it('knows word characters across scripts', () => {
    expect(isWordChar('a')).toBe(true);
    expect(isWordChar('É')).toBe(true);
    expect(isWordChar('я')).toBe(true);
    expect(isWordChar('7')).toBe(true);
    expect(isWordChar('_')).toBe(true);
    expect(isWordChar(' ')).toBe(false);
    expect(isWordChar('-')).toBe(false);
    expect(isWordChar('')).toBe(false);
  });
  it('tells text from numbers and symbols', () => {
    expect(hasText('Save')).toBe(true);
    expect(hasText('保存')).toBe(true);
    expect(hasText('حفظ')).toBe(true);
    expect(hasText('저장')).toBe(true);
    expect(hasText('$1,284.00')).toBe(false);
    expect(hasText('—')).toBe(false);
    expect(hasText('')).toBe(false);
  });
});

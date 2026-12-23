import { describe, expect, it } from 'vitest';
import { applyEdits } from './edits';
import { buildPattern, contextOf, expandReplacement, findHits, patternError, replaceEdits, replacementFor, type FindOptions } from './find';

const opts = (o: Partial<FindOptions> = {}): FindOptions => ({ matchCase: false, wholeWord: false, regex: false, ...o });
const spans = (text: string, query: string, o: Partial<FindOptions> = {}) => findHits(text, buildPattern(query, opts(o))).map((h) => [h.start, h.end, h.match]);
const replace = (text: string, query: string, template: string, o: Partial<FindOptions> = {}) => applyEdits(text, replaceEdits(text, buildPattern(query, opts(o)), template));

describe('plain text search', () => {
  it('finds every occurrence, ignoring case by default', () => {
    expect(spans('Save. save? SAVE!', 'save')).toEqual([
      [0, 4, 'Save'],
      [6, 10, 'save'],
      [12, 16, 'SAVE'],
    ]);
  });
  it('matches case when asked', () => {
    expect(spans('Save. save? SAVE!', 'save', { matchCase: true })).toEqual([[6, 10, 'save']]);
  });
  it('treats regex characters as plain text', () => {
    expect(spans('Price (USD) is $4.50, not $4x50', '$4.50')).toEqual([[15, 20, '$4.50']]);
    expect(spans('a.b a+b', 'a+b')).toEqual([[4, 7, 'a+b']]);
  });
  it('does not overlap matches', () => {
    expect(spans('aaaa', 'aa')).toEqual([
      [0, 2, 'aa'],
      [2, 4, 'aa'],
    ]);
  });
  it('respects the limit', () => {
    expect(findHits('a a a a a', buildPattern('a', opts()), 3)).toHaveLength(3);
  });
});

describe('whole word', () => {
  it('skips matches inside longer words', () => {
    expect(spans('cat concat cats cat.', 'cat', { wholeWord: true })).toEqual([
      [0, 3, 'cat'],
      [16, 19, 'cat'],
    ]);
  });
  it('treats digits, underscores and accented letters as part of a word', () => {
    expect(spans('log log2 log_in logé (log)', 'log', { wholeWord: true })).toEqual([
      [0, 3, 'log'],
      [22, 25, 'log'],
    ]);
  });
  it('still finds a later whole word after rejecting an overlapping candidate', () => {
    expect(spans('xaa aa', 'aa', { wholeWord: true })).toEqual([[4, 6, 'aa']]);
  });
  it('applies to regex matches too', () => {
    expect(spans('item items item_3 item', 'it\\w+?m', { wholeWord: true, regex: true })).toEqual([
      [0, 4, 'item'],
      [18, 22, 'item'],
    ]);
  });
});

describe('regular expressions', () => {
  it('returns capture groups, with empty strings for groups that did not take part', () => {
    const hits = findHits('2026-03-14 and 2025-11-02', buildPattern('(\\d{4})-(\\d{2})-(\\d{2})|(never)', opts({ regex: true })));
    expect(hits.map((h) => h.groups)).toEqual([
      ['2026', '03', '14', ''],
      ['2025', '11', '02', ''],
    ]);
  });
  it('returns named groups', () => {
    const hits = findHits('Total: 42 items', buildPattern('(?<n>\\d+) (?<unit>\\w+)', opts({ regex: true })));
    expect(hits[0].named).toEqual({ n: '42', unit: 'items' });
    expect(findHits('x', buildPattern('x', opts({ regex: true })))[0].named).toBeNull();
  });
  it('matches line starts and ends inside multi-line text', () => {
    expect(spans('one\ntwo\nthree', '^t\\w+$', { regex: true })).toEqual([
      [4, 7, 'two'],
      [8, 13, 'three'],
    ]);
  });
  it('handles empty matches without looping forever', () => {
    expect(spans('ab', 'x*', { regex: true })).toEqual([
      [0, 0, ''],
      [1, 1, ''],
      [2, 2, ''],
    ]);
    expect(spans('a\nb', '^', { regex: true })).toEqual([
      [0, 0, ''],
      [2, 2, ''],
    ]);
  });
  it('treats an emoji as one character', () => {
    expect(spans('a\u{1F600}b', '.', { regex: true }).map((s) => s[2])).toEqual(['a', '\u{1F600}', 'b']);
  });
  it('accepts everyday patterns that strict unicode mode rejects', () => {
    expect(spans('a-b', 'a\\-b', { regex: true })).toEqual([[0, 3, 'a-b']]);
  });
});

describe('invalid patterns', () => {
  it('explains the problem in a sentence', () => {
    expect(() => buildPattern('(', opts({ regex: true }))).toThrow('That pattern is not valid: unterminated group. Check for an unclosed bracket or a stray backslash.');
    expect(patternError('[a-', opts({ regex: true }))).toMatch(/^That pattern is not valid/);
    expect(patternError('(', opts({ regex: false }))).toBeNull();
    expect(patternError('', opts({ regex: true }))).toBeNull();
    expect(patternError('\\d+', opts({ regex: true }))).toBeNull();
  });
  it('asks for a query when there is none', () => {
    expect(() => buildPattern('', opts())).toThrow('Type something to find.');
  });
});

describe('replacing', () => {
  it('replaces plain text literally, dollar signs included', () => {
    expect(replace('Sign up now. Sign up free.', 'sign up', 'Join')).toBe('Join now. Join free.');
    expect(replace('Cost: 5 USD', 'USD', '$1 & $&')).toBe('Cost: 5 $1 & $&');
  });
  it('fills capture groups in regex mode', () => {
    expect(replace('2026-03-14 and 2025-11-02', '(\\d{4})-(\\d{2})-(\\d{2})', '$3/$2/$1', { regex: true })).toBe('14/03/2026 and 02/11/2025');
    expect(replace('Total: 42 items', '(?<n>\\d+) (?<unit>\\w+)', '$<unit>: $<n>', { regex: true })).toBe('Total: items: 42');
    expect(replace('john smith', '(\\w+) (\\w+)', '$2, $1 ($&)', { regex: true })).toBe('smith, john (john smith)');
  });
  it('supports $$, line breaks and tabs, and leaves unknown references as typed', () => {
    const hit = findHits('price 40', buildPattern('(\\d+)', opts({ regex: true })))[0];
    expect(expandReplacement('$$$1', hit)).toBe('$40');
    expect(expandReplacement('$1\\n$1\\t|\\\\n', hit)).toBe('40\n40\t|\\n');
    expect(expandReplacement('$2 $9 $<nope> $', hit)).toBe('$2 $9 $<nope> $');
    expect(expandReplacement('$10', hit)).toBe('400');
  });
  it('reads two-digit group numbers when that many groups exist', () => {
    const hit = findHits('abcdefghijk', buildPattern('(a)(b)(c)(d)(e)(f)(g)(h)(i)(j)(k)', opts({ regex: true })))[0];
    expect(expandReplacement('$11-$10-$1', hit)).toBe('k-j-a');
  });
  it('can insert at line starts with an empty match', () => {
    expect(replace('one\ntwo', '^', '- ', { regex: true })).toBe('- one\n- two');
  });
  it('leaves out matches that would not change', () => {
    const pattern = buildPattern('save', opts());
    expect(replaceEdits('Save and save', pattern, 'save')).toEqual([{ start: 0, end: 4, text: 'save' }]);
    expect(replacementFor(findHits('Save', pattern)[0], '$&!', pattern)).toBe('$&!');
  });
  it('whole-word replace keeps longer words intact', () => {
    expect(replace('cat concat cats', 'cat', 'dog', { wholeWord: true })).toBe('dog concat cats');
  });
});

describe('contextOf', () => {
  it('shows the match with text on both sides', () => {
    const text = 'Invite your team to this workspace and start planning the next release today';
    const start = text.indexOf('workspace');
    expect(contextOf(text, start, start + 9, 12)).toEqual({ before: '…eam to this ', match: 'workspace', after: ' and start p…' });
  });
  it('does not add an ellipsis at the edges of the text', () => {
    expect(contextOf('Save changes', 0, 4, 20)).toEqual({ before: '', match: 'Save', after: ' changes' });
    expect(contextOf('Save changes', 5, 12, 20)).toEqual({ before: 'Save ', match: 'changes', after: '' });
  });
  it('puts multi-line text on one line', () => {
    expect(contextOf('First line\nSecond\tline', 11, 17, 30)).toEqual({ before: 'First line ', match: 'Second', after: ' line' });
  });
});

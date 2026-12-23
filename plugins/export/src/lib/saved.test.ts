import { describe, expect, it } from 'vitest';
import { outName, unknownOutTokens } from './outname';
import { SAVED_LIMIT, afterRun, framesOf, freeName, lostFrames, nameList, readSaved, seenOf, sinceLastRun, sinceText, utf8Length, whenText, writeSaved, type SavedExport, type Seen } from './saved';
import type { LayerInfo } from './types';

const layer = (id: string, x = 0, extra: Partial<LayerInfo> = {}): LayerInfo => ({ id, name: `Frame ${id}`, width: 100, height: 100, x, y: 0, page: 'Page 1', ...extra });
const entry: SavedExport = { id: 'a', name: 'Proposal', scope: { kind: 'file', match: '' }, order: 'canvas', arranged: [], skip: [], tool: 'combine', options: { kind: 'pdf' }, runs: 3, lastRun: null, seen: [['1:1', 390, 844, 'Cover']] };

describe('readSaved', () => {
  it('reads back what was written', () => {
    expect(readSaved(writeSaved(entry) as string)).toEqual(entry);
    const ran = { ...entry, lastRun: { at: 5, files: 2, size: 900 } };
    expect(readSaved(writeSaved(ran) as string)).toEqual(ran);
  });
  it('gives nothing for an entry it cannot understand', () => {
    for (const bad of [null, { id: 'x' }, { ...entry, scope: { kind: 'selection' } }, { ...entry, tool: 'other' }]) expect(readSaved(JSON.stringify(bad))).toBeNull();
    for (const text of ['', '{', '{}', '[]']) expect(readSaved(text)).toBeNull();
  });
  it('fills in what an older version did not write', () => {
    expect(readSaved(JSON.stringify({ id: 'a', tool: 'batch', scope: { kind: 'picked', ids: ['1:1', 7] } }))).toEqual({
      ...{ id: 'a', name: 'Export', scope: { kind: 'picked', ids: ['1:1'] }, order: 'canvas', arranged: [], skip: [] },
      ...{ tool: 'batch', options: {}, runs: 0, lastRun: null, seen: [] },
    });
  });
});

describe('writeSaved', () => {
  it('counts bytes, not letters', () => {
    for (const text of ['abc', 'é', 'বাংলা', '🙂 ok', '漢字']) expect(utf8Length(text)).toBe(new TextEncoder().encode(text).length);
  });
  it('shortens names first, then forgets the last run, and says when it cannot fit', () => {
    const many = (count: number, name: string): SavedExport => ({ ...entry, seen: Array.from({ length: count }, (_, i): Seen => [`${i}:${i}`, 390, 844, `${name} ${i}`]) });
    const long = readSaved(writeSaved(many(900, 'বাংলা নামের একটি খুব লম্বা ফ্রেম')) as string) as SavedExport;
    expect(long.seen).toHaveLength(900);
    expect(long.seen[0][3]).toHaveLength(24);
    const huge = writeSaved(many(9000, 'Frame')) as string;
    expect(utf8Length(huge)).toBeLessThanOrEqual(SAVED_LIMIT);
    expect((readSaved(huge) as SavedExport).seen).toEqual([]);
    expect(writeSaved({ ...entry, scope: { kind: 'picked', ids: Array.from({ length: 20000 }, (_, i) => `${i}:${i}`) } })).toBeNull();
  });
});

describe('framesOf', () => {
  it('keeps the order made by hand and puts new frames after it', () => {
    const layers = [layer('1', 0), layer('2', 200), layer('3', 400), layer('4', 600)];
    expect(framesOf(layers, { ...entry, arranged: ['3', '1'] }).map((l) => l.id)).toEqual(['3', '1', '2', '4']);
  });
  it('leaves out the skipped ones', () => {
    expect(framesOf([layer('1'), layer('2', 200)], { ...entry, skip: ['1'] }).map((l) => l.id)).toEqual(['2']);
  });
  it('goes page by page, whatever the positions are', () => {
    const layers = [layer('a', 900, { pageAt: 0 }), layer('b', 0, { pageAt: 1 }), layer('c', 0, { pageAt: 0, y: 500 })];
    expect(framesOf(layers, entry).map((l) => l.id)).toEqual(['a', 'c', 'b']);
  });
});

describe('since the last run', () => {
  const seen: Seen[] = [['1', 100, 100, 'Cover'], ['2', 100, 100, 'Prices'], ['9', 100, 100, 'Contact']];
  it('counts new and resized frames and names the missing ones', () => {
    const since = sinceLastRun([layer('1'), layer('2', 0, { width: 120 }), layer('3')], seen);
    expect(since).toEqual({ added: 1, gone: ['Contact'], resized: 1 });
    expect(sinceText(since)).toBe('1 new, 1 gone, 1 resized');
  });
  it('says nothing when it does not know what there was', () => {
    expect(sinceText(sinceLastRun([layer('1')], []))).toBe('');
  });
  const picked: SavedExport = { ...entry, scope: { kind: 'picked', ids: ['1', '2', '9', '10'] }, arranged: ['9', '1', '2', '10'], skip: ['2'], seen };
  it('names picked frames that are gone, but not those left out on purpose', () => {
    expect(lostFrames(picked, [layer('1')])).toEqual(['Contact', 'A frame without a known name']);
    expect(lostFrames({ ...picked, scope: { kind: 'file', match: '' } }, [layer('1')])).toEqual([]);
  });
  it('takes deleted frames off the list after a run, and keeps hidden ones', () => {
    const next = afterRun(picked, { id: picked.id, seen: seenOf([layer('1')]), missing: ['9'], lastRun: { at: 7, files: 1, size: 10 } });
    expect(next).toMatchObject({ scope: { kind: 'picked', ids: ['1', '2', '10'] }, arranged: ['1', '2', '10'], runs: 4, lastRun: { at: 7, files: 1, size: 10 }, seen: seenOf([layer('1')]) });
  });
  it('lists names in words', () => {
    expect(nameList(['A'])).toBe('A');
    expect(nameList(['A', 'B'])).toBe('A and B');
    expect(nameList(['A', 'B', 'C', 'D'])).toBe('A, B, C and D');
    expect(nameList(['A', 'B', 'C', 'D', 'E'])).toBe('A, B, C and 2 more');
  });
  it('says when in words', () => {
    const now = new Date(2026, 11, 23, 12, 0).getTime();
    const ago = (ms: number) => whenText(now - ms, now);
    expect(ago(1000)).toBe('just now');
    expect(ago(5 * 60000)).toBe('5 min ago');
    expect(ago(3600000)).toBe('an hour ago');
    expect(ago(30 * 3600000)).toBe('yesterday');
    expect(ago(5 * 86400000)).toBe('18 Dec');
    expect(ago(400 * 86400000)).toBe('18 Nov 2025');
  });
});

describe('names', () => {
  it('finds a free name', () => {
    expect(freeName('Proposal', ['proposal', 'Proposal 2'])).toBe('Proposal 3');
    expect(freeName(' ', [])).toBe('Export');
  });
  const values = { name: 'Cover', file: 'Acme/Q4', page: 'Deck', section: 'Intro', count: 12, run: 4, now: new Date(2026, 0, 5, 9, 7) };
  it('fills in a file name', () => {
    expect(outName('{file} {date} v{run}', values)).toBe('Acme-Q4 2026-01-05 v4');
    expect(outName('{section} {time}', values)).toBe('Intro 09-07');
    expect(outName('', values)).toBe('Cover');
  });
  it('points out tokens that mean nothing', () => {
    expect(unknownOutTokens('{file} {scale} {scale}')).toEqual(['{scale}']);
    expect(unknownOutTokens('Report')).toEqual([]);
  });
});

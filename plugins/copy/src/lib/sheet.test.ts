import { describe, expect, it } from 'vitest';
import { buildSheetCsv, countWords, diffSheet, parseSheet, sheetStats, type SheetRow } from './sheet';

const ROWS: SheetRow[] = [
  { id: '12:4', page: 'Home', path: 'Hero / Title', text: 'Ship faster, together' },
  { id: '12:5', page: 'Home', path: 'Hero / Body', text: 'Plan, track and release\nfrom one place.' },
  { id: 'I40:2;7:1', page: 'Pricing', path: 'Card / Price', text: 'He said "free"' },
];

describe('buildSheetCsv', () => {
  it('writes the four columns with a header row', () => {
    expect(buildSheetCsv(ROWS)).toBe(
      ['id,page,path,text', '12:4,Home,Hero / Title,"Ship faster, together"', '12:5,Home,Hero / Body,"Plan, track and release\nfrom one place."', 'I40:2;7:1,Pricing,Card / Price,"He said ""free"""'].join('\r\n'),
    );
  });
  it('writes just the header when there is no text', () => {
    expect(buildSheetCsv([])).toBe('id,page,path,text');
  });
});

describe('parseSheet', () => {
  it('round-trips an export', () => {
    const parsed = parseSheet(buildSheetCsv(ROWS));
    expect(parsed.rows).toEqual(ROWS.map((r) => ({ id: r.id, text: r.text })));
    expect(parsed.duplicates).toBe(0);
    expect(parsed.blank).toBe(0);
  });
  it('finds the columns wherever a spreadsheet moved them, and ignores the rest', () => {
    const parsed = parseSheet('Text,notes,ID\nNew title,checked,12:4\n');
    expect(parsed.rows).toEqual([{ id: '12:4', text: 'New title' }]);
  });
  it('reads a file saved by a spreadsheet: BOM, semicolons and CRLF inside cells', () => {
    const parsed = parseSheet('\ufeffid;page;path;text\r\n12:5;Home;Body;"Line one\r\nLine two"\r\n');
    expect(parsed.rows).toEqual([{ id: '12:5', text: 'Line one\nLine two' }]);
  });
  it('keeps the last of repeated ids and counts rows without one', () => {
    const parsed = parseSheet('id,text\n1:1,first\n,orphan\n1:1,second\n1:2,other');
    expect(parsed.rows).toEqual([
      { id: '1:1', text: 'second' },
      { id: '1:2', text: 'other' },
    ]);
    expect(parsed.duplicates).toBe(1);
    expect(parsed.blank).toBe(1);
  });
  it('says what is missing', () => {
    expect(() => parseSheet('')).toThrow('That file is empty.');
    expect(() => parseSheet('name,copy\nA,B')).toThrow('This file needs an "id" column and a "text" column.');
  });
});

describe('diffSheet', () => {
  const file: Record<string, string> = { '12:4': 'Ship faster, together', '12:5': 'Old body' };
  it('sorts rows into changed, unchanged and missing', () => {
    const diff = diffSheet(
      [
        { id: '12:4', text: 'Ship faster, together' },
        { id: '12:5', text: 'New body' },
        { id: '99:9', text: 'Gone' },
      ],
      (id) => (id in file ? file[id] : null),
    );
    expect(diff.unchanged).toBe(1);
    expect(diff.changes).toEqual([{ id: '12:5', before: 'Old body', after: 'New body' }]);
    expect(diff.missing).toEqual(['99:9']);
  });
  it('treats an emptied cell as a change to empty text', () => {
    const diff = diffSheet([{ id: '12:4', text: '' }], (id) => file[id]);
    expect(diff.changes).toEqual([{ id: '12:4', before: 'Ship faster, together', after: '' }]);
  });
});

describe('stats', () => {
  it('counts words', () => {
    expect(countWords('Ship faster, together')).toBe(3);
    expect(countWords('  two\nlines  here ')).toBe(3);
    expect(countWords('— · —')).toBe(0);
    expect(countWords('24 items')).toBe(2);
    expect(countWords('')).toBe(0);
  });
  it('counts Chinese, Japanese and Korean characters one each', () => {
    expect(countWords('保存する')).toBe(4);
    expect(countWords('설정 저장')).toBe(4);
    expect(countWords('Figma を開く')).toBe(4);
  });
  it('totals layers, words and characters', () => {
    expect(sheetStats(ROWS)).toEqual({ layers: 3, words: 13, characters: 21 + 39 + 14 });
    expect(sheetStats([])).toEqual({ layers: 0, words: 0, characters: 0 });
  });
});

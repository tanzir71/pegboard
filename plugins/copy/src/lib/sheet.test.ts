import { describe, expect, it } from 'vitest';
import { openTable, readXlsx, textToRows, writeXlsx } from '@ofp/shared';
import { buildSheetCsv, buildSheetJson, buildSheets, countWords, diffSheet, findColumns, jsonStrings, layerOf, nameKeys, parseSheet, readSheet, readSheetJson, sheetStats, type SheetRow } from './sheet';

const ROWS: SheetRow[] = [
  { id: '12:4', page: 'Home', top: '12:1', frame: 'Hero', path: 'Hero / Title', text: 'Ship faster, together' },
  { id: '12:5', page: 'Home', top: '12:1', frame: 'Hero', path: 'Hero / Body', text: 'Plan, track and release\nfrom one place.' },
  { id: 'I40:2;7:1', page: 'Pricing', top: '40:1', frame: 'Card', path: 'Card / Price', text: 'He said "free"' },
];

/** The export with a new text typed into some rows. */
const edited = (next: Record<string, string>): string[][] => {
  const table = textToRows(buildSheetCsv(ROWS));
  return table.map((row, i) => (i > 0 && next[row[7]] !== undefined ? row.map((c, at) => (at === 5 ? next[row[7]] : c)) : row));
};

describe('buildSheetCsv', () => {
  it('writes the columns a writer needs, with the length and an empty column to fill in', () => {
    expect(buildSheetCsv(ROWS)).toBe(
      [
        'Page,Frame,Layer,Characters,Current text,New text,Notes,ID',
        'Home,Hero,Title,21,"Ship faster, together",,,12:4',
        'Home,Hero,Body,39,"Plan, track and release\nfrom one place.",,,12:5',
        'Pricing,Card,Price,14,"He said ""free""",,,I40:2;7:1',
      ].join('\r\n'),
    );
  });
  it('writes just the header when there is no text', () => {
    expect(buildSheetCsv([])).toBe('Page,Frame,Layer,Characters,Current text,New text,Notes,ID');
  });
  it('does not cut the path of a layer that sits on the page itself', () => {
    expect(layerOf({ id: '1:1', page: 'Home', top: '1:1', frame: '', path: 'Note / draft', text: 'x' })).toBe('Note / draft');
  });
});

describe('buildSheets', () => {
  it('splits by page or by frame, and keeps two frames of one name apart', () => {
    expect(buildSheets(ROWS, 'one').map((s) => [s.name, s.rows.length])).toEqual([['Text', 4]]);
    expect(buildSheets(ROWS, 'page').map((s) => [s.name, s.rows.length])).toEqual([
      ['Home', 3],
      ['Pricing', 2],
    ]);
    const twins = ROWS.concat({ id: '50:2', page: 'Home', top: '50:1', frame: 'Hero', path: 'Hero / Title', text: 'Second' });
    expect(buildSheets(twins, 'frame').map((s) => [s.name, s.rows.length])).toEqual([
      ['Hero', 3],
      ['Card', 2],
      ['Hero', 2],
    ]);
  });
  it('comes back from a real workbook with the text as it was typed', () => {
    const book = readXlsx(writeXlsx(buildSheets(ROWS, 'frame')));
    expect(book.map((s) => s.name)).toEqual(['Hero', 'Card']);
    expect(book[0].rows[2]).toEqual(['Home', 'Hero', 'Body', '39', 'Plan, track and release\nfrom one place.', '', '', '12:5']);
    const file = openTable('edited.xlsx', writeXlsx([{ name: 'Text', rows: edited({ '12:4': '=Ship today' }) }]), textToRows);
    expect(readSheet(file[0].rows)).toEqual({ rows: [{ id: '12:4', text: '=Ship today', page: 'Home', path: 'Hero / Title', was: 'Ship faster, together' }], duplicates: 0, blank: 0, untouched: 2 });
  });
});

describe('reading an edited sheet', () => {
  it('takes the new text and leaves rows without one alone', () => {
    const parsed = readSheet(edited({ 'I40:2;7:1': 'Free' }));
    expect(parsed.rows).toEqual([{ id: 'I40:2;7:1', text: 'Free', page: 'Pricing', path: 'Card / Price', was: 'He said "free"' }]);
    expect(parsed.untouched).toBe(2);
  });
  it('still reads the older four-column export, where the text is edited in place', () => {
    const parsed = parseSheet('id,page,path,text\n12:4,Home,Hero / Title,Ship today\n12:5,Home,Hero / Body,');
    expect(parsed.rows).toEqual([
      { id: '12:4', text: 'Ship today', page: 'Home', path: 'Hero / Title' },
      { id: '12:5', text: '', page: 'Home', path: 'Hero / Body' },
    ]);
  });
  it('finds the columns wherever they were moved and however they were reworded', () => {
    expect(parseSheet('Text,notes,ID\nNew title,checked,12:4\n').rows).toEqual([{ id: '12:4', text: 'New title' }]);
    const moved = findColumns([
      ['Copy review, March', '', '', ''],
      ['Legal notes', 'Our new wording', 'Original', 'Figma ref'],
      ['ok', 'Ship today', 'Ship faster', '12:4'],
    ])!;
    expect(moved.headerRow).toBe(1);
    expect([moved.at.next, moved.at.current, moved.at.id]).toEqual([1, 2, 3]);
    expect(
      readSheet([
        ['Copy review, March', '', '', ''],
        ['Legal notes', 'Our new wording', 'Original', 'Figma ref'],
        ['ok', 'Ship today', 'Ship faster', '12:4'],
      ]).rows,
    ).toEqual([{ id: '12:4', text: 'Ship today', was: 'Ship faster' }]);
  });
  it('works without ids when the layer and its old text are there', () => {
    const parsed = readSheet([
      ['Frame', 'Layer', 'Current text', 'New text'],
      ['Hero', 'Title', 'Ship faster', 'Ship today'],
      ['Hero', '', '', 'Orphan'],
    ]);
    expect(parsed.rows).toEqual([{ id: '', text: 'Ship today', path: 'Hero / Title', was: 'Ship faster' }]);
    expect(parsed.blank).toBe(0 + 1);
  });
  it('takes the text from another column when told to, and then does not compare with it', () => {
    const table = [
      ['ID', 'Current text', 'New text', 'Legal'],
      ['1:1', 'Edited here', '', 'Approved text'],
    ];
    expect(readSheet(table, 1).rows).toEqual([{ id: '1:1', text: 'Edited here' }]);
    expect(readSheet(table, 3).rows).toEqual([{ id: '1:1', text: 'Approved text', was: 'Edited here' }]);
  });
  it('reads a file saved by a spreadsheet: BOM, semicolons and CRLF inside cells', () => {
    const parsed = parseSheet('\ufeffid;page;path;text\r\n12:5;Home;Body;"Line one\r\nLine two"\r\n');
    expect(parsed.rows).toEqual([{ id: '12:5', text: 'Line one\nLine two', page: 'Home', path: 'Body' }]);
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
    expect(() => parseSheet('name,colour\nA,B')).toThrow('No column of this file looks like text to import.');
    expect(() => parseSheet('page,new text\nHome,B')).toThrow('This file needs an "ID" column, or the "Layer" and "Current text" columns');
  });
});

describe('JSON', () => {
  it('writes keys made of layer names, numbered when they repeat', () => {
    const rows = ROWS.slice(0, 2).concat({ ...ROWS[0], id: '12:9', text: 'Again' });
    expect(nameKeys(rows, false)).toEqual(['hero.title', 'hero.body', 'hero.title-2']);
    expect(JSON.parse(buildSheetJson(rows, 'names'))).toEqual({ 'hero.title': 'Ship faster, together', 'hero.body': 'Plan, track and release\nfrom one place.', 'hero.title-2': 'Again' });
    expect(Object.keys(JSON.parse(buildSheetJson(ROWS, 'names')))).toEqual(['home.hero.title', 'home.hero.body', 'pricing.card.price']);
    expect(JSON.parse(buildSheetJson(ROWS, 'ids'))['12:4']).toBe('Ship faster, together');
  });
  it('comes back by name key, with or without the page, by id, and from a nested file', () => {
    const back = readSheetJson(jsonStrings('{"home.hero.title":"Ship today","home.gone":"x"}')!, ROWS);
    expect(back.rows).toEqual([{ id: '12:4', text: 'Ship today' }]);
    expect(back.unknown).toEqual(['home.gone']);
    expect(readSheetJson(jsonStrings('{"hero":{"title":"Nested"}}')!, ROWS).rows).toEqual([{ id: '12:4', text: 'Nested' }]);
    expect(readSheetJson(jsonStrings('{"I40:2;7:1":"Free"}')!, ROWS).rows).toEqual([{ id: 'I40:2;7:1', text: 'Free' }]);
  });
  it('tells keys and texts from a list of records, and names a typing mistake', () => {
    expect(jsonStrings('[{"id":"1:1","text":"A"}]')).toBeNull();
    expect(jsonStrings('{"rows":[{"id":"1:1","text":"A"}]}')).toBeNull();
    expect(() => jsonStrings('{"a": }')).toThrow('This JSON is not complete');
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

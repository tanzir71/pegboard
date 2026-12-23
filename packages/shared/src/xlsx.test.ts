import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { cellAt, columnName, jsonToRows, openTable, readXlsx, showNumber, textToRows, writeXlsx } from './index';

const same = (rows: Array<Array<string | number>>) => readXlsx(writeXlsx([{ name: 'A', rows }]))[0].rows;

/** A workbook as another program would write it: shared strings, styles, gaps. */
function book(sheetData: string, extra: { strings?: string; formats?: string; xfs?: string; setup?: string } = {}): Uint8Array {
  const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  return zipSync({
    'xl/workbook.xml': strToU8(`<x:workbook xmlns:x="m" xmlns:r="${rel}">${extra.setup || ''}<x:sheets><x:sheet name="Data &amp; more" sheetId="1" r:id="rId9"/></x:sheets></x:workbook>`),
    'xl/_rels/workbook.xml.rels': strToU8(
      `<Relationships><Relationship Id="rId9" Type="${rel}/worksheet" Target="/xl/worksheets/s.xml"/><Relationship Id="rId2" Type="${rel}/sharedStrings" Target="sharedStrings.xml"/><Relationship Id="rId3" Type="${rel}/styles" Target="./styles.xml"/></Relationships>`,
    ),
    'xl/worksheets/s.xml': strToU8(`<x:worksheet xmlns:x="m"><x:sheetData>${sheetData}</x:sheetData></x:worksheet>`),
    'xl/sharedStrings.xml': strToU8(`<sst>${extra.strings || ''}</sst>`),
    'xl/styles.xml': strToU8(`<styleSheet><numFmts>${extra.formats || ''}</numFmts><cellXfs>${extra.xfs || '<xf numFmtId="0"/>'}</cellXfs></styleSheet>`),
  });
}

describe('cell names', () => {
  it('goes both ways', () => {
    expect(cellAt('A1')).toEqual({ column: 0, row: 0 });
    expect(cellAt('BC12')).toEqual({ column: 54, row: 11 });
    for (const i of [0, 25, 26, 51, 52, 701, 702, 16383]) expect(cellAt(`${columnName(i)}1`)?.column).toBe(i);
    expect(cellAt('XFE1')).toBeNull();
    expect(cellAt('A')).toBeNull();
  });
});

describe('writeXlsx then readXlsx', () => {
  it('keeps text exactly, whatever it looks like', () => {
    const rows = [
      ['id', 'text'],
      ['12:3', 'Two\nlines & <tags> "quoted"'],
      ['007', '=SUM(A1)'],
      ['  spaced  ', '日本語 🎉 مرحبا'],
      ['_x000D_', 'tab\there'],
    ];
    expect(same(rows)).toEqual(rows);
  });
  it('writes numbers as numbers and keeps empty cells in place', () => {
    expect(same([['a', 'b', 'c'], [1.5, '', 'end'], ['', 0.1 + 0.2, '']])).toEqual([['a', 'b', 'c'], ['1.5', '', 'end'], ['', '0.3']]);
  });
  it('drops what XML cannot hold', () => {
    expect(same([['h'], ['a\u0000b\u000bc\ud800d']])[1]).toEqual(['abcd']);
  });
  it('gives every sheet a name Excel accepts', () => {
    const names = readXlsx(writeXlsx([{ name: 'Home / Hero: v1?', rows: [['a']] }, { name: 'x'.repeat(40), rows: [] }, { name: 'X'.repeat(40), rows: [] }, { name: '', rows: [] }])).map((s) => s.name);
    expect(names[0]).toBe('Home   Hero  v1');
    expect(names[1]).toHaveLength(31);
    expect(new Set(names.map((n) => n.toLowerCase())).size).toBe(4);
    expect(names.every((n) => n.length <= 31)).toBe(true);
  });
  it('cuts a cell at the length Excel allows', () => {
    expect(same([['h'], ['y'.repeat(40000)]])[1][0]).toHaveLength(32767);
  });
  it('has the parts Excel looks for', () => {
    const files = unzipSync(writeXlsx([{ name: 'One', rows: [['a']], widths: [20] }]));
    expect(Object.keys(files).sort()).toEqual(['[Content_Types].xml', '_rels/.rels', 'xl/_rels/workbook.xml.rels', 'xl/styles.xml', 'xl/workbook.xml', 'xl/worksheets/sheet1.xml']);
    expect(strFromU8(files['xl/worksheets/sheet1.xml'])).toContain('<col min="1" max="1" width="20" customWidth="1"/>');
  });
});

describe('readXlsx', () => {
  it('reads shared strings with runs, leaving out reading hints', () => {
    const file = book('<x:row r="1"><x:c r="A1" t="s"><x:v>0</x:v></x:c><x:c r="B1" t="s"><x:v>1</x:v></x:c></x:row>', {
      strings: '<si><r><t>Bold </t></r><r><t xml:space="preserve">rest</t></r></si><si><t>東京</t><rPh sb="0" eb="2"><t>トウキョウ</t></rPh></si>',
    });
    expect(readXlsx(file)).toEqual([{ name: 'Data & more', rows: [['Bold rest', '東京']] }]);
  });
  it('puts cells where their names say and fills the gaps', () => {
    expect(readXlsx(book('<x:row r="2"><x:c r="C2"><x:v>5</x:v></x:c></x:row><x:row r="4"><x:c r="A4" t="b"><x:v>1</x:v></x:c><x:c t="str"><x:f>A1</x:f><x:v>calc</x:v></x:c></x:row>'))[0].rows).toEqual([[], ['', '', '5'], [], ['TRUE', 'calc']]);
  });
  it('shows dates, times and percentages the way the sheet does', () => {
    const file = book('<x:row r="1"><x:c r="A1" s="1"><x:v>46090</x:v></x:c><x:c r="B1" s="2"><x:v>0.125</x:v></x:c><x:c r="C1" s="3"><x:v>46090.75</x:v></x:c><x:c r="D1" s="0"><x:v>46090</x:v></x:c></x:row>', {
      formats: '<numFmt numFmtId="164" formatCode="dd/mm/yyyy\\ hh:mm"/>',
      xfs: '<xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="10"/><xf numFmtId="164"/>',
    });
    expect(readXlsx(file)[0].rows[0]).toEqual(['2026-03-09', '12.5%', '2026-03-09 18:00', '46090']);
  });
  it('says what is wrong with a file it cannot open', () => {
    expect(() => readXlsx(strToU8('a,b'))).toThrow('not an Excel workbook');
    expect(() => readXlsx(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0]))).toThrow('old .xls');
    expect(() => readXlsx(zipSync({ 'word/document.xml': strToU8('<a/>') }))).toThrow('not an Excel workbook');
  });
});

describe('showNumber', () => {
  it('tells dates from money and plain numbers', () => {
    expect(showNumber(1, 'yyyy-mm-dd')).toBe('1900-01-01');
    expect(showNumber(61, 'yyyy-mm-dd')).toBe('1900-03-01');
    expect(showNumber(0, 'd mmm yyyy', true)).toBe('1904-01-01');
    expect(showNumber(1234.5, '"dh"#,##0.00')).toBe('1234.5');
    expect(showNumber(1234.5, '[$USD-409]#,##0.00')).toBe('1234.5');
    expect(showNumber(1.5, '[h]:mm')).toBe('36:00');
    expect(showNumber(0.5, 'h:mm AM/PM')).toBe('12:00');
    expect(showNumber(0.256, '0%')).toBe('26%');
    expect(showNumber(3, 'General')).toBe('3');
  });
});

describe('textToRows', () => {
  it('reads CSV, tabs and Markdown', () => {
    expect(textToRows('a,b\n1,2')).toEqual([['a', 'b'], ['1', '2']]);
    expect(textToRows('a\tb\n1\t2')).toEqual([['a', 'b'], ['1', '2']]);
    expect(textToRows('| a | b |\n| --- | :-: |\n| 1 | x \\| y |\n')).toEqual([['a', 'b'], ['1', 'x | y']]);
    expect(textToRows('[Draft],12')).toEqual([['[Draft]', '12']]);
    expect(textToRows('  ')).toEqual([]);
  });
  it('reads the shapes JSON tables come in', () => {
    expect(jsonToRows('[{"name":"Ada","job":{"title":"Engineer"}},{"name":"Lin","tags":["a","b"]}]')).toEqual([['name', 'job.title', 'tags'], ['Ada', 'Engineer', ''], ['Lin', '', 'a, b']]);
    expect(jsonToRows('{"page":1,"data":{"items":[{"id":1},{"id":2}]}}')).toEqual([['id'], ['1'], ['2']]);
    expect(jsonToRows('[["a","b"],[1,null]]')).toEqual([['a', 'b'], ['1', '']]);
    expect(jsonToRows('{"Jan":12,"Feb":18}')).toEqual([['name', 'value'], ['Jan', '12'], ['Feb', '18']]);
    expect(jsonToRows('["x",true]')).toEqual([['value'], ['x'], ['true']]);
    expect(jsonToRows('[]')).toEqual([]);
    expect(jsonToRows('[{"constructor":1},{"a":2}]')).toEqual([['constructor', 'a'], ['1', ''], ['', '2']]);
  });
  it('explains JSON that is cut off', () => {
    expect(() => textToRows('[{"a": 1},')).toThrow('This JSON is not complete');
  });
});

describe('openTable', () => {
  it('knows a workbook by its bytes and text by its alphabet', () => {
    expect(openTable('any.bin', writeXlsx([{ name: 'S', rows: [['a']] }]), textToRows)).toEqual([{ name: 'S', rows: [['a']] }]);
    expect(openTable('people.csv', new Uint8Array([0x63, 0x61, 0x66, 0xe9]), textToRows)).toEqual([{ name: 'people', rows: [['café']] }]);
    expect(openTable('u.txt', new Uint8Array([0xff, 0xfe, 0x61, 0, 0x09, 0, 0x62, 0]), textToRows)[0].rows).toEqual([['a', 'b']]);
  });
});

import { describe, expect, it } from 'vitest';
import { MAX_CELLS, blankTable, checkTable, columnAlignments, columnWidths, isNumeric, parseTable, tableToCsv } from './tables';

describe('parseTable', () => {
  it('reads tab-separated rows pasted from a spreadsheet', () => {
    expect(parseTable('Plan\tSeats\tPrice\nStarter\t5\t$0\nTeam\t25\t$1,200.00')).toEqual([
      ['Plan', 'Seats', 'Price'],
      ['Starter', '5', '$0'],
      ['Team', '25', '$1,200.00'],
    ]);
  });
  it('reads CSV with quoted commas and trims cells', () => {
    expect(parseTable('name , city\n"Okafor, Maya", Lisbon ')).toEqual([
      ['name', 'city'],
      ['Okafor, Maya', 'Lisbon'],
    ]);
  });
  it('pads short rows so every row has the same number of cells', () => {
    expect(parseTable('a,b,c\n1\n2,3')).toEqual([
      ['a', 'b', 'c'],
      ['1', '', ''],
      ['2', '3', ''],
    ]);
  });
  it('ignores blank lines before and after the data', () => {
    expect(parseTable('\n\na;b\n1;2\n\n')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
    expect(parseTable('')).toEqual([]);
  });
});

describe('blankTable', () => {
  it('names the header cells and leaves the rest empty', () => {
    expect(blankTable(2, 3, true)).toEqual([
      ['Column 1', 'Column 2', 'Column 3'],
      ['', '', ''],
    ]);
    expect(blankTable(2, 2, false)).toEqual([
      ['', ''],
      ['', ''],
    ]);
  });
  it('never returns less than one cell', () => {
    expect(blankTable(0, -4, false)).toEqual([['']]);
    expect(blankTable(2.9, 1.2, false)).toEqual([[''], ['']]);
  });
});

describe('isNumeric', () => {
  it('accepts the usual ways of writing numbers', () => {
    for (const v of ['42', '0', '1,284.00', '1 284,00', '1.284,00', '-4.5%', '+12', '\u22123', '$12', '€ 12,50', '12 €', '(300)', '3.2k', '18M', '.5', 'USD 1,200', '1,200 EUR', ' 7 ', '2026', '1,28']) {
      expect(isNumeric(v), v).toBe(true);
    }
  });
  it('rejects dates, times, phone numbers, codes and words', () => {
    for (const v of ['2026-03-14', '12.03.2026', '14/03/2026', '09:41', '+1 415 555 0132', 'v2', '1st', 'A12', '12 kg', 'ten', '', '—', '1,2,3']) {
      expect(isNumeric(v), v).toBe(false);
    }
  });
});

describe('columnAlignments', () => {
  const rows = [
    ['Plan', 'Seats', 'Price', 'Notes', 'Churn'],
    ['Starter', '5', '$0', '3 seats free', '—'],
    ['Team', '25', '$1,200.00', '', '2.4%'],
    ['Scale', '120', '$9,600.00', 'Annual only', 'n/a'],
  ];
  it('right-aligns columns whose filled body cells are all numbers', () => {
    expect(columnAlignments(rows, true)).toEqual(['left', 'right', 'right', 'left', 'right']);
  });
  it('counts the first row as data when there is no header', () => {
    expect(columnAlignments(rows, false)).toEqual(['left', 'left', 'left', 'left', 'left']);
    expect(columnAlignments([['1', 'a'], ['2', 'b']], false)).toEqual(['right', 'left']);
  });
  it('keeps an all-empty column left-aligned', () => {
    expect(columnAlignments([['h'], [''], ['-']], true)).toEqual(['left']);
    expect(columnAlignments([], true)).toEqual([]);
  });
});

describe('columnWidths', () => {
  it('takes the widest cell, adds padding and rounds up', () => {
    expect(
      columnWidths(
        [
          [40.2, 100],
          [61.4, 80],
        ],
        12,
        240,
      ),
    ).toEqual([86, 124]);
  });
  it('caps wide columns and keeps narrow ones usable', () => {
    expect(columnWidths([[900, 3]], 12, 240)).toEqual([240, 48]);
    expect(columnWidths([[0]], 8, 240, 60)).toEqual([60]);
    expect(columnWidths([[500]], 8, 40)).toEqual([40]);
  });
});

describe('checkTable', () => {
  it('counts rows, columns and cells', () => {
    expect(checkTable([['a', 'b'], ['1', '2'], ['3', '4']])).toEqual({ rows: 3, columns: 2, cells: 6, problem: null });
  });
  it('explains why a table cannot be built', () => {
    expect(checkTable([]).problem).toBe('Paste some rows, or set rows and columns for an empty table.');
    const big = blankTable(MAX_CELLS / 10 + 1, 10, false);
    expect(checkTable(big).problem).toBe(`That is ${MAX_CELLS + 10} cells. Tables stop at ${MAX_CELLS}: trim some rows or columns.`);
    expect(checkTable(blankTable(MAX_CELLS / 10, 10, false)).problem).toBeNull();
  });
});

describe('tableToCsv', () => {
  it('quotes cells that need it', () => {
    expect(tableToCsv([['Plan', 'Price'], ['Team, annual', '$1,200.00'], ['Say "hi"', 'two\nlines']])).toBe('Plan,Price\r\n"Team, annual","$1,200.00"\r\n"Say ""hi""","two\nlines"');
  });
  it('writes tabs when asked, ready to paste into a spreadsheet', () => {
    expect(tableToCsv([['a', 'b,c'], ['1', '2']], '\t')).toBe('a\tb,c\r\n1\t2');
  });
});

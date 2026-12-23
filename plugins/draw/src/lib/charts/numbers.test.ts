import { describe, expect, it } from 'vitest';
import { niceTicks } from '../scale';
import { DEFAULT_FORMAT, readUnit, shorten, writeShare, writeTick, writeValue, type NumberFormat } from './format';
import { monotone } from './lines';
import { squarify } from './round';
import { binsOf, boxStats, quantile } from './spread';
import { addColumn, addRow, firstRowIsHead, guessRoles, isNumeric, missing, parseNumber, pasteCells, pastedCells, removeColumn, removeRow, setCell, setHead, swapTable, textToTable, trimRoles, unitOf, unreadable } from './table';
import { typeOf } from './types';

const as = (style: NumberFormat['style'], decimals: number | null = null, symbol = '$'): NumberFormat => ({ style, symbol, decimals });

describe('reading numbers', () => {
  it('reads the ways people and spreadsheets write them', () => {
    const cases: Array<[string, number | null]> = [
      ['42', 42],
      [' 1,234.5 ', 1234.5],
      ['$4,200', 4200],
      ['-$42', -42],
      ['(42)', -42],
      ['\u221212', -12],
      ['12%', 12],
      ['3,5', 3.5],
      ['1.234.567,8', 1234567.8],
      ['1.2k', 1200],
      ['3M', 3000000],
      ['1 250 kr', 1250],
      ['.5', 0.5],
      ['1e3', 1000],
      ['', null],
      ['n/a', null],
      ['Q1', null],
      ['12 June', null],
    ];
    for (const [raw, value] of cases) expect(parseNumber(raw), raw).toBe(value);
  });
  it('finds the unit most cells are written in', () => {
    expect(readUnit(['$42', '$1,200', ''])).toEqual({ before: '$', after: '' });
    expect(readUnit(['12%', '8.5%'])).toEqual({ before: '', after: '%' });
    expect(readUnit(['12', '8'])).toEqual({ before: '', after: '' });
  });
});

describe('writing numbers', () => {
  it('shortens thousands and millions without rounding into the next unit wrongly', () => {
    expect([999, 1234, 12400, 124000, 999960, 1850000, 12500000, 3.2e9].map((n) => shorten(n, null))).toEqual(['999', '1.2k', '12.4k', '124k', '1M', '1.85M', '12.5M', '3.2B']);
    expect(shorten(1234, 2)).toBe('1.23k');
  });
  it('follows the chosen style', () => {
    expect(writeValue(12400, as('full'))).toBe('12,400');
    expect(writeValue(12400, as('short'))).toBe('12.4k');
    expect(writeValue(12.5, as('percent'))).toBe('12.5%');
    expect(writeValue(-12400, as('money'))).toBe('\u2212$12,400');
    expect(writeValue(12400, as('moneyShort', null, '€'))).toBe('€12.4k');
    expect(writeValue(42, as('money', 2, 'kr'))).toBe('kr 42.00');
    expect(writeValue(3.14159, as('auto'))).toBe('3.14');
    expect(writeValue(3, as('auto', 1))).toBe('3.0');
    // Auto keeps what stood around the numbers in the table.
    expect(writeValue(42, DEFAULT_FORMAT, { before: '$', after: '' })).toBe('$42');
  });
  it('gives one axis one style', () => {
    const k = niceTicks(0, 25000);
    expect(k.values.map((v) => writeTick(v, k, DEFAULT_FORMAT))).toEqual(['0', '5k', '10k', '15k', '20k', '25k']);
    const m = niceTicks(0, 2500000);
    expect(m.values.map((v) => writeTick(v, m, DEFAULT_FORMAT))).toEqual(['0', '0.5M', '1.0M', '1.5M', '2.0M', '2.5M']);
    const small = niceTicks(0, 0.3, 3);
    expect(small.values.map((v) => writeTick(v, small, DEFAULT_FORMAT))).toEqual(['0.0', '0.1', '0.2', '0.3']);
  });
  it('writes shares with one decimal under ten percent', () => {
    expect([0.42, 0.084, 0.05, 0.0004, 0, 1].map((s) => writeShare(s))).toEqual(['42%', '8.4%', '5%', '<0.1%', '0%', '100%']);
    expect(writeShare(1 / 3, 2)).toBe('33.33%');
  });
});

describe('tables', () => {
  const T = textToTable('Month,Revenue,Costs\nJul,42,30\nAug,48,31');
  it('reads tabs, CSV, Markdown and JSON into the same table', () => {
    const want = { head: ['Month', 'Revenue', 'Costs'], rows: [['Jul', '42', '30'], ['Aug', '48', '31']] };
    expect(T).toEqual(want);
    expect(textToTable('Month\tRevenue\tCosts\nJul\t42\t30\nAug\t48\t31')).toEqual(want);
    expect(textToTable('| Month | Revenue | Costs |\n| --- | --- | --- |\n| Jul | 42 | 30 |\n| Aug | 48 | 31 |')).toEqual(want);
    expect(textToTable('[{"Month":"Jul","Revenue":42,"Costs":30},{"Month":"Aug","Revenue":48,"Costs":31}]')).toEqual(want);
  });
  it('knows headings from data', () => {
    expect(firstRowIsHead([['Jul', '42'], ['Aug', '48']])).toBe(false);
    expect(firstRowIsHead([['', '2023', '2024'], ['North', '12', '14']])).toBe(true);
    expect(firstRowIsHead([['Region', '2023', '2024'], ['North', '12', '14']])).toBe(true);
    expect(textToTable('12\n15\n9')).toEqual({ head: ['', ''], rows: [['1', '12'], ['2', '15'], ['3', '9']] });
  });
  it('pastes a block over the table and grows it to fit', () => {
    const cells = pastedCells('50\t60\n70\t80\r\n');
    expect(cells).toEqual([['50', '60'], ['70', '80']]);
    expect(pastedCells('just a value')).toBeNull();
    expect(pasteCells(T, 1, 2, cells as string[][])).toEqual({ head: ['Month', 'Revenue', 'Costs', ''], rows: [['Jul', '42', '30', ''], ['Aug', '48', '50', '60'], ['', '', '70', '80']] });
    expect(pasteCells(T, -1, 1, [['Sales'], ['1']]).head).toEqual(['Month', 'Sales', 'Costs']);
  });
  it('edits without touching the table it was given', () => {
    const copy = JSON.stringify(T);
    expect(setCell(T, 0, 1, '99').rows[0]).toEqual(['Jul', '99', '30']);
    expect(setHead(T, 2, 'Spend').head[2]).toBe('Spend');
    expect(addRow(T).rows[2]).toEqual(['', '', '']);
    expect(removeRow(T, 0).rows).toEqual([['Aug', '48', '31']]);
    expect(addColumn(T, 'Profit')).toEqual({ head: ['Month', 'Revenue', 'Costs', 'Profit'], rows: [['Jul', '42', '30', ''], ['Aug', '48', '31', '']] });
    expect(removeColumn(T, 1).rows[0]).toEqual(['Jul', '30']);
    expect(swapTable(T)).toEqual({ head: ['Month', 'Jul', 'Aug'], rows: [['Revenue', '42', '48'], ['Costs', '30', '31']] });
    expect(JSON.stringify(T)).toBe(copy);
  });
  it('works out which column is what, by name first', () => {
    expect(guessRoles(T, typeOf('grouped').slots)).toEqual({ label: [0], values: [1, 2] });
    expect(guessRoles(T, typeOf('column').slots)).toEqual({ label: [0], values: [1] });
    const candles = textToTable('Date,Close,Open,Low,High\nMon,3,1,0,4\nTue,4,3,2,5');
    expect(guessRoles(candles, typeOf('candlestick').slots)).toEqual({ label: [0], open: [2], high: [4], low: [3], close: [1] });
    const goals = textToTable('Region,Sales,Target\nNorth,284,260\nSouth,212,240');
    expect(guessRoles(goals, typeOf('bullet').slots)).toEqual({ label: [0], values: [1], goal: [2] });
  });
  it('says what is missing in words', () => {
    const names = textToTable('Name,Team\nA,x\nB,y');
    expect(missing(names, typeOf('column'), guessRoles(names, typeOf('column').slots))).toBe('Add a column of numbers.');
    expect(missing(T, typeOf('grouped'), { label: [0], values: [1] })).toBeNull();
    const empty = { head: ['', ''], rows: [['Jul', '']] };
    expect(missing(empty, typeOf('column'), { label: [0], values: [1] })).toBe('There are no numbers in the chosen columns yet.');
  });
  it('tells columns of numbers from text and counts what it cannot read', () => {
    const t = textToTable('Name,A,B\nx,1,one\ny,n/a,2\nz,3,three\nw,4,four');
    expect([0, 1, 2].map((j) => isNumeric(t, j))).toEqual([false, true, false]);
    expect(unreadable(t, [1])).toBe(1);
    expect(unitOf(textToTable('a,$1\nb,$2'), [1])).toEqual({ before: '$', after: '' });
    expect(trimRoles({ values: [1, 7] }, 3)).toEqual({ values: [1] });
  });
});

describe('statistics', () => {
  it('finds quartiles between two values', () => {
    expect(quantile([1, 2, 3, 4], 0.5)).toBe(2.5);
    expect(quantile([1, 2, 3, 4, 5], 0.25)).toBe(2);
  });
  it('ends whiskers at the last value within reach and keeps the rest as outliers', () => {
    expect(boxStats([1, 2, 3, 4, 5, 6, 7, 30])).toEqual({ low: 1, q1: 2.75, median: 4.5, q3: 6.25, high: 7, outliers: [30] });
    expect(boxStats([])).toBeNull();
  });
  it('bins on round numbers and loses no value', () => {
    const bins = binsOf([1, 2, 2, 3, 5, 8, 9, 10], 5);
    expect(bins.map((b) => [b.from, b.to, b.count])).toEqual([[0, 2, 1], [2, 4, 3], [4, 6, 1], [6, 8, 0], [8, 10, 2], [10, 12, 1]]);
    const many = Array.from({ length: 200 }, (_, i) => (i * 37) % 101);
    expect(binsOf(many, 0).reduce((n, b) => n + b.count, 0)).toBe(200);
    expect(binsOf([4, 4, 4], 0)).toEqual([{ from: 3.5, to: 4.5, count: 3 }]);
  });
  it('fills a rectangle with tiles of the right size', () => {
    const box = { x: 0, y: 0, w: 60, h: 40 };
    const sizes = [6, 6, 4, 3, 2, 2, 1];
    const tiles = squarify(sizes, box);
    tiles.forEach((t, i) => {
      expect(t.w * t.h).toBeCloseTo((sizes[i] / 24) * 2400, 6);
      expect(Math.max(t.w / t.h, t.h / t.w)).toBeLessThan(3.1);
      expect(t.x + t.w).toBeLessThanOrEqual(60.000001);
      expect(t.y + t.h).toBeLessThanOrEqual(40.000001);
    });
  });
  it('smooths a line without passing its own values', () => {
    const curves = monotone([{ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 20, y: 10 }, { x: 30, y: 0 }]);
    // Between two equal points the curve stays flat, so there is no hump that the data does not have.
    expect([curves[1].c1.y, curves[1].c2.y]).toEqual([10, 10]);
    for (const c of curves) for (const y of [c.c1.y, c.c2.y]) expect(y >= -1e-9 && y <= 10 + 1e-9).toBe(true);
  });
});

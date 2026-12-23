import { describe, expect, it } from 'vitest';
import { MAX_ROWS, MAX_SERIES, numericLabels, parseChartData, parseNumber, sampleCsv } from './chartData';

describe('parseNumber', () => {
  it('reads plain, grouped, currency and percent numbers', () => {
    expect(parseNumber('42')).toBe(42);
    expect(parseNumber(' -3.5 ')).toBe(-3.5);
    expect(parseNumber('1,234.5')).toBe(1234.5);
    expect(parseNumber('1,234,567')).toBe(1234567);
    expect(parseNumber('$42')).toBe(42);
    expect(parseNumber('12%')).toBe(12);
    expect(parseNumber('3,5')).toBe(3.5);
    expect(parseNumber('1e3')).toBe(1000);
    expect(parseNumber('.5')).toBe(0.5);
  });
  it('returns null for text and blanks', () => {
    expect(parseNumber('')).toBeNull();
    expect(parseNumber('n/a')).toBeNull();
    expect(parseNumber('12 apples')).toBeNull();
    expect(parseNumber('Infinity')).toBeNull();
  });
});

describe('parseChartData', () => {
  it('reads a header, labels and series from CSV', () => {
    const { data, issues } = parseChartData('month,revenue,costs\nJul,42,30\nAug,48,31\n');
    expect(data.labels).toEqual(['Jul', 'Aug']);
    expect(data.series).toEqual([
      { name: 'revenue', values: [42, 48] },
      { name: 'costs', values: [30, 31] },
    ]);
    expect(issues).toEqual([]);
  });

  it('reads TSV pasted from a spreadsheet', () => {
    const { data } = parseChartData('month\trevenue\r\nJul\t1,200\r\nAug\t1,350\r\n');
    expect(data.labels).toEqual(['Jul', 'Aug']);
    expect(data.series[0]).toEqual({ name: 'revenue', values: [1200, 1350] });
  });

  it('names the series when there is no header', () => {
    const { data } = parseChartData('Jul,42,30\nAug,48,31');
    expect(data.labels).toEqual(['Jul', 'Aug']);
    expect(data.series.map((s) => s.name)).toEqual(['Series 1', 'Series 2']);
    expect(data.series[1].values).toEqual([30, 31]);
  });

  it('reads a header of years above a blank corner', () => {
    const { data } = parseChartData(',2023,2024\nNorth,10,12\nSouth,7,9');
    expect(data.series.map((s) => s.name)).toEqual(['2023', '2024']);
    expect(data.labels).toEqual(['North', 'South']);
  });

  it('reads a single column as one numbered series', () => {
    const { data } = parseChartData('visits\n10\n20\n15');
    expect(data.labels).toEqual(['1', '2', '3']);
    expect(data.series).toEqual([{ name: 'visits', values: [10, 20, 15] }]);
    expect(parseChartData('10\n20').data.series[0]).toEqual({ name: 'Series 1', values: [10, 20] });
  });

  it('leaves unreadable cells empty and says how many', () => {
    const { data, issues } = parseChartData('m,a\nJul,42\nAug,n/a\nSep,\nOct,oops');
    expect(data.series[0].values).toEqual([42, null, null, null]);
    expect(issues).toEqual(['2 cells are not a number and left empty.']);
    expect(parseChartData('m,a\nJul,x').issues).toEqual(['1 cell is not a number and left empty.']);
  });

  it('skips blank lines and copes with short rows', () => {
    const { data } = parseChartData('m,a,b\n\nJul,1\n,,\nAug,2,3\n');
    expect(data.labels).toEqual(['Jul', 'Aug']);
    expect(data.series[1].values).toEqual([null, 3]);
  });

  it('caps rows and series and says so', () => {
    const rows = ['label,' + Array.from({ length: MAX_SERIES + 3 }, (_, i) => `s${i}`).join(',')];
    for (let i = 0; i < MAX_ROWS + 5; i++) rows.push(`r${i},` + Array.from({ length: MAX_SERIES + 3 }, () => '1').join(','));
    const { data, issues } = parseChartData(rows.join('\n'));
    expect(data.labels).toHaveLength(MAX_ROWS);
    expect(data.series).toHaveLength(MAX_SERIES);
    expect(issues).toEqual([`Only the first ${MAX_ROWS} of ${MAX_ROWS + 5} rows are used.`, `Only the first ${MAX_SERIES} of ${MAX_SERIES + 3} series are used.`]);
  });

  it('returns empty data for empty text', () => {
    expect(parseChartData('  \n ').data).toEqual({ labels: [], series: [] });
  });
});

describe('numericLabels', () => {
  it('returns numbers only when every label is one', () => {
    expect(numericLabels(['1', '2.5', '10'])).toEqual([1, 2.5, 10]);
    expect(numericLabels(['1', 'two'])).toBeNull();
    expect(numericLabels([])).toBeNull();
  });
});

describe('sampleCsv', () => {
  it('gives the same table for the same seed', () => {
    expect(sampleCsv('series', 5)).toBe(sampleCsv('series', 5));
    expect(sampleCsv('series', 5)).not.toBe(sampleCsv('series', 6));
  });

  it('writes six months of two or three series that parse cleanly', () => {
    for (const seed of [1, 2, 3, 99]) {
      const parsed = parseChartData(sampleCsv('series', seed));
      expect(parsed.issues).toEqual([]);
      expect(parsed.data.labels).toHaveLength(6);
      expect([2, 3]).toContain(parsed.data.series.length);
      expect(parsed.data.series[0].name).toBe('revenue');
      for (const s of parsed.data.series) for (const v of s.values) expect(v).toBeGreaterThanOrEqual(4);
    }
  });

  it('writes numeric x values for scatter charts', () => {
    const parsed = parseChartData(sampleCsv('scatter', 3));
    expect(numericLabels(parsed.data.labels)).toHaveLength(14);
    expect(parsed.data.series.map((s) => s.name)).toEqual(['basic', 'pro']);
  });

  it('writes one positive series for donuts', () => {
    const parsed = parseChartData(sampleCsv('parts', 3));
    expect(parsed.data.labels).toEqual(['Search', 'Direct', 'Social', 'Email', 'Referral']);
    expect(parsed.data.series).toHaveLength(1);
    for (const v of parsed.data.series[0].values) expect(v).toBeGreaterThan(0);
  });
});

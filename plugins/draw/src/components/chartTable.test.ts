import { describe, expect, it } from 'vitest';
import { parseChartData, sampleCsv } from '../lib/chartData';
import { addRow, addSeries, readTable, removeRow, setCell, setLabel, setName, writeTable } from './chartTable';

describe('readTable', () => {
  it('reads the header and the rows as raw text', () => {
    expect(readTable('month,revenue,costs\nJul,42,30\nAug,4.,')).toEqual({
      names: ['revenue', 'costs'],
      rows: [
        { label: 'Jul', cells: ['42', '30'] },
        { label: 'Aug', cells: ['4.', ''] },
      ],
    });
  });

  it('names series when there is no header, and numbers the labels of a single column', () => {
    expect(readTable('Jul,42\nAug,48').names).toEqual(['Series 1']);
    expect(readTable('10\n20')).toEqual({ names: ['Series 1'], rows: [{ label: '1', cells: ['10'] }, { label: '2', cells: ['20'] }] });
    expect(readTable('')).toEqual({ names: ['Series 1'], rows: [] });
  });

  it('agrees with the chart parser about what is a label, a name and a value', () => {
    const inputs = [
      sampleCsv('series', 3),
      sampleCsv('scatter', 3),
      sampleCsv('parts', 3),
      ',2023,2024\nNorth,10,12\nSouth,7,9',
      'Jul,42,30\nAug,48,31',
      'visits\n10\n20\n15',
      'm\ta\tb\r\nJul\t1,200\t3\r\n\r\nAug\t2\t',
    ];
    for (const csv of inputs) {
      const table = readTable(csv);
      const parsed = parseChartData(csv).data;
      expect(table.names).toEqual(parsed.series.map((s) => s.name));
      expect(table.rows.map((r) => r.label)).toEqual(parsed.labels);
      expect(table.rows.map((r) => r.cells.length)).toEqual(parsed.labels.map(() => parsed.series.length));
    }
  });
});

describe('writeTable', () => {
  it('writes a blank-corner header so the names are always read as names', () => {
    expect(writeTable({ names: ['2023', '2024'], rows: [{ label: 'North', cells: ['10', '12'] }] })).toBe(',2023,2024\nNorth,10,12');
    const parsed = parseChartData(writeTable({ names: ['2023', ''], rows: [{ label: 'North', cells: ['10', '12'] }] })).data;
    expect(parsed.series.map((s) => s.name)).toEqual(['2023', 'Series 2']);
    expect(parsed.labels).toEqual(['North']);
  });

  it('keeps a first row whose value is not a number yet from being taken for a header', () => {
    const csv = writeTable({ names: ['Series 1'], rows: [{ label: 'Jul', cells: ['abc'] }, { label: 'Aug', cells: ['48'] }] });
    const parsed = parseChartData(csv).data;
    expect(parsed.labels).toEqual(['Jul', 'Aug']);
    expect(parsed.series[0].values).toEqual([null, 48]);
  });

  it('quotes cells that would be taken for a separator', () => {
    const table = { names: ['a;b;c'], rows: [{ label: 'Smith, Jones', cells: ['1,5'] }, { label: 'Say "hi"', cells: ['2'] }] };
    const csv = writeTable(table);
    expect(csv).toBe(',"a;b;c"\n"Smith, Jones","1,5"\n"Say ""hi""",2');
    expect(readTable(csv)).toEqual(table);
  });

  it('leaves out rows with nothing in them and round-trips the rest', () => {
    const table = { names: ['Revenue'], rows: [{ label: 'Jan', cells: ['42'] }, { label: '', cells: [''] }, { label: 'Feb', cells: [''] }, { label: '', cells: ['7'] }] };
    const csv = writeTable(table);
    expect(csv).toBe(',Revenue\nJan,42\nFeb,\n,7');
    expect(readTable(csv).rows).toEqual([table.rows[0], table.rows[2], table.rows[3]]);
  });

  it('round-trips the sample data', () => {
    for (const kind of ['series', 'scatter', 'parts'] as const) {
      const csv = sampleCsv(kind, 5);
      expect(parseChartData(writeTable(readTable(csv))).data).toEqual(parseChartData(csv).data);
    }
  });
});

describe('edits', () => {
  const table = readTable(',Revenue\nJan,42\nFeb,58');

  it('changes one cell, label or name without touching the rest', () => {
    expect(setCell(table, 1, 0, '60').rows).toEqual([{ label: 'Jan', cells: ['42'] }, { label: 'Feb', cells: ['60'] }]);
    expect(setLabel(table, 0, 'January').rows[0]).toEqual({ label: 'January', cells: ['42'] });
    expect(setName(table, 0, 'Sales').names).toEqual(['Sales']);
    expect(table.rows[1].cells).toEqual(['58']);
  });

  it('adds and removes rows and series', () => {
    expect(addRow(table).rows[2]).toEqual({ label: '', cells: [''] });
    expect(removeRow(table, 0).rows).toEqual([{ label: 'Feb', cells: ['58'] }]);
    const wider = addSeries(table);
    expect(wider.names).toEqual(['Revenue', 'Series 2']);
    expect(wider.rows[0].cells).toEqual(['42', '']);
    expect(writeTable(wider)).toBe(',Revenue,Series 2\nJan,42,\nFeb,58,');
  });
});

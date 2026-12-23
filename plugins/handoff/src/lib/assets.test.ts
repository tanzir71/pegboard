import { describe, expect, it } from 'vitest';
import { parseCsv } from '@ofp/shared';
import {
  ASSET_PRESETS,
  constraintLabel,
  exportFileName,
  findIssues,
  manifestCsv,
  missing2x,
  missingFromPreset,
  outputSize,
  presetById,
  sameSettings,
  settingsLabel,
  summarize,
  unsafeReasons,
  type AssetItem,
  type AssetSetting,
} from './assets';

const png = (value: number, suffix = value === 1 ? '' : `@${value}x`): AssetSetting => ({ format: 'PNG', suffix, constraint: 'scale', value });
const svg: AssetSetting = { format: 'SVG', suffix: '', constraint: 'scale', value: 1 };
const item = (id: string, name: string, settings: AssetSetting[], width = 24, height = 24): AssetItem => ({ id, name, type: 'FRAME', width, height, settings });

describe('presets', () => {
  it('offers the four presets from the brief', () => {
    expect(ASSET_PRESETS.map((p) => p.label)).toEqual(['PNG 1x and 2x', 'PNG 1x, 2x and 3x', 'SVG', 'PDF']);
    expect(presetById('png-3')?.settings).toEqual([png(1), png(2), png(3)]);
    expect(presetById('pdf')?.settings).toEqual([{ format: 'PDF', suffix: '', constraint: 'scale', value: 1 }]);
    expect(presetById('nope')).toBeNull();
  });
  it('adds only what a layer does not have yet', () => {
    const preset = presetById('png-3')!;
    expect(missingFromPreset([png(1), svg], preset)).toEqual([png(2), png(3)]);
    expect(missingFromPreset([png(1), png(2), png(3)], preset)).toEqual([]);
  });
  it('compares setting lists', () => {
    expect(sameSettings([png(1), png(2)], [png(1), png(2)])).toBe(true);
    expect(sameSettings([png(1), png(2)], [png(2), png(1)])).toBe(false);
    expect(sameSettings([png(1)], [png(1), png(2)])).toBe(false);
  });
});

describe('file names and sizes', () => {
  it('names a file the way Figma does: layer name, suffix, extension', () => {
    expect(exportFileName('icon/arrow', png(2))).toBe('icon/arrow@2x.png');
    expect(exportFileName('Logo', svg)).toBe('Logo.svg');
    expect(exportFileName('Hero', { format: 'JPG', suffix: '-large', constraint: 'width', value: 1200 })).toBe('Hero-large.jpg');
  });
  it('labels the size constraint', () => {
    expect(constraintLabel(png(2))).toBe('2x');
    expect(constraintLabel(png(1.5))).toBe('1.5x');
    expect(constraintLabel({ format: 'PNG', suffix: '', constraint: 'width', value: 512 })).toBe('w512');
    expect(constraintLabel({ format: 'JPG', suffix: '', constraint: 'height', value: 200 })).toBe('h200');
    expect(constraintLabel(svg)).toBe('');
    expect(settingsLabel(item('1', 'a', [png(1), png(2), svg]))).toBe('PNG 1x, PNG 2x, SVG');
  });
  it('works out the pixel size of each file', () => {
    const hero = item('1', 'Hero', [], 300, 200);
    expect(outputSize(hero, png(2))).toEqual({ width: 600, height: 400 });
    expect(outputSize(hero, { format: 'PNG', suffix: '', constraint: 'width', value: 150 })).toEqual({ width: 150, height: 100 });
    expect(outputSize(hero, { format: 'PNG', suffix: '', constraint: 'height', value: 50 })).toEqual({ width: 75, height: 50 });
    expect(outputSize(hero, svg)).toEqual({ width: 300, height: 200 });
  });
});

describe('unsafe names', () => {
  it('passes ordinary names, including folders', () => {
    expect(unsafeReasons('icon/arrow-right')).toEqual([]);
    expect(unsafeReasons('Hero image 2')).toEqual([]);
    expect(unsafeReasons('logo.dark')).toEqual([]);
  });
  it('lists the characters a file system refuses', () => {
    expect(unsafeReasons('icon: arrow?')).toEqual(['contains : ?']);
    expect(unsafeReasons('a\\b|c*')).toEqual(['contains \\ | *']);
    expect(unsafeReasons('tab\there')).toEqual(['contains control character']);
  });
  it('catches spaces, dots, empty folders and reserved names', () => {
    expect(unsafeReasons(' Logo')).toEqual(['starts or ends with a space']);
    expect(unsafeReasons('Logo.')).toEqual(['ends with a dot']);
    expect(unsafeReasons('icons//arrow')).toEqual(['has an empty folder name']);
    expect(unsafeReasons('   ')).toEqual(['has no name']);
    expect(unsafeReasons('icons/CON')).toEqual(['uses a name Windows reserves']);
  });
});

describe('findIssues', () => {
  const items = [
    item('1', 'icon/arrow', [png(1), png(2)]),
    item('2', 'Icon/Arrow', [png(1), png(2)]),
    item('3', 'Logo', [png(1), svg]),
    item('4', 'Hero: wide', [png(1), png(2)], 1200, 400),
    item('5', 'Mark', [svg]),
    item('6', 'Badge', [png(2), png(2)]),
  ];
  const issues = findIssues(items);
  it('flags files that two layers would both write, ignoring case', () => {
    expect(issues.filter((i) => i.kind === 'duplicate')).toEqual([
      { kind: 'duplicate', ids: ['1', '2'], title: 'icon/arrow.png', detail: '2 layers write this file' },
      { kind: 'duplicate', ids: ['1', '2'], title: 'icon/arrow@2x.png', detail: '2 layers write this file' },
      { kind: 'duplicate', ids: ['6'], title: 'Badge@2x.png', detail: 'Badge has 2 settings that write this file' },
    ]);
  });
  it('flags names with characters unsafe for files', () => {
    expect(issues.filter((i) => i.kind === 'unsafe')).toEqual([{ kind: 'unsafe', ids: ['4'], title: 'Hero: wide', detail: 'Name contains :' }]);
  });
  it('flags raster exports without a 2x, and leaves vector-only layers alone', () => {
    expect(issues.filter((i) => i.kind === 'no2x')).toEqual([{ kind: 'no2x', ids: ['3'], title: 'Logo', detail: 'PNG has no 2x' }]);
    expect(missing2x(item('x', 'x', [svg]))).toEqual([]);
    expect(missing2x(item('x', 'x', [{ format: 'PNG', suffix: '', constraint: 'width', value: 512 }]))).toEqual([]);
    expect(missing2x(item('x', 'x', [png(1), { format: 'JPG', suffix: '', constraint: 'scale', value: 3 }]))).toEqual(['PNG', 'JPG']);
  });
  it('counts layers, files and each kind of issue', () => {
    expect(summarize(items, issues)).toEqual({ layers: 6, files: 11, duplicate: 3, unsafe: 1, no2x: 1 });
  });
  it('finds nothing in a clean list', () => {
    expect(findIssues([item('1', 'a', [png(1), png(2)]), item('2', 'b', [svg])])).toEqual([]);
  });
});

describe('manifestCsv', () => {
  it('writes one row per file with its size and issues', () => {
    const csv = manifestCsv([item('1', 'Logo', [png(1), svg], 120, 28), item('2', 'Hero, wide', [png(1), png(2)], 1200, 400), item('3', 'hero, wide', [png(2)], 10, 10)]);
    expect(parseCsv(csv)).toEqual([
      ['Layer', 'Type', 'Width', 'Height', 'Format', 'Size', 'Suffix', 'File', 'Output width', 'Output height', 'Issues'],
      ['Logo', 'FRAME', '120', '28', 'PNG', '1x', '', 'Logo.png', '120', '28', 'PNG has no 2x'],
      ['Logo', 'FRAME', '120', '28', 'SVG', '', '', 'Logo.svg', '120', '28', 'PNG has no 2x'],
      ['Hero, wide', 'FRAME', '1200', '400', 'PNG', '1x', '', 'Hero, wide.png', '1200', '400', ''],
      ['Hero, wide', 'FRAME', '1200', '400', 'PNG', '2x', '@2x', 'Hero, wide@2x.png', '2400', '800', 'Duplicate file name'],
      ['hero, wide', 'FRAME', '10', '10', 'PNG', '2x', '@2x', 'hero, wide@2x.png', '20', '20', 'Duplicate file name'],
    ]);
    expect(csv.split('\r\n')[3]).toBe('"Hero, wide",FRAME,1200,400,PNG,1x,,"Hero, wide.png",1200,400,');
  });
  it('writes only the header for an empty list', () => {
    expect(manifestCsv([])).toBe('Layer,Type,Width,Height,Format,Size,Suffix,File,Output width,Output height,Issues\r\n');
  });
});

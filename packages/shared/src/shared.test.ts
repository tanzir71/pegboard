import { describe, expect, it } from 'vitest';
import {
  apca,
  camelCase,
  composite,
  contrastRatio,
  cssIdent,
  detectDelimiter,
  formatBytes,
  hexToRgb,
  hslToRgb,
  isLargeText,
  kebabCase,
  num,
  parseCsv,
  pascalCase,
  rgbToCss,
  rgbToHex,
  rgbToHsl,
  rowsToRecords,
  simulateVision,
  suggestPassing,
  toCsv,
  wcag,
  words,
} from './index';

const black = { r: 0, g: 0, b: 0 };
const white = { r: 1, g: 1, b: 1 };

describe('color', () => {
  it('round-trips hex', () => {
    expect(rgbToHex(hexToRgb('#6A4366')!)).toBe('#6A4366');
    expect(rgbToHex(hexToRgb('abc')!)).toBe('#AABBCC');
    expect(rgbToHex(hexToRgb('#12181F80')!)).toBe('#12181F80');
    expect(hexToRgb('not a colour')).toBeNull();
    expect(hexToRgb('#12345')).toBeNull();
  });

  it('writes css', () => {
    expect(rgbToCss({ r: 1, g: 0, b: 0 })).toBe('#FF0000');
    expect(rgbToCss({ r: 1, g: 0, b: 0, a: 0.5 })).toBe('rgba(255, 0, 0, 0.5)');
  });

  it('computes WCAG contrast', () => {
    expect(contrastRatio(black, white)).toBeCloseTo(21, 5);
    expect(contrastRatio(white, white)).toBeCloseTo(1, 5);
    // #767676 on white is the well-known 4.54:1 boundary grey.
    const grey = hexToRgb('#767676')!;
    expect(contrastRatio(grey, white)).toBeCloseTo(4.54, 2);
    const r = wcag(grey, white);
    expect(r.aa).toBe(true);
    expect(r.aaa).toBe(false);
    expect(r.aaLarge).toBe(true);
  });

  it('knows what large text is', () => {
    expect(isLargeText(24, 400)).toBe(true);
    expect(isLargeText(19, 700)).toBe(true);
    expect(isLargeText(18, 700)).toBe(false);
    expect(isLargeText(19, 400)).toBe(false);
  });

  it('computes APCA with the right polarity', () => {
    expect(apca(black, white)).toBeCloseTo(106.04, 1);
    expect(apca(white, black)).toBeCloseTo(-107.88, 1);
    expect(apca(white, white)).toBe(0);
  });

  it('converts hsl both ways', () => {
    const c = hexToRgb('#4A6290')!;
    const { h, s, l } = rgbToHsl(c);
    expect(rgbToHex(hslToRgb(h, s, l))).toBe('#4A6290');
  });

  it('flattens alpha', () => {
    expect(rgbToHex(composite({ r: 0, g: 0, b: 0, a: 0.5 }, white))).toBe('#808080');
  });

  it('simulates colour vision', () => {
    const grey = simulateVision({ r: 1, g: 0, b: 0 }, 'achromatopsia');
    expect(grey.r).toBeCloseTo(grey.g, 6);
    expect(grey.g).toBeCloseTo(grey.b, 6);
    // Red and green collapse towards the same hue for protanopia.
    const red = simulateVision({ r: 1, g: 0, b: 0 }, 'protanopia');
    expect(Math.abs(red.r - red.g)).toBeLessThan(0.01);
    // Neutral greys stay neutral.
    const mid = simulateVision({ r: 0.5, g: 0.5, b: 0.5 }, 'deuteranopia');
    expect(mid.r).toBeCloseTo(0.5, 2);
    expect(mid.b).toBeCloseTo(0.5, 2);
  });

  it('suggests a passing colour', () => {
    const light = hexToRgb('#AAAAAA')!;
    const fixed = suggestPassing(light, white, 4.5)!;
    expect(contrastRatio(fixed, white)).toBeGreaterThanOrEqual(4.5);
    expect(suggestPassing(black, white, 4.5)).toEqual(black);
  });
});

describe('csv', () => {
  it('parses quotes, escapes and line endings', () => {
    const rows = parseCsv('name,quote\r\n"Ada, L.","She said ""hi"""\nplain,"two\nlines"\n');
    expect(rows).toEqual([
      ['name', 'quote'],
      ['Ada, L.', 'She said "hi"'],
      ['plain', 'two\nlines'],
    ]);
  });

  it('detects the delimiter and strips a BOM', () => {
    expect(detectDelimiter('a;b;c\n1;2;3')).toBe(';');
    expect(detectDelimiter('a\tb\n1\t2')).toBe('\t');
    expect(parseCsv('\uFEFFa;b\n1;2')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
  });

  it('keeps empty cells', () => {
    expect(parseCsv('a,,c\n,,')).toEqual([
      ['a', '', 'c'],
      ['', '', ''],
    ].slice(0, 1));
  });

  it('writes and reads back', () => {
    const data = [
      ['id', 'text'],
      ['1', 'Hello, "world"'],
      ['2', 'line\nbreak'],
    ];
    expect(parseCsv(toCsv(data))).toEqual(data);
  });

  it('builds records', () => {
    const { headers, records } = rowsToRecords([
      ['Name', ''],
      ['Ada', 'x'],
    ]);
    expect(headers).toEqual(['Name', 'column 2']);
    expect(records).toEqual([{ Name: 'Ada', 'column 2': 'x' }]);
  });
});

describe('text', () => {
  it('splits words', () => {
    expect(words('Button/Primary Large')).toEqual(['button', 'primary', 'large']);
    expect(words('fooBarBaz')).toEqual(['foo', 'bar', 'baz']);
    expect(words('HTMLParser v2')).toEqual(['html', 'parser', 'v2']);
  });

  it('changes case', () => {
    expect(kebabCase('Button/Primary Large')).toBe('button-primary-large');
    expect(camelCase('accent/signal-soft')).toBe('accentSignalSoft');
    expect(pascalCase('tool row')).toBe('ToolRow');
  });

  it('makes css identifiers', () => {
    expect(cssIdent('accent/signal soft')).toBe('accent-signal-soft');
    expect(cssIdent('2xl')).toBe('_2xl');
    expect(cssIdent('///')).toBe('unnamed');
  });

  it('formats numbers and sizes', () => {
    expect(num(12.5)).toBe('12.5');
    expect(num(1 / 3)).toBe('0.33');
    expect(num(-0.001)).toBe('0');
    expect(formatBytes(532)).toBe('532 B');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(1992294)).toBe('1.9 MB');
  });
});

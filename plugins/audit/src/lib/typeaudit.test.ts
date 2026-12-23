import { describe, expect, it } from 'vitest';
import { createTally, flagsFor, lineHeightLabel, lineHeightRatio, sizeLabel, styleLabel, summarizeType, typeTable, type TypeUse } from './typeaudit';

const use = (layerId: string, over: Partial<TypeUse> = {}): TypeUse => ({
  layerId,
  family: 'Inter',
  style: 'Regular',
  size: 16,
  lineHeight: { unit: 'PIXELS', value: 24 },
  styleName: 'Body/M',
  missingFont: false,
  ...over,
});

describe('line height', () => {
  it('turns pixels and percent into a multiple of the size', () => {
    expect(lineHeightRatio({ unit: 'PIXELS', value: 24 }, 16)).toBe(1.5);
    expect(lineHeightRatio({ unit: 'PERCENT', value: 120 }, 16)).toBe(1.2);
    expect(lineHeightRatio({ unit: 'AUTO' }, 16)).toBeNull();
  });

  it('labels each unit', () => {
    expect(lineHeightLabel({ unit: 'PIXELS', value: 24 })).toBe('24 px');
    expect(lineHeightLabel({ unit: 'PERCENT', value: 133.333 })).toBe('133.33%');
    expect(lineHeightLabel({ unit: 'AUTO' })).toBe('Auto');
  });
});

describe('flagsFor', () => {
  it('flags sizes under 12 px', () => {
    expect(flagsFor({ size: 11, ratio: 1.5, missing: false, unstyledLayers: 0 })).toEqual(['small']);
    expect(flagsFor({ size: 12, ratio: 1.5, missing: false, unstyledLayers: 0 })).toEqual([]);
  });

  it('flags line height under 1.2 only at 16 px and below', () => {
    expect(flagsFor({ size: 16, ratio: 1.1, missing: false, unstyledLayers: 0 })).toEqual(['tight']);
    expect(flagsFor({ size: 14, ratio: 16.8 / 14, missing: false, unstyledLayers: 0 })).toEqual([]);
    expect(flagsFor({ size: 17, ratio: 1.1, missing: false, unstyledLayers: 0 })).toEqual([]);
    expect(flagsFor({ size: 48, ratio: 1, missing: false, unstyledLayers: 0 })).toEqual([]);
    expect(flagsFor({ size: 14, ratio: null, missing: false, unstyledLayers: 0 })).toEqual([]);
  });

  it('stacks flags in a fixed order', () => {
    expect(flagsFor({ size: 10, ratio: 1, missing: true, unstyledLayers: 2 })).toEqual(['missing', 'small', 'tight', 'unstyled']);
  });
});

describe('tally', () => {
  it('makes one row per distinct combination and counts each layer once', () => {
    const tally = createTally();
    tally.add(use('1'));
    tally.add(use('1'));
    tally.add(use('2'));
    tally.add(use('3', { style: 'Semi Bold', size: 24, lineHeight: { unit: 'PIXELS', value: 32 }, styleName: 'Heading/S' }));
    tally.add(use('4', { lineHeight: { unit: 'PERCENT', value: 150 } }));
    const rows = tally.rows();
    expect(rows.map((r) => [r.style, r.size, r.lineHeight, r.layers])).toEqual([
      ['Semi Bold', 24, '32 px', 1],
      ['Regular', 16, '24 px', 2],
      ['Regular', 16, '150%', 1],
    ]);
    expect(rows[1].ids).toEqual(['1', '2']);
    expect(rows[1].ratio).toBe(1.5);
  });

  it('tells apart styled, unstyled and half-styled combinations', () => {
    const tally = createTally();
    tally.add(use('1'));
    tally.add(use('2', { styleName: null }));
    tally.add(use('3', { size: 14, styleName: null }));
    tally.add(use('4', { size: 12, styleName: 'Caption' }));
    tally.add(use('5', { size: 12, styleName: 'Label' }));
    const [body, small, caption] = tally.rows();
    expect([body.styled, body.unstyledLayers, body.styleNames, body.flags]).toEqual(['some', 1, ['Body/M'], ['unstyled']]);
    expect([body.ids, body.unstyledIds]).toEqual([['1', '2'], ['2']]);
    expect([small.styled, small.unstyledLayers, small.styleNames, small.flags]).toEqual(['none', 1, [], ['unstyled']]);
    expect([caption.styled, caption.unstyledLayers, caption.styleNames, caption.flags]).toEqual(['all', 0, ['Caption', 'Label'], []]);
  });

  it('merges sizes that differ only by float dust', () => {
    const tally = createTally();
    tally.add(use('1', { size: 14 }));
    tally.add(use('2', { size: 14.0000001 }));
    tally.add(use('3', { size: 14.5 }));
    expect(tally.rows().map((r) => [r.size, r.layers])).toEqual([
      [14.5, 1],
      [14, 2],
    ]);
  });

  it('carries a missing font onto its row', () => {
    const tally = createTally();
    tally.add(use('1', { family: 'Brandon', missingFont: true }));
    tally.add(use('2'));
    const rows = tally.rows();
    expect(rows.find((r) => r.family === 'Brandon')!.flags).toEqual(['missing']);
    expect(rows.find((r) => r.family === 'Inter')!.flags).toEqual([]);
  });

  it('sorts largest first, then by family and style', () => {
    const tally = createTally();
    tally.add(use('1', { size: 12 }));
    tally.add(use('2', { size: 32, family: 'Geist' }));
    tally.add(use('3', { size: 32, family: 'Inter', style: 'Bold' }));
    tally.add(use('4', { size: 32, family: 'Geist', style: 'Bold' }));
    expect(tally.rows().map((r) => `${r.size} ${r.family} ${r.style}`)).toEqual(['32 Geist Bold', '32 Geist Regular', '32 Inter Bold', '12 Inter Regular']);
  });
});

describe('summary', () => {
  const build = (sizes: number[]) => {
    const tally = createTally();
    sizes.forEach((size, i) => tally.add(use(String(i), { size, lineHeight: { unit: 'AUTO' } })));
    return tally.rows();
  };

  it('counts sizes, families and flagged rows', () => {
    const tally = createTally();
    tally.add(use('1'));
    tally.add(use('2', { size: 10 }));
    tally.add(use('3', { family: 'Geist Mono', size: 12, styleName: null }));
    const s = summarizeType(tally.rows(), 3);
    expect(s).toEqual({ combinations: 3, textLayers: 3, sizes: [10, 12, 16], families: ['Geist Mono', 'Inter'], tooManySizes: false, flagged: 2 });
  });

  it('warns past eight distinct sizes', () => {
    expect(summarizeType(build([10, 12, 14, 16, 18, 20, 24, 32]), 8).tooManySizes).toBe(false);
    const nine = summarizeType(build([10, 12, 14, 16, 18, 20, 24, 32, 48]), 9);
    expect(nine.tooManySizes).toBe(true);
    expect(nine.sizes).toHaveLength(9);
  });
});

describe('labels', () => {
  it('writes size over line height', () => {
    expect(sizeLabel({ size: 16, lineHeight: '24 px' })).toBe('16 / 24 px');
    expect(sizeLabel({ size: 13.5, lineHeight: 'Auto' })).toBe('13.5 / Auto');
  });

  it('words the text styles', () => {
    expect(styleLabel({ styled: 'none', styleNames: [], unstyledLayers: 4, layers: 4 })).toBe('No text style');
    expect(styleLabel({ styled: 'all', styleNames: ['Body/M'], unstyledLayers: 0, layers: 4 })).toBe('Body/M');
    expect(styleLabel({ styled: 'all', styleNames: ['A', 'B', 'C', 'D'], unstyledLayers: 0, layers: 9 })).toBe('A, B +2');
    expect(styleLabel({ styled: 'some', styleNames: ['Body/M'], unstyledLayers: 3, layers: 10 })).toBe('Body/M · 3 of 10 without');
  });

  it('builds the CSV table', () => {
    const tally = createTally();
    tally.add(use('1', { size: 10, styleName: null }));
    tally.add(use('2'));
    expect(typeTable(tally.rows())).toEqual([
      ['Family', 'Style', 'Size', 'Line height', 'Layers', 'Text styles', 'Layers without a style', 'Flags'],
      ['Inter', 'Regular', '16', '24 px', '1', 'Body/M', '0', ''],
      ['Inter', 'Regular', '10', '24 px', '1', '', '1', 'Under 12 px; No text style'],
    ]);
  });
});

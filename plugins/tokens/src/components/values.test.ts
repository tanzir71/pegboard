import { describe, expect, it } from 'vitest';
import type { TokenSet, TokenValue } from '../lib/model';
import { colorText, sameResolved, sameStored, tileText, valueSwatch, valueText } from './values';

const color = (r: number, g: number, b: number, a = 1): TokenValue => ({ kind: 'color', color: { r, g, b, a } });
const alias = (name: string): TokenValue => ({ kind: 'alias', collection: 'Color', name });

const SET: TokenSet = {
  collections: [
    {
      id: 'c1',
      name: 'Color',
      defaultModeId: 'l',
      modes: [
        { id: 'l', name: 'Light' },
        { id: 'd', name: 'Dark' },
      ],
      tokens: [{ name: 'text/primary', type: 'color', description: '', scopes: [], values: { l: color(0, 0, 0), d: color(1, 1, 1) } }],
    },
  ],
  textStyles: [],
};

describe('valueText', () => {
  it('writes each kind of value the way a row shows it', () => {
    expect(valueText(color(1, 0, 0))).toBe('#FF0000');
    expect(valueText(color(0, 0, 0, 0.4))).toBe('#000000 40%');
    expect(valueText({ kind: 'number', value: 13.5008 })).toBe('13.501');
    expect(valueText({ kind: 'string', value: 'Geist' })).toBe('Geist');
    expect(valueText({ kind: 'string', value: '' })).toBe('(empty)');
    expect(valueText({ kind: 'boolean', value: false })).toBe('false');
    expect(valueText(alias('text/primary'))).toBe('{text/primary}');
    expect(valueText(undefined)).toBe('No value');
  });
  it('keeps colour text to six digits plus a percentage', () => {
    expect(colorText({ r: 0.416, g: 0.263, b: 0.4, a: 1 })).toBe('#6A4366');
    expect(colorText({ r: 1, g: 1, b: 1, a: 0.125 })).toBe('#FFFFFF 13%');
  });
});

describe('tileText', () => {
  it('fits a value into a small tile', () => {
    expect(tileText({ kind: 'number', value: 16 })).toBe('16');
    expect(tileText({ kind: 'number', value: 0.375 })).toBe('0.4');
    expect(tileText({ kind: 'string', value: 'Geist' })).toBe('Aa');
    expect(tileText({ kind: 'boolean', value: true })).toBe('on');
    expect(tileText(color(1, 0, 0))).toBe('');
  });
});

describe('valueSwatch', () => {
  it('follows a reference into the mode it is shown in', () => {
    expect(valueSwatch(SET, alias('text/primary'), 'Light')).toBe('#000000');
    expect(valueSwatch(SET, alias('text/primary'), 'Dark')).toBe('#FFFFFF');
    expect(valueSwatch(SET, color(0, 0, 1, 0.5), 'Light')).toBe('#0000FF80');
    expect(valueSwatch(SET, { kind: 'number', value: 4 }, 'Light')).toBeNull();
    expect(valueSwatch(SET, undefined, 'Light')).toBeNull();
    expect(valueSwatch(SET, alias('gone'), 'Light')).toBeNull();
  });
});

describe('sameResolved and sameStored', () => {
  it('calls a reference and the colour it points at the same once resolved', () => {
    expect(sameResolved(SET, alias('text/primary'), 'Light', color(0, 0, 0), 'Dark')).toBe(true);
    expect(sameResolved(SET, alias('text/primary'), 'Light', alias('text/primary'), 'Dark')).toBe(false);
    expect(sameResolved(SET, { kind: 'number', value: 4 }, 'Light', { kind: 'number', value: 4 }, 'Dark')).toBe(true);
    expect(sameResolved(SET, { kind: 'number', value: 4 }, 'Light', { kind: 'string', value: '4' }, 'Dark')).toBe(false);
    expect(sameResolved(SET, color(0, 0, 0), 'Light', undefined, 'Dark')).toBe(false);
  });
  it('compares stored values exactly, so a reference is not the colour it points at', () => {
    expect(sameStored(alias('text/primary'), alias('text/primary'))).toBe(true);
    expect(sameStored(alias('text/primary'), color(0, 0, 0))).toBe(false);
    expect(sameStored(color(0, 0, 0), color(0, 0, 0))).toBe(true);
    expect(sameStored(undefined, undefined)).toBe(true);
    expect(sameStored(color(0, 0, 0), undefined)).toBe(false);
  });
});

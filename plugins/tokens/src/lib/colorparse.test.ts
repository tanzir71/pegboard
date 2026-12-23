import { describe, expect, it } from 'vitest';
import { rgbToHex } from '@ofp/shared';
import { parseColor, parseNumber } from './colorparse';

const hex = (text: string) => {
  const c = parseColor(text);
  return c ? rgbToHex(c) : null;
};

describe('parseColor', () => {
  it('reads hex in every length', () => {
    expect(hex('#6A4366')).toBe('#6A4366');
    expect(hex('#fff')).toBe('#FFFFFF');
    expect(hex('#0008')).toBe('#00000088');
    expect(hex('#FF000080')).toBe('#FF000080');
    expect(hex('#12')).toBeNull();
  });
  it('reads rgb() with commas, spaces, percentages and alpha', () => {
    expect(hex('rgb(106 67 102)')).toBe('#6A4366');
    expect(hex('rgb(106, 67, 102)')).toBe('#6A4366');
    expect(hex('rgb(106 67 102 / 0.5)')).toBe('#6A436680');
    expect(hex('rgba(106, 67, 102, 0.5)')).toBe('#6A436680');
    expect(hex('rgb(100% 0% 0% / 50%)')).toBe('#FF000080');
    expect(hex('RGB(300 -4 0)')).toBe('#FF0000');
  });
  it('reads hsl() with degrees, turns and bare numbers', () => {
    expect(hex('hsl(0, 100%, 50%)')).toBe('#FF0000');
    expect(hex('hsl(120deg 100% 25%)')).toBe('#008000');
    expect(hex('hsl(0.5turn 100% 50%)')).toBe('#00FFFF');
    expect(hex('hsl(240 100 50 / 0.25)')).toBe('#0000FF40');
  });
  it('reads oklch() and fits it into sRGB', () => {
    expect(hex('oklch(62.8% 0.2577 29.23)')).toBe('#FF0000');
    expect(hex('oklch(0.628 0.2577 29.23 / 50%)')).toBe('#FF000080');
    expect(hex('oklch(100% 0 0)')).toBe('#FFFFFF');
    // 100% chroma is 0.4, far outside sRGB at this lightness; the colour is pulled in, not clipped to nonsense.
    const wide = parseColor('oklch(70% 100% 150)');
    expect(wide).not.toBeNull();
    for (const v of wide ? [wide.r, wide.g, wide.b] : []) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }
  });
  it('knows three keywords and nothing else', () => {
    expect(parseColor('transparent')).toEqual({ r: 0, g: 0, b: 0, a: 0 });
    expect(hex('White')).toBe('#FFFFFF');
    expect(parseColor('red')).toBeNull();
    expect(parseColor('constructor')).toBeNull();
  });
  it('does not mistake numbers or words for colours', () => {
    expect(parseColor('123456')).toBeNull();
    expect(parseColor('abc')).toBeNull();
    expect(parseColor('rgb(1 2)')).toBeNull();
    expect(parseColor('rgb(a b c)')).toBeNull();
    expect(parseColor('hsl(10 20% 30% / 1 / 2)')).toBeNull();
  });
});

describe('parseNumber', () => {
  it('reads px, rem and bare numbers', () => {
    expect(parseNumber('16px')).toEqual({ ok: true, value: 16, percent: false });
    expect(parseNumber('1.5rem')).toEqual({ ok: true, value: 24, percent: false });
    expect(parseNumber(' 0.4 ')).toEqual({ ok: true, value: 0.4, percent: false });
    expect(parseNumber('-.5')).toEqual({ ok: true, value: -0.5, percent: false });
    expect(parseNumber('1e3')).toEqual({ ok: true, value: 1000, percent: false });
  });
  it('marks percentages', () => {
    expect(parseNumber('50%')).toEqual({ ok: true, value: 50, percent: true });
  });
  it('names units it cannot convert', () => {
    expect(parseNumber('2em')).toEqual({ ok: false, unit: 'em' });
    expect(parseNumber('200ms')).toEqual({ ok: false, unit: 'ms' });
  });
  it('rejects text', () => {
    expect(parseNumber('abc')).toBeNull();
    expect(parseNumber('12 px')).toBeNull();
    expect(parseNumber('')).toBeNull();
  });
});

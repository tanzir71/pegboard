import { describe, expect, it } from 'vitest';
import { countOf, dots, formatCount, typeLabel } from './labels';

describe('typeLabel', () => {
  it('writes node types in sentence case', () => {
    expect(typeLabel('FRAME')).toBe('Frame');
    expect(typeLabel('COMPONENT_SET')).toBe('Component set');
    expect(typeLabel('BOOLEAN_OPERATION')).toBe('Boolean operation');
  });
});

describe('formatCount', () => {
  it('groups thousands', () => {
    expect(formatCount(0)).toBe('0');
    expect(formatCount(999)).toBe('999');
    expect(formatCount(1000)).toBe('1,000');
    expect(formatCount(1234567)).toBe('1,234,567');
    expect(formatCount(-4120)).toBe('-4,120');
    expect(formatCount(1234.5)).toBe('1,234.5');
  });
});

describe('countOf', () => {
  it('picks the singular or plural', () => {
    expect(countOf(1, 'layer')).toBe('1 layer');
    expect(countOf(0, 'layer')).toBe('0 layers');
    expect(countOf(2140, 'layer')).toBe('2,140 layers');
    expect(countOf(2, 'family', 'families')).toBe('2 families');
  });
});

describe('dots', () => {
  it('joins what is there', () => {
    expect(dots(['12 layers', false, '', '3 skipped', null, undefined])).toBe('12 layers · 3 skipped');
    expect(dots([])).toBe('');
  });
});

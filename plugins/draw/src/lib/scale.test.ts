import { describe, expect, it } from 'vitest';
import { arcPath, bandScale, formatNumber, formatTick, formatValue, linearScale, niceStep, niceTicks } from './scale';

describe('niceStep', () => {
  it('picks 1, 2 or 5 times a power of ten', () => {
    expect(niceStep(63, 5)).toBe(10);
    expect(niceStep(100, 5)).toBe(20);
    expect(niceStep(21, 5)).toBe(5);
    expect(niceStep(1, 5)).toBeCloseTo(0.2, 10);
    expect(niceStep(2500000, 5)).toBe(500000);
  });
  it('survives a flat or broken span', () => {
    expect(niceStep(0)).toBe(1);
    expect(niceStep(NaN)).toBe(1);
  });
});

describe('niceTicks', () => {
  it('grows the domain outward to round numbers', () => {
    const t = niceTicks(0, 63);
    expect(t.values).toEqual([0, 10, 20, 30, 40, 50, 60, 70]);
    expect(t.min).toBe(0);
    expect(t.max).toBe(70);
    expect(t.step).toBe(10);
    expect(t.decimals).toBe(0);
  });

  it('does not force zero into the domain', () => {
    expect(niceTicks(42, 63).values).toEqual([40, 45, 50, 55, 60, 65]);
  });

  it('covers negative values', () => {
    expect(niceTicks(-20, 35).values).toEqual([-20, -10, 0, 10, 20, 30, 40]);
  });

  it('keeps decimal ticks free of float noise', () => {
    const t = niceTicks(0, 0.3, 3);
    expect(t.values).toEqual([0, 0.1, 0.2, 0.3]);
    expect(t.decimals).toBe(1);
  });

  it('opens up a flat series', () => {
    expect(niceTicks(5, 5).values).toEqual([0, 1, 2, 3, 4, 5]);
    expect(niceTicks(0, 0).values).toEqual([0, 0.2, 0.4, 0.6, 0.8, 1]);
    expect(niceTicks(-4, -4).max).toBe(0);
  });

  it('accepts a reversed range', () => {
    expect(niceTicks(63, 0).values).toEqual(niceTicks(0, 63).values);
  });
});

describe('linearScale', () => {
  it('maps a domain onto a range', () => {
    const s = linearScale(0, 100, 0, 200);
    expect(s(25)).toBe(50);
    expect(s(100)).toBe(200);
  });
  it('maps onto a reversed range, as a y axis needs', () => {
    const y = linearScale(0, 20, 284, 16);
    expect(y(0)).toBe(284);
    expect(y(10)).toBe(150);
    expect(y(20)).toBe(16);
  });
  it('puts a flat domain in the middle', () => {
    expect(linearScale(5, 5, 0, 100)(5)).toBe(50);
  });
});

describe('bandScale', () => {
  it('splits a range into equal bands with gaps', () => {
    const b = bandScale(4, 0, 100, 0.2, 0.1);
    expect(b.step).toBeCloseTo(25, 10);
    expect(b.width).toBeCloseTo(20, 10);
    expect(b.position(0)).toBeCloseTo(2.5, 10);
    expect(b.centre(0)).toBeCloseTo(12.5, 10);
    // The last band ends as far from the end as the first starts from the start.
    expect(b.position(3) + b.width).toBeCloseTo(97.5, 10);
  });
  it('gives bare slots when there is no padding', () => {
    const b = bandScale(5, 10, 110, 0, 0);
    expect(b.step).toBe(20);
    expect(b.width).toBe(20);
    expect(b.centre(2)).toBe(60);
  });
  it('is empty for no items', () => {
    expect(bandScale(0, 0, 100).step).toBe(0);
  });
});

describe('arcPath', () => {
  it('draws a quarter wedge clockwise from 3 o\'clock', () => {
    expect(arcPath(0, 0, 10, 0, 0, Math.PI / 2)).toBe('M 0 0 L 10 0 C 10 5.52 5.52 10 0 10 Z');
  });

  it('draws a donut slice out along the rim and back along the hole', () => {
    expect(arcPath(0, 0, 10, 5, 0, Math.PI / 2)).toBe('M 10 0 C 10 5.52 5.52 10 0 10 L 0 5 C 2.76 5 5 2.76 5 0 Z');
  });

  it('splits long arcs into pieces of a quarter turn or less', () => {
    const d = arcPath(50, 50, 40, 0, -Math.PI / 2, Math.PI);
    expect(d.split('C').length - 1).toBe(3);
    expect(d.startsWith('M 50 50 L 50 10 C')).toBe(true);
    expect(d.endsWith('10 50 Z')).toBe(true);
  });

  it('draws a full ring as two closed loops', () => {
    const d = arcPath(0, 0, 10, 6, -Math.PI / 2, (3 * Math.PI) / 2);
    expect(d.split('Z').length - 1).toBe(2);
    expect(d.split('C').length - 1).toBe(8);
    expect(d.includes('L')).toBe(false);
  });

  it('uses only the commands Figma vector paths accept', () => {
    expect(/^[MLCZ0-9 .\-]+$/.test(arcPath(12, 30, 20, 8, 0.3, 4.1))).toBe(true);
  });
});

describe('number formats', () => {
  it('groups thousands and fixes decimals', () => {
    expect(formatNumber(1234567.891, 2)).toBe('1,234,567.89');
    expect(formatNumber(-1234, 0)).toBe('-1,234');
    expect(formatNumber(-0.001, 2)).toBe('0.00');
    expect(formatNumber(999, 0)).toBe('999');
  });

  it('labels values without padding zeros', () => {
    expect(formatValue(42)).toBe('42');
    expect(formatValue(3.5)).toBe('3.5');
    expect(formatValue(3.14159)).toBe('3.14');
    expect(formatValue(1234.56)).toBe('1,234.6');
    expect(formatValue(-12000)).toBe('-12,000');
  });

  it('labels ticks with the decimals the step needs', () => {
    expect(formatTick(70, niceTicks(0, 63))).toBe('70');
    expect(formatTick(0.1, niceTicks(0, 0.3, 3))).toBe('0.1');
    expect(formatTick(0, niceTicks(0, 0.3, 3))).toBe('0.0');
  });

  it('shortens large ticks to k and M', () => {
    const k = niceTicks(0, 25000);
    expect(k.step).toBe(5000);
    expect(formatTick(15000, k)).toBe('15k');
    expect(formatTick(0, k)).toBe('0');
    const m = niceTicks(0, 3000000);
    expect(formatTick(1500000, m)).toBe('1.5M');
    expect(formatTick(2000000, m)).toBe('2M');
  });
});

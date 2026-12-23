import { describe, expect, it } from 'vitest';
import { settleNumber } from './number';

describe('settleNumber', () => {
  it('keeps a number in range as it is', () => {
    expect(settleNumber('480', 120, 4000)).toBe(480);
    expect(settleNumber('2.5', 0.5, 10)).toBe(2.5);
  });

  it('pulls a number outside the range to the nearest end', () => {
    expect(settleNumber('8', 120, 4000)).toBe(120);
    expect(settleNumber('99999', 120, 4000)).toBe(4000);
  });

  it('leaves the number alone when there is no range', () => {
    expect(settleNumber('-12')).toBe(-12);
    expect(settleNumber('5', 0)).toBe(5);
  });

  it('returns null for text that is not a number, so the old value stays', () => {
    expect(settleNumber('', 120, 4000)).toBeNull();
    expect(settleNumber('wide', 120, 4000)).toBeNull();
  });
});

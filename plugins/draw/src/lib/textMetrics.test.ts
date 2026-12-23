import { describe, expect, it } from 'vitest';
import { fitText, textWidth } from './textMetrics';

describe('textWidth', () => {
  it('scales with the font size and the letters', () => {
    expect(textWidth('', 11)).toBe(0);
    expect(textWidth('100', 10)).toBeCloseTo(16.7, 6);
    expect(textWidth('100', 20)).toBeCloseTo(33.4, 6);
    expect(textWidth('ill', 10)).toBeLessThan(textWidth('mmm', 10));
    expect(textWidth('Revenue', 11)).toBeGreaterThan(30);
    expect(textWidth('Revenue', 11)).toBeLessThan(55);
  });
});

describe('fitText', () => {
  it('leaves text that fits alone', () => {
    expect(fitText('Jul', 11, 100)).toBe('Jul');
  });
  it('shortens long text with an ellipsis until it fits', () => {
    const out = fitText('A very long category label', 11, 60);
    expect(out.endsWith('…')).toBe(true);
    expect(out.length).toBeLessThan(26);
    expect(textWidth(out, 11)).toBeLessThanOrEqual(60);
  });
});

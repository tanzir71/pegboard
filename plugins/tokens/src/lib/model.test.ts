import { describe, expect, it } from 'vitest';
import { weightFromStyle } from './model';

describe('weightFromStyle', () => {
  it('reads the CSS weight from a font style name', () => {
    const cases: Array<[string, number]> = [
      ['Thin', 100],
      ['Hairline', 100],
      ['ExtraLight', 200],
      ['Ultra Light', 200],
      ['Light', 300],
      ['Regular', 400],
      ['Medium', 500],
      ['SemiBold', 600],
      ['Demi Bold', 600],
      ['Bold', 700],
      ['ExtraBold', 800],
      ['Ultra Bold', 800],
      ['Black', 900],
      ['Heavy', 900],
    ];
    for (const [style, weight] of cases) expect([style, weightFromStyle(style)]).toEqual([style, weight]);
  });
  it('ignores italics and reads unknown names as regular', () => {
    expect(weightFromStyle('SemiBold Italic')).toBe(600);
    expect(weightFromStyle('Light Italic')).toBe(300);
    expect(weightFromStyle('Italic')).toBe(400);
    expect(weightFromStyle('Condensed')).toBe(400);
    expect(weightFromStyle('')).toBe(400);
  });
});

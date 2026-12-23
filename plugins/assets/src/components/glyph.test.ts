import { describe, expect, it } from 'vitest';
import { DEFAULT_STROKE, clampStroke, countOf, takesStroke, withStroke } from './glyph';

describe('withStroke', () => {
  it('sets every stroke width and nothing else', () => {
    const svg = `<svg viewBox="0 0 24 24"><path stroke-width="2" d="M1 1"/><path stroke-width="1.5" d="M2 2"/></svg>`;
    expect(withStroke(svg, 1.25)).toBe(`<svg viewBox="0 0 24 24"><path stroke-width="1.25" d="M1 1"/><path stroke-width="1.25" d="M2 2"/></svg>`);
  });
  it('leaves a filled icon as it is', () => {
    const svg = '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M1 1h4v4z"/></svg>';
    expect(withStroke(svg, 3)).toBe(svg);
  });
  it('keeps the width inside the range the slider offers', () => {
    expect(clampStroke(0.2)).toBe(1);
    expect(clampStroke(9)).toBe(3);
    expect(clampStroke(1.749)).toBe(1.75);
    expect(clampStroke(NaN)).toBe(DEFAULT_STROKE);
    expect(withStroke('<path stroke-width="2"/>', 40)).toBe('<path stroke-width="3"/>');
  });
});

describe('takesStroke', () => {
  it('is true only for the sets drawn with a 2 px stroke', () => {
    expect(takesStroke('lucide')).toBe(true);
    expect(takesStroke('tabler')).toBe(true);
    expect(takesStroke('mdi')).toBe(false);
    expect(takesStroke('heroicons')).toBe(false);
  });
});

describe('countOf', () => {
  it('picks the right form', () => {
    expect(countOf(1, 'flag', 'flags')).toBe('1 flag');
    expect(countOf(3, 'flag', 'flags')).toBe('3 flags');
    expect(countOf(0, 'logo', 'logos')).toBe('0 logos');
  });
});

import { describe, expect, it } from 'vitest';
import { PATTERNS } from '../lib/patterns';
import { SWATCHES } from './patternSwatches';

describe('pattern swatches', () => {
  it('has one swatch per pattern, in the same order', () => {
    expect(SWATCHES.map((s) => s.kind)).toEqual(PATTERNS.map((p) => p.kind));
  });

  it('gives every swatch its own pattern id, so none borrows another one’s drawing', () => {
    const ids = SWATCHES.map((s) => (/pattern id="([^"]+)"/.exec(s.svg) as RegExpExecArray)[1]);
    expect(new Set(ids).size).toBe(SWATCHES.length);
    SWATCHES.forEach((s, i) => expect(s.svg).toContain(`url(#${ids[i]})`));
  });

  it('paints only in currentColor', () => {
    for (const s of SWATCHES) {
      expect(s.svg).toContain('currentColor');
      expect(s.svg).not.toMatch(/(fill|stroke)="(?!currentColor|none|url)/);
    }
  });
});

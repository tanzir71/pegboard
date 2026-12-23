import { describe, expect, it } from 'vitest';
import { parseIconId } from '../lib/iconify';
import { sanitizeSvg } from '../lib/svg';
import { DEFAULT_STROKE, bodySvg, clampStroke, countOf, takesStroke, withStroke } from './glyph';
import { STARTER_GRID, STARTER_ICONS, STARTER_PREFIX } from './starter';

const BODY = '<g fill="none" stroke="currentColor" stroke-linecap="round" stroke-width="2"><path d="M5 12h14"/></g>';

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

describe('bodySvg', () => {
  it('makes a preview that follows the text colour and size', () => {
    expect(bodySvg(BODY, 24)).toBe(`<svg xmlns="http://www.w3.org/2000/svg" width="1em" height="1em" viewBox="0 0 24 24">${BODY}</svg>`);
  });
  it('makes a sized, coloured SVG for the canvas', () => {
    const svg = bodySvg(BODY, 24, { height: 32, color: '#FF0000' });
    expect(svg).toContain('width="32" height="32"');
    expect(svg).toContain('stroke="#FF0000"');
    expect(svg).not.toContain('currentColor');
  });
});

describe('the bundled starter icons', () => {
  it('has 48 icons with valid, unique ids', () => {
    expect(STARTER_ICONS.length).toBe(48);
    const names = STARTER_ICONS.map(([name]) => name);
    expect(new Set(names).size).toBe(48);
    for (const name of names) expect(parseIconId(`${STARTER_PREFIX}:${name}`)).toEqual({ id: `${STARTER_PREFIX}:${name}`, prefix: STARTER_PREFIX, name });
    expect(names.slice(0, 3)).toEqual(['house', 'search', 'user']);
  });
  it('holds bodies that pass the sanitiser unchanged and take the stroke option', () => {
    for (const [, body] of STARTER_ICONS) {
      const svg = bodySvg(body, STARTER_GRID);
      expect(sanitizeSvg(svg)).toBe(svg);
      expect(body).toContain('stroke-width="2"');
      expect(body).toContain('currentColor');
    }
  });
});

describe('countOf', () => {
  it('picks the right form', () => {
    expect(countOf(1, 'flag', 'flags')).toBe('1 flag');
    expect(countOf(3, 'flag', 'flags')).toBe('3 flags');
    expect(countOf(0, 'logo', 'logos')).toBe('0 logos');
  });
});

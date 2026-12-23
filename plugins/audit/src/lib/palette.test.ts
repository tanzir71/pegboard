import { describe, expect, it } from 'vitest';
import { baseFor, buildGrid, countLevels, firstPair, gridToCsv, gridToMarkdown, guessRole, levelOf, nearestPassing, pairOf, scoreText, splitRoles, type PaletteColour } from './palette';

const c = (name: string, hex: string, alpha = 1): PaletteColour => ({ id: name, name, hex, alpha });
const WHITE = { r: 1, g: 1, b: 1 };
const white = c('bg', '#FFFFFF');
const grey = c('text/muted', '#767676');
const pale = c('text/pale', '#949494');

describe('levels', () => {
  it('scores with both methods', () => {
    expect(scoreText(pairOf(grey, white, 'wcag', WHITE).score, 'wcag')).toBe('4.54');
    expect(pairOf(grey, white, 'wcag', WHITE).level).toBe('good');
    expect(pairOf(pale, white, 'wcag', WHITE).level).toBe('large');
    // Published APCA value for #888 on white is Lc 63.06.
    const lc = pairOf(c('g', '#888888'), white, 'apca', WHITE);
    expect(scoreText(lc.score, 'apca')).toBe('63');
    expect(lc.level).toBe('good');
    // Light text on dark counts without its minus sign.
    expect(pairOf(white, c('k', '#000000'), 'apca', WHITE).level).toBe('best');
  });
  it('cuts ratios instead of rounding them up to a pass', () => {
    expect(scoreText(4.499, 'wcag')).toBe('4.49');
    expect(levelOf(4.499, 'wcag')).toBe('large');
    expect(scoreText(21, 'wcag')).toBe('21.0');
  });
  it('lays see-through colours over the page', () => {
    const veil = c('overlay', '#000000', 0.5);
    expect(pairOf(white, veil, 'wcag', WHITE).score).toBeLessThan(5);
    expect(pairOf(white, veil, 'wcag', baseFor('Dark')).score).toBe(21);
    expect(baseFor('Light')).toEqual(WHITE);
  });
});

describe('the grid', () => {
  const grid = buildGrid([grey, pale, c('text/ink', '#111111')], [white, c('bg/brand', '#2563EB')], 'wcag', WHITE);
  it('has a row per text colour and counts levels', () => {
    expect(grid.length).toBe(3);
    const n = countLevels(grid);
    expect(n.best + n.good + n.large + n.fail).toBe(6);
    expect(n.best).toBe(1);
  });
  it('leaves a colour on itself out of the count', () => {
    expect(countLevels(buildGrid([white], [white], 'wcag', WHITE)).fail).toBe(0);
  });
  it('opens on the pair closest to passing on the first background with a problem', () => {
    expect(firstPair(grid)?.text.name).toBe('text/pale');
    expect(firstPair(grid)?.back.name).toBe('bg');
    expect(firstPair(buildGrid([grey, white], [white], 'wcag', WHITE))?.text.name).toBe('text/muted');
    expect(firstPair([])).toBe(null);
  });
});

describe('roles', () => {
  it('goes by scopes first, then by name', () => {
    expect(guessRole('anything', ['TEXT_FILL'])).toBe('text');
    expect(guessRole('text/on-brand', ['FRAME_FILL'])).toBe('back');
    expect(guessRole('stroke', ['STROKE_COLOR'])).toBe('none');
    expect(guessRole('text/muted', ['ALL_SCOPES'])).toBe('text');
    expect(guessRole('bg/on-brand', ['ALL_SCOPES'])).toBe('text');
    expect(guessRole('surface/card', ['ALL_SCOPES'])).toBe('back');
    expect(guessRole('border/subtle', ['ALL_SCOPES'])).toBe('none');
    expect(guessRole('blue/500', ['ALL_SCOPES'])).toBe('both');
  });
  it('splits a palette', () => {
    const both = splitRoles([white, grey, c('blue/500', '#3B82F6')], (x) => guessRole(x.name, []));
    expect(both.texts.map((t) => t.name)).toEqual(['text/muted', 'blue/500']);
    expect(both.backs.map((t) => t.name)).toEqual(['bg', 'blue/500']);
  });
});

describe('nearest passing colour', () => {
  const check = (text: PaletteColour, back: PaletteColour, change: 'text' | 'back', target: number, method: 'wcag' | 'apca') => {
    const hex = nearestPassing({ text, back }, change, target, method, WHITE);
    if (hex === null) return null;
    const next = { ...(change === 'text' ? text : back), hex };
    return pairOf(change === 'text' ? next : text, change === 'back' ? next : back, method, WHITE).score;
  };
  it('really passes after rounding to a hex, either way round', () => {
    expect(check(pale, white, 'text', 4.5, 'wcag')).toBeGreaterThanOrEqual(4.5);
    expect(check(pale, white, 'text', 4.5, 'wcag')).toBeLessThan(4.8);
    expect(check(white, c('b', '#60A5FA'), 'back', 4.5, 'wcag')).toBeGreaterThanOrEqual(4.5);
    expect(check(pale, white, 'text', 75, 'apca')).toBeGreaterThanOrEqual(75);
  });
  it('keeps a colour that passes and says when nothing can', () => {
    expect(nearestPassing({ text: grey, back: white }, 'text', 4.5, 'wcag', WHITE)).toBe('#767676');
    // Mid grey reaches 7 to 1 with neither black nor white.
    expect(nearestPassing({ text: white, back: c('m', '#777777') }, 'text', 7, 'wcag', WHITE)).toBe(null);
  });
});

describe('exports', () => {
  it('writes one CSV line per pair with both methods', () => {
    const lines = gridToCsv([grey, white], [white], WHITE).split('\r\n');
    expect(lines).toEqual(['Text,Text hex,Background,Background hex,Ratio,WCAG,Lc,APCA', 'text/muted,#767676,bg,#FFFFFF,4.54,AA,71,Content']);
  });
  it('writes a Markdown table', () => {
    const md = gridToMarkdown('Palette contrast', buildGrid([grey, white], [white], 'wcag', WHITE), 'wcag');
    expect(md).toContain('| text/muted #767676 | 4.54 AA |');
    expect(md).toContain('| bg #FFFFFF | - |');
  });
});

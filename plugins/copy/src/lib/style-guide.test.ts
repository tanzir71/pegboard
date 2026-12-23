import { describe, expect, it } from 'vitest';
import { EMPTY_GUIDE, avoidedIn, guideLines, guideSummary, guideWords, hasGuide, type StyleGuide } from './style-guide';

const GUIDE: StyleGuide = { voice: 'Warm and direct.\nShort sentences.', use: 'sign in, basket', avoid: 'log in\ncart, utilise', on: true };

describe('style guide', () => {
  it('reads words from commas and lines', () => {
    expect(guideWords('log in\ncart, utilise,, cart')).toEqual(['log in', 'cart', 'utilise']);
  });
  it('writes the lines of a request, or none', () => {
    expect(guideLines(GUIDE)).toEqual(['Style guide of this product:', '- Voice: Warm and direct. Short sentences.', '- Preferred words: sign in, basket', '- Words to avoid: log in, cart, utilise']);
    expect(guideLines({ ...GUIDE, on: false })).toEqual([]);
    expect(guideLines(EMPTY_GUIDE)).toEqual([]);
    expect(hasGuide({ ...EMPTY_GUIDE, voice: '  ' })).toBe(false);
  });
  it('finds words to avoid as whole words', () => {
    expect(avoidedIn('Log in to see your cart', GUIDE)).toEqual(['log in', 'cart']);
    expect(avoidedIn('Blog index and cartoons', GUIDE)).toEqual([]);
    expect(avoidedIn('Log in', { ...GUIDE, on: false })).toEqual([]);
  });
  it('sums itself up in one line', () => {
    expect(guideSummary(GUIDE)).toBe('Warm and direct. · Words: 2 to use, 3 to avoid');
    expect(guideSummary({ ...EMPTY_GUIDE, use: 'basket' })).toBe('Words: 1 to use');
  });
});

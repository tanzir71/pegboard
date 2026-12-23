import { describe, expect, it } from 'vitest';
import { EMOJI_SETS, GROUPS_FROM, MEANS_WORDS, groupFace, parseEmojiSet, searchEmoji, toned } from './emoji';
import { findSet } from './iconify';

const TONES = ['light', 'medium-light', 'medium', 'medium-dark', 'dark'];
const fluent = {
  categories: {
    Objects: ['light-bulb', 'flashlight'],
    'People & Body': ['raised-hand', 'waving-hand', ...TONES.map((t) => `waving-hand-${t}`), 'writing-hand'],
    'Smileys & Emotion': ['face-with-hand-over-mouth', 'grinning-face', 'red-heart'],
    'Travel & Places': ['sun-behind-dark-cloud', 'new-moon-dark'],
  },
};
const set = parseEmojiSet('fluent-emoji-flat', fluent);

describe('an emoji set', () => {
  it('has its groups in the keyboard order, without the skin tones', () => {
    expect(set.groups.map((g) => g.title)).toEqual(['Smileys', 'People', 'Travel and places', 'Objects']);
    expect(set.groups[1].names).toEqual(['raised-hand', 'waving-hand', 'writing-hand']);
  });
  it('does not take other names for skin tones', () => {
    expect(set.groups[2].names).toEqual(['sun-behind-dark-cloud', 'new-moon-dark']);
    expect(set.groups[3].names).toEqual(['light-bulb', 'flashlight']);
  });
  it('borrows the groups of its sister set, for the names it has', () => {
    const plain = parseEmojiSet('fluent-emoji', { uncategorized: ['waving-hand', 'red-heart', 'extra'] }, fluent);
    expect(plain.groups.map((g) => g.names)).toEqual([['red-heart'], ['waving-hand']]);
    for (const [prefix, lender] of Object.entries(GROUPS_FROM)) expect([findSet(EMOJI_SETS, prefix), findSet(EMOJI_SETS, lender)]).not.toContain(null);
  });
  it('says so when the answer is something else', () => {
    expect(() => parseEmojiSet('noto', 'Not found')).toThrow('cannot read');
  });
});

describe('skin tones', () => {
  it('uses the name each set gives them', () => {
    const noto = parseEmojiSet('noto', { categories: { 'People & Body': ['waving-hand', ...TONES.map((t) => `waving-hand-${t}-skin-tone`), 'people-holding-hands', 'people-holding-hands-dark-skin-tone-light-skin-tone'] } });
    expect(noto.groups[0].names).toEqual(['waving-hand', 'people-holding-hands']);
    expect(toned(noto, 'waving-hand', 'medium-light')).toBe('waving-hand-medium-light-skin-tone');
    expect(toned(set, 'waving-hand', 'medium-light')).toBe('waving-hand-medium-light');
    expect(toned(set, 'waving-hand', 'light')).toBe('waving-hand-light');
  });
  it('leaves an emoji without them as it is', () => {
    expect(toned(set, 'red-heart', 'dark')).toBe('red-heart');
    expect(toned(set, 'waving-hand', 'none')).toBe('waving-hand');
  });
});

describe('emoji search', () => {
  it('puts the thing itself before things that have one in them', () => {
    expect(searchEmoji(set, 'hand')).toEqual(['raised-hand', 'waving-hand', 'writing-hand', 'face-with-hand-over-mouth']);
  });
  it('knows what people type', () => {
    expect(searchEmoji(set, 'love')).toEqual(['red-heart']);
    expect(searchEmoji(set, 'hello')[0]).toBe('waving-hand');
    expect(searchEmoji(set, 'happy')[0]).toBe('grinning-face');
    expect(searchEmoji(set, 'zzqx')).toEqual([]);
  });
  it('has lower-case words only', () => {
    for (const word of MEANS_WORDS) expect(word).toMatch(/^[a-z]+$/);
  });
});

describe('the group bar', () => {
  it('shows a well-known emoji for each group, or its first one', () => {
    expect(set.groups.map(groupFace)).toEqual(['grinning-face', 'waving-hand', 'sun-behind-dark-cloud', 'light-bulb']);
  });
});

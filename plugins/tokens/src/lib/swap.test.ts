import { describe, expect, it } from 'vitest';
import { leadingGroups, matchByName, renameBy, type Nameable } from './swap';

const c = (id: string, name: string): Nameable => ({ id, name, type: 'color' });
const pairs = (used: Nameable[], all: Nameable[], find = '', replace = '') => Array.from(matchByName(used, all, { find, replace }));

describe('matching by name', () => {
  const dark = [c('d1', 'Dark/text/primary'), c('d2', 'Dark/text/muted'), c('d3', 'Dark/bg')];
  it('swaps one theme for another by its group', () => {
    expect(pairs([c('l1', 'Light/text/primary'), c('l3', 'Light/bg'), c('x', 'space')], dark, 'Light', 'Dark')).toEqual([['l1', 'd1'], ['l3', 'd3']]);
  });
  it('pairs the same path in another collection, whatever its case and separators', () => {
    expect(pairs([c('a', 'text/primary-link')], [c('b', 'Text/primaryLink')])).toEqual([['a', 'b']]);
  });
  it('uses the longest tail only one candidate has, and never guesses', () => {
    expect(pairs([c('a', 'old/text/primary')], dark)).toEqual([['a', 'd1']]);
    expect(pairs([c('a', 'old/primary')], [c('b', 'text/primary'), c('d', 'icon/primary')])).toEqual([]);
  });
  it('keeps types apart and never pairs a thing with itself', () => {
    expect(pairs([c('a', 'bg')], [{ id: 'b', name: 'bg', type: 'number' }])).toEqual([]);
    expect(pairs([c('a', 'bg')], [c('a', 'bg')])).toEqual([]);
  });
  it('renames once and tidies the slashes', () => {
    expect(renameBy('Light/text', { find: 'light/', replace: '' })).toBe('text');
    expect(renameBy('text/Light', { find: 'light', replace: '' })).toBe('text');
  });
  it('lists the groups a set of names starts with', () => {
    expect(leadingGroups(['Light/a', 'Light/b', 'Dark/a', 'c'])).toEqual([{ name: 'Light', count: 2 }, { name: 'Dark', count: 1 }]);
  });
});

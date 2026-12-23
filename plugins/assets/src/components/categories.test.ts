import { describe, expect, it } from 'vitest';
import { CATEGORIES, categoryNames, categoryOf, matchNames } from './categories';
import { STARTER_ICONS } from './starter';

const bundled = STARTER_ICONS.map(([name]) => name);

describe('categories', () => {
  it('only names icons that are bundled, and puts each in one group', () => {
    const seen: string[] = [];
    for (const c of CATEGORIES) {
      for (const name of c.names) {
        expect(bundled).toContain(name);
        expect(seen).not.toContain(name);
        seen.push(name);
      }
    }
  });

  it('gives every bundled icon for all, and the group for the rest', () => {
    expect(categoryNames('all')).toEqual(bundled);
    expect(categoryNames('arrows').slice(0, 4)).toEqual(['arrow-right', 'arrow-left', 'arrow-up', 'arrow-down']);
    expect(categoryNames('media')).toHaveLength(6);
    expect(categoryOf('all')).toBeNull();
    expect(categoryOf('people')?.word).toBe('user');
  });
});

describe('matchNames', () => {
  it('needs every word and ignores case', () => {
    expect(matchNames('Arrow r')).toEqual(['arrow-right', 'arrow-left', 'arrow-up', 'arrow-down']);
    expect(matchNames('arrow right')).toEqual(['arrow-right']);
    expect(matchNames('user')).toEqual(['user', 'users']);
  });

  it('finds nothing for an empty query or an unknown word', () => {
    expect(matchNames('  ')).toEqual([]);
    expect(matchNames('zebra')).toEqual([]);
  });
});

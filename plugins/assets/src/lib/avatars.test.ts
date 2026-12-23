import { describe, expect, it } from 'vitest';
import { AVATAR_STYLES, backgroundColors, gridColumns, parseSeeds, randomNames, rasterSize, seededRng, seedsForLayers, counterFont, stackLook, stackOf, styleCredit, styleInfo } from './avatars';

describe('styles', () => {
  it('lists the five CC0 styles in order', () => {
    expect(AVATAR_STYLES.map((s) => s.id)).toEqual(['initials', 'shapes', 'thumbs', 'open-peeps', 'lorelei']);
  });
  it('credits each style to its designer', () => {
    expect(styleCredit('open-peeps')).toBe('Open Peeps by Pablo Stanley · CC0 1.0');
    expect(styleCredit('lorelei')).toBe('Lorelei by Lisa Wischofsky · CC0 1.0');
    expect(styleCredit('shapes')).toBe('Shapes by DiceBear · CC0 1.0');
    expect(styleInfo('thumbs').label).toBe('Thumbs');
  });
});

describe('parseSeeds', () => {
  it('reads one name per line and ignores blank lines and stray spaces', () => {
    expect(parseSeeds('Ada Lovelace\n\n  Grace   Hopper \r\nAlan Turing\n')).toEqual(['Ada Lovelace', 'Grace Hopper', 'Alan Turing']);
  });
  it('keeps repeats and stops at the cap', () => {
    expect(parseSeeds('a\na\nb')).toEqual(['a', 'a', 'b']);
    expect(parseSeeds('a\nb\nc\nd', 2)).toEqual(['a', 'b']);
    expect(parseSeeds('   \n')).toEqual([]);
  });
});

describe('seedsForLayers', () => {
  it('gives each layer the next seed and starts again when the list runs out', () => {
    expect(seedsForLayers(['a', 'b', 'c'], 2)).toEqual(['a', 'b']);
    expect(seedsForLayers(['a', 'b'], 5)).toEqual(['a', 'b', 'a', 'b', 'a']);
    expect(seedsForLayers([], 3)).toEqual([]);
    expect(seedsForLayers(['a'], 0)).toEqual([]);
  });
});

describe('backgroundColors', () => {
  it('maps each mode to the option DiceBear expects', () => {
    expect(backgroundColors('auto', '#FF0000')).toBeUndefined();
    expect(backgroundColors('none', '#FF0000')).toEqual(['transparent']);
    expect(backgroundColors('solid', '#EBCE87')).toEqual(['ebce87']);
    expect(backgroundColors('solid', 'abc')).toEqual(['aabbcc']);
    expect(backgroundColors('solid', '#11223344')).toEqual(['112233']);
  });
  it('falls back to the style colours when the hex is not a colour', () => {
    expect(backgroundColors('solid', 'plum')).toBeUndefined();
  });
});

describe('sizes', () => {
  it('draws image fills at twice the layer size, within limits', () => {
    expect(rasterSize(48)).toBe(96);
    expect(rasterSize(20)).toBe(64);
    expect(rasterSize(40.5)).toBe(81);
    expect(rasterSize(900)).toBe(1024);
    expect(rasterSize(NaN)).toBe(128);
  });
  it('lays a grid out in rows of up to eight', () => {
    expect(gridColumns(0)).toBe(1);
    expect(gridColumns(5)).toBe(5);
    expect(gridColumns(30)).toBe(8);
  });
});

describe('randomNames', () => {
  it('makes the asked number of different full names', () => {
    const names = randomNames(12, seededRng(7));
    expect(names).toHaveLength(12);
    expect(new Set(names).size).toBe(12);
    for (const name of names) expect(name).toMatch(/^[A-Z][a-z]+ [A-Z][a-z]+$/);
  });
  it('is repeatable for the same generator seed and different for another', () => {
    expect(randomNames(6, seededRng(1))).toEqual(randomNames(6, seededRng(1)));
    expect(randomNames(6, seededRng(1))).not.toEqual(randomNames(6, seededRng(2)));
  });
  it('survives a generator that returns its top value', () => {
    expect(randomNames(1, () => 0.999999999)).toEqual(['Yara Silva']);
    expect(randomNames(1, () => 0)).toEqual(['Ada Abbasi']);
  });
});

describe('seededRng', () => {
  it('stays inside [0, 1)', () => {
    const rng = seededRng(42);
    for (let i = 0; i < 500; i++) {
      const v = rng();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });
});

describe('avatar groups', () => {
  it('counts the people behind the last one shown', () => {
    expect(stackOf(15, 5)).toEqual({ shown: 5, more: 10 });
    expect(stackOf(3, 5)).toEqual({ shown: 3, more: 0 });
    expect(stackOf(4, 0)).toEqual({ shown: 1, more: 3 });
  });
  it('overlaps by about a quarter and keeps an edge at any size', () => {
    expect(stackLook(40)).toEqual({ overlap: 11, ring: 2 });
    expect(stackLook(8).ring).toBe(1);
  });
  it('covers less of an avatar with letters, and shrinks a long counter', () => {
    expect(stackLook(50, true).overlap).toBe(9);
    expect([counterFont(50, '+8'), counterFont(50, '+10'), counterFont(50, '+128'), counterFont(8, '+1000')]).toEqual([18, 18, 14, 2]);
  });
});

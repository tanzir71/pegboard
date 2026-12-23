import { describe, expect, it } from 'vitest';
import { prepareSearch, readWords, searchMontro } from './montroSearch';

const HOMES: Record<string, { category: string; made: boolean }> = {
  trash: { category: 'Interface', made: false },
  settings: { category: 'Interface', made: false },
  cart: { category: 'Shopping', made: false },
  user: { category: 'People', made: false },
  'user-check': { category: 'People', made: true },
  'user-minus': { category: 'People', made: true },
  hand: { category: 'Gestures', made: false },
  bold_ar: { category: 'Letters', made: true },
};
const WORDS = [
  ['trash', ['delete', 'bin'], 'Throw a file away', { lucide: ['trash-2'] }],
  ['settings', ['preferences'], '', { lucide: ['cog'], tabler: ['gear'] }],
  ['cart', ['basket', 'shopping cart'], 'Things to buy'],
  ['user', ['person', 'account']],
  ['user-check', ['verified']],
  ['user-minus', ['remove']],
  ['hand', ['palm'], '', {}, { lucide: ['hand-metal'] }],
  ['bold_ar', ['bold arabic']],
  ['ghost', ['not in the index']],
  'nonsense',
];
const index = prepareSearch(readWords(WORDS, (name) => HOMES[name] || null));
const best = (query: string) => searchMontro(index, query).best;

describe('the word list', () => {
  it('keeps only icons the index has', () => {
    expect(index.map((x) => x.row.name)).toEqual(Object.keys(HOMES));
  });
  it('says so when the answer is something else', () => {
    expect(() => readWords({ error: 1 }, () => null)).toThrow('cannot read');
  });
});

describe('search', () => {
  it('finds an icon by its name, its tag and the name another library uses', () => {
    expect(best('trash')[0]).toBe('trash');
    expect(best('shopping cart')).toEqual(['cart']);
    expect(best('gear')).toEqual(['settings']);
    expect(best('hand metal')[0]).toBe('hand');
  });
  it('finds an icon by the job it does', () => {
    expect(best('throwing files away')[0]).toBe('trash');
  });
  it('passes over small words and the word "icon"', () => {
    expect(best('an icon for my trash')[0]).toBe('trash');
    expect(best('trash icon')[0]).toBe('trash');
  });
  it('lists icons with badges apart, unless one is asked for by name', () => {
    expect(searchMontro(index, 'user')).toEqual({ best: ['user'], made: ['user-check', 'user-minus'] });
    expect(best('user minus')).toEqual(['user-minus']);
    expect(best('bold arabic')).toEqual(['bold_ar']);
  });
  it('has nothing to say about nothing', () => {
    expect(searchMontro(index, '  ')).toEqual({ best: [], made: [] });
    expect(searchMontro(index, 'zzqx')).toEqual({ best: [], made: [] });
  });
});

import { describe, expect, it } from 'vitest';
import { COUNTRIES, countryByCode, flagIds, foldText, searchCountries, searchFlags } from './countries';

describe('the country index', () => {
  it('holds the 249 ISO 3166-1 codes plus the EU, the UN and Kosovo, each once', () => {
    expect(COUNTRIES).toHaveLength(252);
    const codes = COUNTRIES.map((c) => c.code);
    expect(new Set(codes).size).toBe(252);
    for (const code of codes) expect(code).toMatch(/^[a-z]{2}$/);
  });
  it('is sorted by name', () => {
    expect(COUNTRIES[0].name).toBe('Afghanistan');
    expect(COUNTRIES[1].name).toBe('Åland Islands');
    expect(COUNTRIES[COUNTRIES.length - 1].name).toBe('Zimbabwe');
  });
  it('looks a country up by code', () => {
    expect(countryByCode('FR')?.name).toBe('France');
    expect(countryByCode('jp')?.name).toBe('Japan');
    expect(countryByCode('zz')).toBeNull();
  });
});

describe('foldText', () => {
  it('drops accents, case and punctuation', () => {
    expect(foldText('Côte d’Ivoire')).toBe('cote d ivoire');
    expect(foldText('  São Tomé and Príncipe ')).toBe('sao tome and principe');
    expect(foldText('Guinea-Bissau')).toBe('guinea bissau');
  });
});

describe('searchCountries', () => {
  const names = (q: string) => searchCountries(q).map((c) => c.name);
  it('returns everything for an empty query', () => {
    expect(searchCountries('  ')).toHaveLength(252);
  });
  it('puts an exact code or name first', () => {
    expect(names('us')[0]).toBe('United States');
    expect(names('uk').slice(0, 2)).toEqual(['United Kingdom', 'Ukraine']);
    expect(names('in')[0]).toBe('India');
    expect(names('korea')).toEqual(['South Korea', 'North Korea']);
  });
  it('matches the start of a name before a word inside it', () => {
    expect(names('guinea')).toEqual(['Guinea', 'Guinea-Bissau', 'Equatorial Guinea', 'Papua New Guinea']);
    expect(names('united')).toEqual(['United Arab Emirates', 'United Kingdom', 'United Nations', 'United States', 'United States Minor Outlying Islands', 'United States Virgin Islands']);
  });
  it('finds countries by other names and without accents', () => {
    expect(names('holland')).toEqual(['Netherlands']);
    expect(names('ivory')).toEqual(['Côte d’Ivoire']);
    expect(names('turkey')).toEqual(['Türkiye']);
    expect(names('reunion')).toEqual(['Réunion']);
    expect(names('curacao')).toEqual(['Curaçao']);
  });
  it('matches inside a name only from three letters up', () => {
    expect(names('stan')).toEqual(['Afghanistan', 'Kazakhstan', 'Kyrgyzstan', 'Pakistan', 'Tajikistan', 'Turkmenistan', 'Uzbekistan']);
    expect(names('zz')).toEqual([]);
  });
});

describe('flag ids', () => {
  const france = countryByCode('fr')!;
  it('names every shape of a flag when asked', () => {
    expect(flagIds(france, ['flag', 'circle-flags'], true)).toEqual([
      { id: 'flag:fr-4x3', title: 'France · 4:3' },
      { id: 'flag:fr-1x1', title: 'France · square' },
      { id: 'circle-flags:fr', title: 'France · circle' },
    ]);
  });
  it('names one flag per country otherwise', () => {
    expect(flagIds(france, ['flag', 'circle-flags'], false)).toEqual([{ id: 'flag:fr-4x3', title: 'France · 4:3' }]);
    expect(flagIds(france, ['circle-flags'], false)).toEqual([{ id: 'circle-flags:fr', title: 'France · circle' }]);
    expect(flagIds(france, ['lucide'], true)).toEqual([]);
  });
  it('lists one flag per country for an empty query, up to the limit', () => {
    const hits = searchFlags('', ['flag', 'circle-flags'], 4);
    expect(hits.map((h) => h.id)).toEqual(['flag:af-4x3', 'flag:ax-4x3', 'flag:al-4x3', 'flag:dz-4x3']);
  });
  it('lists every shape for a typed country', () => {
    expect(searchFlags('japan', ['flag', 'circle-flags'], 48).map((h) => h.id)).toEqual(['flag:jp-4x3', 'flag:jp-1x1', 'circle-flags:jp']);
    expect(searchFlags('japan', ['circle-flags'], 48).map((h) => h.id)).toEqual(['circle-flags:jp']);
    expect(searchFlags('united', ['flag'], 3)).toHaveLength(3);
  });
});

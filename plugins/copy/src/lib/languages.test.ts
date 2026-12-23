import { describe, expect, it } from 'vitest';
import { LANGUAGES, cleanCodes, filterLanguages, languageByCode } from './languages';

describe('languages', () => {
  it('lists about forty languages with unique codes and names, sorted by name', () => {
    expect(LANGUAGES.length).toBe(48);
    expect(new Set(LANGUAGES.map((l) => l.code)).size).toBe(LANGUAGES.length);
    expect(new Set(LANGUAGES.map((l) => l.name)).size).toBe(LANGUAGES.length);
    const names = LANGUAGES.map((l) => l.name);
    expect(names).toEqual(names.slice().sort((a, b) => a.localeCompare(b, 'en')));
  });
  it('marks the right-to-left scripts', () => {
    expect(LANGUAGES.filter((l) => l.rtl).map((l) => l.code)).toEqual(['ar', 'he', 'fa', 'ur']);
  });
  it('looks a language up by code', () => {
    expect(languageByCode('pt-BR')).toEqual({ code: 'pt-BR', name: 'Portuguese (Brazil)' });
    expect(languageByCode('xx')).toBeNull();
  });
  it('filters by name or exact code', () => {
    expect(filterLanguages('port').map((l) => l.code)).toEqual(['pt-BR', 'pt-PT']);
    expect(filterLanguages(' FR ').map((l) => l.code)).toEqual(['fr', 'fr-CA']);
    expect(filterLanguages('ja').map((l) => l.name)).toEqual(['Japanese']);
    expect(filterLanguages('').length).toBe(LANGUAGES.length);
    expect(filterLanguages('klingon')).toEqual([]);
  });
  it('drops unknown codes and repeats, and restores list order', () => {
    expect(cleanCodes(['ja', 'xx', 'de', 'ja'])).toEqual(['de', 'ja']);
    expect(cleanCodes([])).toEqual([]);
  });
});

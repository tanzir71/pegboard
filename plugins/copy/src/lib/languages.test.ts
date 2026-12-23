import { describe, expect, it } from 'vitest';
import { LANGUAGES, addRecent, cleanCodes, filterLanguages, languageByCode, languageByName } from './languages';

describe('languages', () => {
  it('lists more than 130 languages with unique codes and names, sorted by name', () => {
    expect(LANGUAGES.length).toBeGreaterThanOrEqual(130);
    expect(new Set(LANGUAGES.map((l) => l.code)).size).toBe(LANGUAGES.length);
    expect(new Set(LANGUAGES.map((l) => l.name)).size).toBe(LANGUAGES.length);
    const names = LANGUAGES.map((l) => l.name);
    expect(names).toEqual(names.slice().sort((a, b) => a.localeCompare(b, 'en')));
  });
  it('gives every one its own name and a well-formed tag', () => {
    for (const l of LANGUAGES) {
      expect(l.native.trim(), l.code).not.toBe('');
      expect(Intl.getCanonicalLocales(l.code), l.code).toEqual([l.code]);
    }
    expect(languageByCode('ja')?.native).toBe('日本語');
  });
  it('marks the right-to-left scripts, and only those', () => {
    const rtl = LANGUAGES.filter((l) => l.rtl).map((l) => l.code);
    expect(rtl).toEqual(['ar', 'ar-EG', 'ar-MA', 'ar-SA', 'ar-AE', 'fa-AF', 'dv', 'he', 'ks', 'ckb', 'ps', 'fa', 'pa-Arab', 'sd', 'ur', 'ug', 'yi']);
    // The flag has to agree with the letters of the name itself.
    for (const l of LANGUAGES) expect([l.code, /[\u0590-\u07bf]/.test(l.native)]).toEqual([l.code, l.rtl === true]);
  });
  it('looks a language up by code or name', () => {
    expect(languageByCode('pt-BR')).toEqual({ code: 'pt-BR', name: 'Portuguese (Brazil)', native: 'Português (Brasil)' });
    expect(languageByCode('xx')).toBeNull();
    expect(languageByName('Hebrew')?.rtl).toBe(true);
  });
  it('filters by name, own name or code, the best match first', () => {
    expect(filterLanguages('port').map((l) => l.code)).toEqual(['pt-BR', 'pt-PT']);
    expect(filterLanguages(' FR ').map((l) => l.code).slice(0, 2)).toEqual(['fr', 'fr-BE']);
    expect(filterLanguages('ja')[0].name).toBe('Japanese');
    expect(filterLanguages('espanol')[0].code).toBe('es');
    expect(filterLanguages('العربية')[0].code).toBe('ar');
    expect(filterLanguages('').length).toBe(LANGUAGES.length);
    expect(filterLanguages('klingon')).toEqual([]);
  });
  it('drops unknown codes and repeats, and restores list order', () => {
    expect(cleanCodes(['ja', 'xx', 'de', 'ja'])).toEqual(['de', 'ja']);
    expect(cleanCodes([])).toEqual([]);
  });
  it('remembers recent languages, newest first', () => {
    expect(addRecent(['fr', 'de'], ['ja', 'de'])).toEqual(['ja', 'de', 'fr']);
    expect(addRecent(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'], ['x'])).toHaveLength(8);
  });
});

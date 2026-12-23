import { describe, expect, it } from 'vitest';
import { COMPANIES, ENDINGS, FIRST_NAMES, JOB_TITLES, LAST_NAMES, OBJECTS, PLACES, STREETS, STREET_KINDS, SUBJECTS, VERBS } from './words';

const lists: Record<string, ReadonlyArray<string>> = {
  FIRST_NAMES,
  LAST_NAMES,
  COMPANIES,
  JOB_TITLES,
  STREETS,
  STREET_KINDS,
  SUBJECTS,
  VERBS,
  OBJECTS,
  ENDINGS,
  CITIES: PLACES.map((p) => p[0]),
};

describe('word lists', () => {
  it('have no duplicates, blanks or stray spaces', () => {
    for (const name of Object.keys(lists)) {
      const list = lists[name];
      expect(new Set(list).size, name).toBe(list.length);
      for (const word of list) {
        expect(word.length, name).toBeGreaterThan(0);
        expect(word, name).toBe(word.trim());
      }
    }
  });
  it('are big enough that a screen of rows does not repeat itself', () => {
    expect(FIRST_NAMES.length).toBe(48);
    expect(LAST_NAMES.length).toBe(48);
    expect(COMPANIES.length).toBe(32);
    expect(JOB_TITLES.length).toBe(32);
    expect(PLACES.length).toBe(36);
  });
  it('keep names and companies usable in an email address', () => {
    for (const name of [...FIRST_NAMES, ...LAST_NAMES]) expect(name).toMatch(/^[A-Za-z]+$/);
    for (const company of COMPANIES) expect(company).toMatch(/^[A-Za-z ]+$/);
  });
  it('pair every city with a country', () => {
    for (const place of PLACES) {
      expect(place.length).toBe(2);
      expect(place[1].length).toBeGreaterThan(0);
    }
  });
});

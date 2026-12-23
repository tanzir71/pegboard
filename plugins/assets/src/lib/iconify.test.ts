import { describe, expect, it } from 'vitest';
import {
  BRAND_SETS,
  FLAG_SETS,
  ICON_SETS,
  allowedPrefixes,
  collectionsUrl,
  creditNote,
  describeSets,
  findSet,
  groupThousands,
  iconSvgUrl,
  iconTitle,
  isOpenLicence,
  licenceChanged,
  licenceLabel,
  parseCollections,
  parseIconId,
  parseSearch,
  searchUrl,
} from './iconify';

// Recorded by hand from the shape the public API answers with. Trimmed to the fields that matter.
const SEARCH_ANSWER = {
  icons: ['lucide:arrow-up', 'lucide:bow-arrow', 'lucide:arrow-up-right', 'lucide:arrow-up', 'fa-solid:arrow-up', 'lucide:Bad Name', 42],
  total: 32,
  limit: 32,
  start: 0,
  collections: {
    lucide: {
      name: 'Lucide',
      total: 2204,
      author: { name: 'Lucide Contributors', url: 'https://github.com/lucide-icons/lucide' },
      license: { title: 'ISC', spdx: 'ISC', url: 'https://github.com/lucide-icons/lucide/blob/main/LICENSE' },
      height: 24,
      palette: false,
    },
  },
  request: { query: 'arrow', limit: '32', prefixes: 'lucide' },
};

const EMPTY_ANSWER = { icons: [], total: 0, limit: 32, start: 0, collections: {}, request: { query: 'zzzzqqq', limit: '32', prefixes: 'lucide' } };

const COLLECTIONS_ANSWER = {
  lucide: {
    name: 'Lucide',
    total: 2204,
    author: { name: 'Lucide Contributors', url: 'https://github.com/lucide-icons/lucide' },
    license: { title: 'ISC', spdx: 'ISC', url: 'https://github.com/lucide-icons/lucide/blob/main/LICENSE' },
    samples: ['circle-check', 'award', 'house'],
    height: 24,
    category: 'UI 24px',
    palette: false,
  },
  logos: {
    name: 'SVG Logos',
    total: 2093,
    author: { name: 'Gil Barbara', url: 'https://github.com/gilbarbara/logos' },
    license: { title: 'CC0', spdx: 'CC0-1.0', url: 'https://raw.githubusercontent.com/gilbarbara/logos/master/LICENSE.txt' },
    category: 'Logos',
    palette: true,
  },
  'fa-solid': { name: 'Font Awesome Solid', total: 1400, license: { title: 'CC BY 4.0', spdx: 'CC-BY-4.0' }, palette: false },
  broken: 'not an object',
};

describe('the allowlist', () => {
  it('holds exactly the sets the suite promises, each under an open licence', () => {
    expect(ICON_SETS.map((s) => s.prefix)).toEqual(['lucide', 'material-symbols', 'ph', 'tabler', 'heroicons', 'mdi', 'carbon', 'ri', 'bi', 'feather']);
    expect(FLAG_SETS.map((s) => s.prefix)).toEqual(['flag', 'circle-flags']);
    expect(BRAND_SETS.map((s) => s.prefix)).toEqual(['simple-icons', 'logos']);
    for (const set of [...ICON_SETS, ...FLAG_SETS, ...BRAND_SETS]) expect(isOpenLicence(set.spdx)).toBe(true);
  });
  it('marks which sets keep their own colours', () => {
    expect(ICON_SETS.every((s) => !s.palette)).toBe(true);
    expect(FLAG_SETS.every((s) => s.palette)).toBe(true);
    expect(findSet(BRAND_SETS, 'simple-icons')?.palette).toBe(false);
    expect(findSet(BRAND_SETS, 'logos')?.palette).toBe(true);
    expect(findSet(BRAND_SETS, 'lucide')).toBeNull();
  });
  it('filters prefixes to the list', () => {
    expect(allowedPrefixes(['fa-solid', 'ph', 'lucide', 'ph'], ICON_SETS)).toEqual(['lucide', 'ph']);
    expect(allowedPrefixes(['logos'], ICON_SETS)).toEqual([]);
  });
});

describe('parseIconId', () => {
  it('splits a valid id', () => {
    expect(parseIconId('lucide:arrow-up-right')).toEqual({ id: 'lucide:arrow-up-right', prefix: 'lucide', name: 'arrow-up-right' });
    expect(parseIconId('flag:fr-4x3')).toEqual({ id: 'flag:fr-4x3', prefix: 'flag', name: 'fr-4x3' });
  });
  it('rejects anything that could change the request path', () => {
    for (const bad of ['arrow-up', ':arrow', 'lucide:', 'lucide:../x', 'lucide:a b', 'Lucide:arrow', 'lucide:arrow--up', 'lucide:arrow.svg?x=1', 'a:b:c']) {
      expect(parseIconId(bad)).toBeNull();
    }
  });
});

describe('URL builders', () => {
  it('builds the search URL', () => {
    expect(searchUrl('arrow', ['lucide'], 48)).toBe('https://api.iconify.design/search?query=arrow&limit=48&prefixes=lucide');
    expect(searchUrl('  arrow   up ', ['lucide', 'ph'], 96)).toBe('https://api.iconify.design/search?query=arrow%20up&limit=96&prefixes=lucide,ph');
  });
  it('escapes the query and keeps the limit inside what the service accepts', () => {
    expect(searchUrl('a&b=c#d', ['mdi'], 5)).toBe('https://api.iconify.design/search?query=a%26b%3Dc%23d&limit=32&prefixes=mdi');
    expect(searchUrl('x', ['mdi'], 5000)).toContain('limit=999');
    expect(searchUrl('x', ['mdi'], NaN)).toContain('limit=32');
  });
  it('has nothing to ask without a query or a usable prefix', () => {
    expect(searchUrl('   ', ['lucide'])).toBeNull();
    expect(searchUrl('arrow', [])).toBeNull();
    expect(searchUrl('arrow', ['bad prefix', '../x'])).toBeNull();
  });
  it('builds the SVG URL with and without options', () => {
    expect(iconSvgUrl('lucide:arrow-up-right')).toBe('https://api.iconify.design/lucide/arrow-up-right.svg');
    expect(iconSvgUrl('lucide:arrow-up-right', { height: 32, color: '#FF0000' })).toBe('https://api.iconify.design/lucide/arrow-up-right.svg?height=32&color=%23ff0000');
    expect(iconSvgUrl('flag:fr-4x3', { height: 24 })).toBe('https://api.iconify.design/flag/fr-4x3.svg?height=24');
  });
  it('normalises colours and drops ones that are not hex', () => {
    expect(iconSvgUrl('ph:star', { color: 'abc' })).toBe('https://api.iconify.design/ph/star.svg?color=%23aabbcc');
    expect(iconSvgUrl('ph:star', { color: '#11223380' })).toBe('https://api.iconify.design/ph/star.svg?color=%23112233');
    expect(iconSvgUrl('ph:star', { color: 'red', height: 0 })).toBe('https://api.iconify.design/ph/star.svg');
    expect(iconSvgUrl('ph:star', { height: 19.6 })).toBe('https://api.iconify.design/ph/star.svg?height=20');
  });
  it('refuses invalid ids', () => {
    expect(iconSvgUrl('lucide:../../etc')).toBeNull();
    expect(iconSvgUrl('nope')).toBeNull();
  });
  it('builds the collections URL', () => {
    expect(collectionsUrl(['lucide', 'ph'])).toBe('https://api.iconify.design/collections?prefixes=lucide,ph');
    expect(collectionsUrl([])).toBeNull();
  });
});

describe('parseSearch', () => {
  it('reads icons, drops repeats, bad names and sets that are not allowed', () => {
    const res = parseSearch(SEARCH_ANSWER, ['lucide']);
    expect(res.icons.map((i) => i.id)).toEqual(['lucide:arrow-up', 'lucide:bow-arrow', 'lucide:arrow-up-right']);
    expect(res.icons[2]).toEqual({ id: 'lucide:arrow-up-right', prefix: 'lucide', name: 'arrow-up-right' });
    expect(res.total).toBe(32);
  });
  it('says there may be more when the page came back full', () => {
    expect(parseSearch(SEARCH_ANSWER, ['lucide']).more).toBe(true);
    expect(parseSearch({ ...SEARCH_ANSWER, total: 11 }, ['lucide']).more).toBe(false);
  });
  it('reads an empty answer', () => {
    expect(parseSearch(EMPTY_ANSWER, ['lucide'])).toEqual({ icons: [], total: 0, more: false });
  });
  it('throws a plain sentence on anything else', () => {
    expect(() => parseSearch('Bad request', ['lucide'])).toThrow('cannot read');
    expect(() => parseSearch({ total: 3 }, ['lucide'])).toThrow('cannot read');
    expect(() => parseSearch(null, ['lucide'])).toThrow('cannot read');
  });
});

describe('parseCollections', () => {
  const info = parseCollections(COLLECTIONS_ANSWER, ['lucide', 'logos', 'broken', 'missing']);
  it('keeps name, total and licence for allowed sets only', () => {
    expect(Object.keys(info)).toEqual(['lucide', 'logos']);
    expect(info.lucide).toEqual({
      prefix: 'lucide',
      name: 'Lucide',
      total: 2204,
      licence: 'ISC',
      spdx: 'ISC',
      licenceUrl: 'https://github.com/lucide-icons/lucide/blob/main/LICENSE',
      author: 'Lucide Contributors',
      palette: false,
    });
    expect(info.logos.palette).toBe(true);
    expect(info.logos.spdx).toBe('CC0-1.0');
  });
  it('throws on a non-object answer', () => {
    expect(() => parseCollections([], ['lucide'])).toThrow('cannot read');
  });
});

describe('licence text', () => {
  const lucide = ICON_SETS[0];
  const live = parseCollections(COLLECTIONS_ANSWER, ['lucide']).lucide;
  it('writes the line shown under the grid', () => {
    expect(licenceLabel(lucide)).toBe('Lucide · ISC licence');
    expect(licenceLabel(lucide, live)).toBe('Lucide · ISC licence');
    expect(licenceLabel(ICON_SETS[1])).toBe('Material Symbols · Apache 2.0 licence');
    expect(creditNote(lucide, live)).toBe('No credit needed');
  });
  it('notices when the service reports a different licence', () => {
    const changed = { ...live, licence: 'CC BY 4.0', spdx: 'CC-BY-4.0' };
    expect(licenceChanged(lucide, live)).toBe(false);
    expect(licenceChanged(lucide, changed)).toBe(true);
    expect(licenceChanged(lucide, null)).toBe(false);
    expect(licenceLabel(lucide, changed)).toBe('Lucide · CC BY 4.0 licence');
    expect(creditNote(lucide, changed)).toBe('Check the licence');
    expect(creditNote(lucide, { ...live, licence: 'MIT', spdx: 'MIT' })).toBe('No credit needed');
  });
  it('sums up a group of sets', () => {
    expect(describeSets(ICON_SETS)).toBe('10 open sets · ISC, Apache 2.0 and MIT');
    expect(describeSets(FLAG_SETS)).toBe('2 open sets · MIT');
    expect(describeSets([ICON_SETS[0]])).toBe('1 open set · ISC');
  });
  it('knows which licences are open', () => {
    expect(isOpenLicence('MIT')).toBe(true);
    expect(isOpenLicence('CC-BY-SA-4.0')).toBe(false);
    expect(isOpenLicence('GPL-3.0')).toBe(false);
  });
});

describe('small helpers', () => {
  it('turns icon names into titles', () => {
    expect(iconTitle('arrow-up-right')).toBe('Arrow up right');
    expect(iconTitle('x')).toBe('X');
  });
  it('groups thousands', () => {
    expect(groupThousands(2204)).toBe('2,204');
    expect(groupThousands(999)).toBe('999');
    expect(groupThousands(1234567)).toBe('1,234,567');
  });
});

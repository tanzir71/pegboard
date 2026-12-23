import { describe, expect, it } from 'vitest';
import { GENERATORS, formatDate, formatPrice, formatTime, generateRow, generatorRows, generatorSources, groupThousands, matchGenerator, mulberry32, randomSeed, rowSeed } from './generate';
import { autoMap, listFields, planPopulate, type ScanTarget } from './fields';
import { COMPANIES, FIRST_NAMES, JOB_TITLES, LAST_NAMES, PLACES } from './words';

describe('seeded generator', () => {
  it('gives the same sequence for the same seed', () => {
    const a = mulberry32(1);
    const b = mulberry32(1);
    expect(a()).toBe(0.6270739405881613);
    expect(a()).toBe(0.002735721180215478);
    expect(b()).toBe(0.6270739405881613);
  });
  it('stays inside 0 to 1 and differs between seeds', () => {
    const a = mulberry32(42);
    const b = mulberry32(43);
    let same = 0;
    for (let i = 0; i < 200; i++) {
      const x = a();
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
      if (x === b()) same++;
    }
    expect(same).toBe(0);
  });
  it('derives a separate seed for every row', () => {
    expect(rowSeed(7, 0)).toBe(3655646642);
    expect(rowSeed(7, 1)).toBe(1946158587);
    expect(rowSeed(8, 0)).not.toBe(rowSeed(7, 0));
  });
});

describe('generateRow', () => {
  it('reproduces a row from its seed', () => {
    const row = generateRow(7, 0);
    expect(row.fullName).toBe('Ada Radcliffe');
    expect(row.email).toBe('ada.radcliffe@tidewatersupply.io');
    expect(row.company).toBe('Tidewater Supply');
    expect(row.jobTitle).toBe('Backend developer');
    expect(row.city).toBe('Kraków');
    expect(row.country).toBe('Poland');
    expect(row.address).toBe('300 Station Road');
    expect(row.phone).toBe('(503) 555-0161');
    expect(row.date).toBe('16 Mar 2025');
    expect(row.time).toBe('16:09');
    expect(row.price).toBe('$28.97');
    expect(row.number).toBe('4,614');
    expect(row.percentage).toBe('91%');
    expect(row.sentence).toBe('Every project shows shared files at a glance.');
    expect(row.uuid).toBe('45195fcd-8062-4e22-8a52-0939369c7af0');
    expect(generateRow(7, 0)).toEqual(row);
  });
  it('gives the next row different people', () => {
    expect(generateRow(7, 1).fullName).toBe('Hugo Lindqvist');
    expect(generateRow(7, 1).email).toBe('hugo.lindqvist@oaklinefreight.co');
  });
  it('applies the format options without changing the draw', () => {
    const row = generateRow(2024, 3, { dateFormat: 'iso', clock: '12', currency: '€' });
    expect(row.date).toBe('2025-02-25');
    expect(row.time).toBe('11:44 PM');
    expect(row.price).toBe('€1,395.78');
    expect(generateRow(2024, 3).fullName).toBe(row.fullName);
    expect(generateRow(2024, 3).time).toBe('23:44');
  });
  it('keeps every row coherent and well formed', () => {
    for (let i = 0; i < 300; i++) {
      const row = generateRow(99, i);
      expect(FIRST_NAMES).toContain(row.firstName);
      expect(LAST_NAMES).toContain(row.lastName);
      expect(COMPANIES).toContain(row.company);
      expect(JOB_TITLES).toContain(row.jobTitle);
      expect(row.fullName).toBe(`${row.firstName} ${row.lastName}`);
      expect(row.email.startsWith(`${row.firstName.toLowerCase()}.${row.lastName.toLowerCase()}@`)).toBe(true);
      expect(row.email).toMatch(/^[a-z]+\.[a-z]+@[a-z]+\.(com|co|io)$/);
      expect(PLACES.some((p) => p[0] === row.city && p[1] === row.country)).toBe(true);
      expect(row.phone).toMatch(/^\(\d{3}\) 555-01\d\d$/);
      expect(row.uuid).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
      expect(row.price).toMatch(/^\$\d{1,3}(,\d{3})*\.\d\d$/);
      expect(row.percentage).toMatch(/^(100|\d{1,2})%$/);
      expect(row.sentence).toMatch(/^[A-Z].+\.$/);
      const sentences = row.paragraph.split('. ').length;
      expect(sentences).toBeGreaterThanOrEqual(3);
      expect(sentences).toBeLessThanOrEqual(5);
    }
  });
  it('has a value for every listed generator', () => {
    const row = generateRow(1, 0);
    for (const g of GENERATORS) expect(row[g.id].length).toBeGreaterThan(0);
    expect(Object.keys(row).sort()).toEqual(GENERATORS.map((g) => g.id).sort());
  });
});

describe('formatting', () => {
  it('groups thousands', () => {
    expect(groupThousands(0)).toBe('0');
    expect(groupThousands(999)).toBe('999');
    expect(groupThousands(1000)).toBe('1,000');
    expect(groupThousands(1234567)).toBe('1,234,567');
    expect(groupThousands(-45000)).toBe('-45,000');
  });
  it('writes dates in each format', () => {
    const day = Date.UTC(2026, 2, 4);
    expect(formatDate(day, 'iso')).toBe('2026-03-04');
    expect(formatDate(day, 'dmy')).toBe('4 Mar 2026');
    expect(formatDate(day, 'mdy')).toBe('Mar 4, 2026');
    expect(formatDate(day, 'slash')).toBe('04/03/2026');
    expect(formatDate(day, 'us')).toBe('03/04/2026');
  });
  it('writes times on both clocks', () => {
    expect(formatTime(0, 5, '24')).toBe('00:05');
    expect(formatTime(0, 5, '12')).toBe('12:05 AM');
    expect(formatTime(12, 0, '12')).toBe('12:00 PM');
    expect(formatTime(21, 41, '12')).toBe('9:41 PM');
  });
  it('writes prices from cents', () => {
    expect(formatPrice(100, '$')).toBe('$1.00');
    expect(formatPrice(128405, '£')).toBe('£1,284.05');
    expect(formatPrice(99, 'USD ')).toBe('USD 0.99');
  });
});

describe('matchGenerator', () => {
  it('matches layer names by alias', () => {
    expect(matchGenerator('name')).toBe('fullName');
    expect(matchGenerator('firstname')).toBe('firstName');
    expect(matchGenerator('role')).toBe('jobTitle');
    expect(matchGenerator('tel')).toBe('phone');
    expect(matchGenerator('bio')).toBe('paragraph');
    expect(matchGenerator('id')).toBe('uuid');
    expect(matchGenerator('avatar')).toBeNull();
  });
  it('never claims one alias for two generators', () => {
    const seen = new Set<string>();
    for (const g of GENERATORS) {
      for (const alias of g.aliases) {
        expect(seen.has(alias)).toBe(false);
        seen.add(alias);
      }
    }
  });
});

describe('generators as sources', () => {
  const targets: ScanTarget[] = [
    {
      id: 'c1',
      name: 'Card 1',
      x: 0,
      y: 0,
      direct: false,
      layers: [
        { id: 'a', name: '#name', text: 'Name' },
        { id: 'b', name: 'Email', text: 'email@example.com' },
        { id: 'c', name: 'Divider label', text: 'Details' },
      ],
    },
    { id: 'c2', name: 'Card 2', x: 300, y: 0, direct: false, layers: [{ id: 'd', name: '{name}', text: 'Name' }] },
  ];
  it('offers every generator, picked by its aliases', () => {
    const sources = generatorSources();
    expect(sources.length).toBe(18);
    expect(sources[0]).toEqual({ id: 'fullName', label: 'Full name', keys: ['fullname', 'name', 'person', 'author', 'user', 'customer', 'contact'] });
    const { fields, other } = listFields(targets, sources);
    expect(fields.map((f) => [f.key, f.layers])).toEqual([
      ['name', 2],
      ['email', 1],
    ]);
    expect(other).toBe(1);
    expect(autoMap(fields, sources)).toEqual({ name: 'fullName', email: 'email' });
  });
  it('fills each selected frame from its own row, the same way every time', () => {
    const sources = generatorSources();
    const mapping = autoMap(listFields(targets, sources).fields, sources);
    const plan = planPopulate(targets, generatorRows(7), { order: 'rows', startRow: 1, mapping, fallback: '' });
    expect(plan.changes.map((c) => [c.id, c.after])).toEqual([
      ['a', 'Ada Radcliffe'],
      ['b', 'ada.radcliffe@tidewatersupply.io'],
      ['d', 'Hugo Lindqvist'],
    ]);
    expect(plan.filled).toBe(2);
    const later = planPopulate(targets, generatorRows(7), { order: 'rows', startRow: 2, mapping, fallback: '' });
    expect(later.changes[0].after).toBe('Hugo Lindqvist');
  });
  it('makes a four-digit seed from a random draw', () => {
    expect(randomSeed(() => 0)).toBe(1000);
    expect(randomSeed(() => 0.5)).toBe(5500);
    expect(randomSeed(() => 0.9999)).toBe(9999);
  });
});

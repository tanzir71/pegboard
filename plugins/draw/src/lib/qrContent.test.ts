import { describe, expect, it } from 'vitest';
import { cleanNumber, eventPayload, parsePlace, phonePayload, placePayload, smsPayload } from './qr';
import { columnNames, guessColumns, listRows, tidyRows } from './qrList';

describe('phone and text message', () => {
  it('keeps what can be dialled', () => {
    expect(cleanNumber(' (+44) 20 7946-0123 ')).toBe('+44207946' + '0123');
    expect(cleanNumber('020.7946.0123')).toBe('02079460123');
    expect(phonePayload('+44 20 7946 0123')).toBe('tel:+442079460123');
    expect(phonePayload('*100#')).toBe('tel:*100%23');
  });

  it('leaves the message as it is, colons and all', () => {
    expect(smsPayload({ to: '+44 20 7946 0123', body: 'JOIN: table 4; thanks' })).toBe('SMSTO:+442079460123:JOIN: table 4; thanks');
  });
});

describe('place', () => {
  it('reads coordinates the way maps write them', () => {
    expect(parsePlace('55.6761, 12.5683')).toEqual({ lat: 55.6761, lon: 12.5683 });
    expect(parsePlace(' -33.8568 151.2153 ')).toEqual({ lat: -33.8568, lon: 151.2153 });
    expect(parsePlace('40.6892° N, 74.0445° W')).toEqual({ lat: 40.6892, lon: -74.0445 });
    expect(placePayload({ lat: -33.8568, lon: 151.2153 })).toBe('geo:-33.8568,151.2153');
  });
  it('turns down what is not on the map', () => {
    for (const text of ['', '55.6', '95, 10', '10, 190', 'Main Street 4']) expect(parsePlace(text), text).toBeNull();
  });
});

describe('event', () => {
  const base = { title: 'Winter concert', date: '2026-12-31', start: '19:30', end: '21:00', place: '', notes: '' };
  it('writes local times and escapes the text', () => {
    expect(eventPayload({ ...base, title: 'Concert; late, loud', place: 'Hall 2, Main St', notes: 'Doors 19:00\nBring \\ coat' }).split('\r\n')).toEqual([
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'BEGIN:VEVENT',
      'SUMMARY:Concert\\; late\\, loud',
      'DTSTART:20261231T193000',
      'DTEND:20261231T210000',
      'LOCATION:Hall 2\\, Main St',
      'DESCRIPTION:Doors 19:00\\nBring \\\\ coat',
      'END:VEVENT',
      'END:VCALENDAR',
    ]);
  });
  it('ends after midnight on the next day, also across a year', () => {
    expect(eventPayload({ ...base, end: '00:30' })).toContain('DTEND:20270101T003000');
    expect(eventPayload({ ...base, end: '' })).not.toContain('DTEND');
  });
  it('covers the whole day without times', () => {
    const text = eventPayload({ ...base, date: '2028-02-28', start: '', end: '' });
    expect(text).toContain('DTSTART;VALUE=DATE:20280228');
    expect(text).toContain('DTEND;VALUE=DATE:20280229');
  });
});

describe('a list of codes', () => {
  const table = [['Table', 'Link', 'Zone'], ['T1', 'https://example.com/1', 'Garden'], ['T2', 'https://example.com/2', 'Garden']];
  it('finds the links, the names and the headings', () => {
    expect(guessColumns(table)).toEqual({ header: true, content: 1, name: 0 });
    expect(guessColumns(table.slice(1))).toEqual({ header: false, content: 1, name: 0 });
    expect(guessColumns([['https://example.com/1'], ['https://example.com/2']])).toEqual({ header: false, content: 0, name: -1 });
    expect(guessColumns([['example.com/a', 'Poster'], ['example.com/b', 'Flyer']])).toEqual({ header: false, content: 0, name: 1 });
    expect(guessColumns([])).toEqual({ header: false, content: 0, name: -1 });
  });
  it('names the columns, with a number where a heading is missing', () => {
    expect(columnNames([['Table', '', 'Zone']], true)).toEqual(['Table', 'Column 2', 'Zone']);
    expect(columnNames(table, false)).toEqual(['Column 1', 'Column 2', 'Column 3']);
  });
  it('evens out the rows and says which ones cannot be used', () => {
    const rows = tidyRows([['T1', ' https://example.com/1 '], ['', ''], ['T2'], ['', 'x'.repeat(2400)]]);
    expect(rows).toHaveLength(3);
    expect(listRows(rows, { header: false, content: 1, name: 0 }, 'M').map((r) => [r.name.slice(0, 5), r.problem])).toEqual([['T1', ''], ['T2', 'empty'], ['xxxxx', 'long']]);
    // The same text fits at a lower recovery level.
    expect(listRows(rows, { header: false, content: 1, name: 0 }, 'L')[2].problem).toBe('');
  });
});

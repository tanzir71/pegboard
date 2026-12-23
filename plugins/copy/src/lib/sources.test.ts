import { describe, expect, it } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { writeXlsx } from '@ofp/shared';
import { airtableRows, currentRows, maskKey, openAirtable, openFiles, openSheets, openText, parseAirtableLink, parseSheetsLink, pictureFinder, sourceId, type Fetch } from './sources';

const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
const csv = (text: string) => strToU8(text);

/** A service that answers from a list, and remembers what it was asked. */
function service(answers: Array<{ status?: number; body: unknown }>): { get: Fetch; calls: Array<{ url: string; headers: Record<string, string> }> } {
  const calls: Array<{ url: string; headers: Record<string, string> }> = [];
  const get: Fetch = async (url, init) => {
    calls.push({ url, headers: init.headers });
    const next = answers[calls.length - 1];
    const status = next.status || 200;
    return { ok: status < 400, status, json: async () => next.body };
  };
  return { get, calls };
}

describe('files', () => {
  it('opens a ZIP with a spreadsheet and pictures, and skips what a Mac adds', () => {
    const zip = zipSync({
      'team/people.csv': csv('name,photo\nAda,ada.jpg\nHugo,hugo.png'),
      'team/photos/hugo.png': png,
      'team/photos/ada.jpg': png,
      '__MACOSX/team/._people.csv': csv('junk'),
      'team/.DS_Store': csv('junk'),
      'team/readme.md': csv('# hi'),
    });
    const loaded = openFiles([{ name: 'team.zip', bytes: zip }]);
    expect(loaded.name).toBe('team.zip');
    expect(currentRows(loaded).rows).toEqual([
      ['name', 'photo'],
      ['Ada', 'ada.jpg'],
      ['Hugo', 'hugo.png'],
    ]);
    expect(loaded.pictures.map((p) => p.name)).toEqual(['team/photos/ada.jpg', 'team/photos/hugo.png']);
    const find = pictureFinder(loaded.pictures.map((p) => p.name));
    expect([find('ada.jpg'), find('ADA'), find('photos\\hugo.png'), find('lena.png'), find('')]).toEqual(['team/photos/ada.jpg', 'team/photos/ada.jpg', 'team/photos/hugo.png', null, null]);
  });
  it('tells an Excel file from a ZIP and keeps every sheet with rows', () => {
    const book = writeXlsx([
      { name: 'People', rows: [['name'], ['Ada']] },
      { name: 'Empty', rows: [] },
      { name: 'Cities', rows: [['city'], ['Lisbon']] },
    ]);
    const loaded = openFiles([{ name: 'book.xlsx', bytes: book }]);
    expect(loaded.tables.map((t) => t.name)).toEqual(['People', 'Cities']);
    const zipped = openFiles([{ name: 'all.zip', bytes: zipSync({ 'data.xlsx': book, 'a.png': png }) }]);
    expect([zipped.tables.length, zipped.pictures.length]).toEqual([2, 1]);
  });
  it('makes one row per picture when there is no spreadsheet, in the order a person counts', () => {
    const loaded = openFiles(['shot 10.png', 'shot 2.png'].map((name) => ({ name, bytes: png })));
    expect(currentRows(loaded).rows).toEqual([['Picture'], ['shot 2.png'], ['shot 10.png']]);
    expect(loaded.name).toBe('2 pictures');
  });
  it('adds pictures to the rows that are already open', () => {
    const rows = openText('name,photo\nAda,ada.png');
    const both = openFiles([{ name: 'ada.png', bytes: png }], rows);
    expect([both.name, both.tables.length, both.pictures.length]).toEqual(['Pasted rows', 1, 1]);
  });
  it('says what it cannot open', () => {
    expect(() => openFiles([{ name: 'clip.mov', bytes: png }])).toThrow('clip.mov is not a spreadsheet, a JSON file, a picture or a ZIP of them.');
    expect(openFiles([{ name: 'clip.mov', bytes: png }, { name: 'a.csv', bytes: csv('n\n1') }]).notes).toEqual(['clip.mov left out']);
  });
});

describe('Google Sheets', () => {
  const id = '1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789';
  const about = { properties: { title: 'Team' }, sheets: [{ properties: { sheetId: 0, title: 'People' } }, { properties: { sheetId: 77, title: "Q3's list" } }, { properties: { sheetId: 9, title: 'Old', hidden: true } }] };

  it('reads the id and the tab from a link, and names links that cannot work', () => {
    expect(parseSheetsLink(`https://docs.google.com/spreadsheets/d/${id}/edit?gid=77#gid=77`)).toEqual({ id, gid: '77' });
    expect(parseSheetsLink(`https://docs.google.com/spreadsheets/u/1/d/${id}/edit`)).toEqual({ id, gid: '' });
    expect(() => parseSheetsLink('https://docs.google.com/spreadsheets/d/e/2PACX-1vabc/pubhtml')).toThrow('publish to web');
    expect(() => parseSheetsLink('https://example.com')).toThrow('That is not a Google Sheets link');
  });
  it('asks for the tab in the link, with the key in a header and never in the address', async () => {
    const { get, calls } = service([{ body: about }, { body: { values: [[], ['name', 'seats'], ['Ada', 3], [], ['Hugo']] } }]);
    const loaded = await openSheets({ id, gid: '77' }, ' test-key ', get);
    expect(calls.map((c) => c.url)).toEqual([
      `https://sheets.googleapis.com/v4/spreadsheets/${id}?fields=properties.title,sheets.properties(sheetId,title,hidden,sheetType)`,
      `https://sheets.googleapis.com/v4/spreadsheets/${id}/values/'Q3''s%20list'?majorDimension=ROWS&valueRenderOption=FORMATTED_VALUE`,
    ]);
    expect(calls.every((c) => c.headers['X-Goog-Api-Key'] === 'test-key' && c.url.indexOf('test-key') === -1)).toBe(true);
    expect(loaded.tables.map((t) => [t.name, t.rows === null])).toEqual([
      ['People', true],
      ["Q3's list", false],
    ]);
    expect(currentRows(loaded).rows).toEqual([['name', 'seats'], ['Ada', '3'], ['Hugo']]);
    expect(loaded.ref).toEqual({ kind: 'sheets', id, tab: "Q3's list", name: 'Team' });
    expect(sourceId(loaded.ref)).toBe(`sheets:${id}:Q3's list`);
  });
  it('turns an error into a sentence that says what to do', async () => {
    const fail = (status: number, body: unknown) => openSheets({ id }, 'k', service([{ status, body }]).get);
    await expect(fail(400, { error: { status: 'INVALID_ARGUMENT', message: 'API key not valid. Please pass a valid API key.' } })).rejects.toThrow('Google does not accept this key.');
    await expect(fail(403, { error: { status: 'PERMISSION_DENIED', message: 'Google Sheets API has not been used in project 1 before or it is disabled.' } })).rejects.toThrow('The Google Sheets API is off for this key.');
    await expect(fail(403, { error: { status: 'PERMISSION_DENIED', message: 'The caller does not have permission' } })).rejects.toThrow('This sheet is private.');
    await expect(fail(404, {})).rejects.toThrow('There is no sheet at that link.');
    await expect(
      openSheets({ id }, 'k', async () => {
        throw new TypeError('Failed to fetch');
      }),
    ).rejects.toThrow('No answer. Check your internet connection');
  });
});

describe('Airtable', () => {
  const from = { base: 'appABCDEFGHIJKLMN', table: 'tblABCDEFGHIJKLMN', view: 'viwABCDEFGHIJKLMN' };

  it('reads base, table and view from a link', () => {
    expect(parseAirtableLink(`https://airtable.com/${from.base}/${from.table}/${from.view}?blocks=hide`)).toEqual(from);
    expect(() => parseAirtableLink(`https://airtable.com/${from.base}`)).toThrow('Click the table first');
    expect(() => parseAirtableLink('https://airtable.com/shrABCDEFGHIJ')).toThrow('That is a share link.');
  });
  it('follows the pages, waits between them, and keeps the record ids', async () => {
    const { get, calls } = service([
      { body: { records: [{ id: 'rec1', fields: { Name: 'Ada', Live: true } }], offset: 'itr/rec1' } },
      { body: { records: [{ id: 'rec2', fields: { Name: 'Hugo', Seats: 3 } }] } },
    ]);
    const waits: number[] = [];
    const seen: number[] = [];
    const loaded = await openAirtable(from, 'test-token', get, (n) => seen.push(n), async (ms) => void waits.push(ms));
    expect(calls.map((c) => c.url)).toEqual([
      `https://api.airtable.com/v0/${from.base}/${from.table}?pageSize=100&view=${from.view}`,
      `https://api.airtable.com/v0/${from.base}/${from.table}?pageSize=100&view=${from.view}&offset=itr%2Frec1`,
    ]);
    expect(calls[0].headers).toEqual({ Authorization: 'Bearer test-token' });
    expect([waits.length, seen]).toEqual([1, [1, 2]]);
    expect(currentRows(loaded)).toEqual({
      rows: [
        ['Name', 'Live', 'Seats'],
        ['Ada', 'true', ''],
        ['Hugo', 'false', '3'],
      ],
      ids: ['rec1', 'rec2'],
    });
  });
  it('names attachments by file and lists where the pictures are', () => {
    const made = airtableRows([{ id: 'r', fields: { Photo: [{ url: 'https://files.test/a', filename: 'ada.png' }, { url: 'https://files.test/b', filename: 'cv.pdf' }], Owner: { id: 'u', email: 'a@x.io', name: 'Ada' }, Tags: ['a', 'b'] } }]);
    expect(made.rows[1]).toEqual(['ada.png, cv.pdf', 'Ada', 'a, b']);
    expect(made.links).toEqual([{ name: 'ada.png', url: 'https://files.test/a' }]);
  });
  it('explains a refused token', async () => {
    await expect(openAirtable(from, 't', service([{ status: 401, body: { error: { type: 'AUTHENTICATION_REQUIRED', message: 'x' } } }]).get)).rejects.toThrow('Airtable does not accept this token.');
    await expect(openAirtable(from, 't', service([{ status: 403, body: {} }]).get)).rejects.toThrow('data.records:read');
  });
});

describe('keys', () => {
  it('are never shown in full', () => {
    expect(maskKey('example-key-1234')).toBe('••••••••1234');
    expect(maskKey('short')).toBe('••••••••');
  });
});

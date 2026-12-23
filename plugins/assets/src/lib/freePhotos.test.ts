import { describe, expect, it } from 'vitest';
import {
  answerKey, creditLine, creditName, findAnswer, isSmall, keepAnswer, lastDay, maskKey, neededSize, openversePhoto, pictureUrl, placedSize, readAnswer, recentWords, searchUrl, thumbUrl,
  type Kept, type PhotoAnswer, type PhotoQuery,
} from './freePhotos';
import { STARTER } from './photoStarter';

const ID = '4f766dbb-0f0b-4c9e-8a53-2f1d0c5b7a11';
const lake = { id: ID, title: 'Mountain Lake', creator: 'Nadia Berg', license: 'cc0', source: 'stocksnap', foreign_landing_url: 'https://stocksnap.io/photo/1', width: 6000, height: 4000 };
const query = (over: Partial<PhotoQuery> = {}): PhotoQuery => ({ source: 'openverse', text: ' mountain  lake ', orientation: 'any', colour: '', ...over });

describe('searchUrl', () => {
  it('asks Openverse for photographs without rights only', () => {
    expect(searchUrl(query(), 1)).toBe('https://api.openverse.org/v1/images/?q=mountain%20lake&license=cc0,pdm&category=photograph&page_size=20&page=1');
    expect(searchUrl(query({ orientation: 'tall', colour: 'red' }), 2)).toContain('&aspect_ratio=tall&page_size=20&page=2');
  });
  it('writes the filters the way Pexels names them, and leaves out a colour it does not know', () => {
    expect(searchUrl(query({ source: 'pexels', orientation: 'wide', colour: 'turquoise' }), 3)).toBe('https://api.pexels.com/v1/search?query=mountain%20lake&orientation=landscape&color=turquoise&per_page=20&page=3');
    expect(searchUrl(query({ source: 'pexels', colour: 'red&x=1' }), 1)).not.toContain('color');
  });
  it('keeps typed signs inside the search words', () => {
    expect(searchUrl(query({ text: 'salt & pepper?license=by' }), 1)).toContain('q=salt%20%26%20pepper%3Flicense%3Dby&license=cc0,pdm');
  });
});

describe('readAnswer', () => {
  it('reads an Openverse answer and drops what is not free of rights', () => {
    const answer = readAnswer('openverse', { result_count: 240, page_count: 12, page: 1, results: [lake, { ...lake, id: ID.replace('4f', '5f'), license: 'by-sa' }, lake, { id: '../evil' }, null] });
    expect(answer).toEqual({
      total: 240,
      more: true,
      photos: [{ id: ID, source: 'openverse', title: 'Mountain Lake', creator: 'Nadia Berg', site: 'StockSnap', license: 'CC0', page: 'https://stocksnap.io/photo/1', width: 6000, height: 4000, file: '' }],
    });
    expect(readAnswer('openverse', { results: [], page: 12, page_count: 12 })).toEqual({ total: 0, more: false, photos: [] });
  });
  it('reads a Pexels answer and refuses pictures from another host', () => {
    const photo = { id: 77, alt: 'A cup of tea', photographer: 'Lan Pham', url: 'https://www.pexels.com/photo/77/', width: 4000, height: 6000, src: { original: 'https://images.pexels.com/photos/77/tea.jpeg?x=1' } };
    const answer = readAnswer('pexels', { total_results: 1, next_page: 'https://api.pexels.com/v1/search?page=2', photos: [photo, { ...photo, id: 78, src: { original: 'https://example.com/a.jpg' } }] });
    expect(answer && answer.photos).toMatchObject([{ id: '77', site: 'Pexels', license: 'Pexels licence', file: 'https://images.pexels.com/photos/77/tea.jpeg' }]);
    expect(answer && answer.more).toBe(true);
  });
  it('is null for something else', () => {
    expect(readAnswer('openverse', { detail: 'throttled' })).toBeNull();
    expect(readAnswer('pexels', 'no')).toBeNull();
  });
  it('makes a title out of a file name and strips markup', () => {
    expect(openversePhoto({ ...lake, title: 'File:Lake <b>view</b>.JPG', creator: '<a href="x">Ann</a>', source: 'wikimedia' })).toMatchObject({ title: 'Lake view', creator: 'Ann', site: 'Wikimedia Commons' });
    expect(openversePhoto({ ...lake, title: null })).toMatchObject({ title: 'Untitled photo' });
    expect(openversePhoto({ ...lake, foreign_landing_url: 'javascript:alert(1)' })).toMatchObject({ page: '' });
  });
});

describe('pictures', () => {
  const photo = openversePhoto(lake) as NonNullable<ReturnType<typeof openversePhoto>>;
  it('builds the addresses', () => {
    expect(thumbUrl(photo)).toBe(`https://api.openverse.org/v1/images/${ID}/thumb/`);
    expect(pictureUrl(photo, 800)).toBe(`https://api.openverse.org/v1/images/${ID}/thumb/?full_size=true&compressed=false`);
    const p = { ...photo, source: 'pexels' as const, file: 'https://images.pexels.com/photos/7/a.jpeg', width: 3000 };
    expect(pictureUrl(p, 1200.2)).toBe('https://images.pexels.com/photos/7/a.jpeg?auto=compress&cs=tinysrgb&w=1201');
    expect(pictureUrl(p, 5000)).toContain('w=3000');
  });
  it('asks for twice the layer, never less than 1920 and never more than Figma takes', () => {
    expect(neededSize(photo, { width: 300, height: 200 })).toEqual({ width: 1920, height: 1280 });
    expect(neededSize(photo, { width: 1200, height: 400 })).toEqual({ width: 2400, height: 1600 });
    expect(neededSize(photo, { width: 1000, height: 1000 })).toEqual({ width: 3000, height: 2000 });
    expect(neededSize(photo, { width: 5000, height: 100 })).toEqual({ width: 4096, height: 2731 });
  });
  it('knows when a picture is too small for its layer', () => {
    expect(isSmall({ width: 960, height: 640 }, { width: 900, height: 600 })).toBe(false);
    expect(isSmall({ width: 960, height: 640 }, { width: 900, height: 900 })).toBe(true);
  });
  it('gives new layers the shape of the photo', () => {
    expect(placedSize({ width: 6000, height: 4000 })).toEqual({ width: 640, height: 427 });
    expect(placedSize({ width: 100, height: 200 })).toEqual({ width: 320, height: 640 });
  });
});

describe('credits', () => {
  it('names the person when there is one', () => {
    const p = { title: 'Tea', creator: 'Ann', site: 'Flickr', license: 'CC0' };
    expect(creditLine(p)).toBe('Photo: Ann, Flickr, CC0');
    expect(creditName(p)).toBe('Tea by Ann (Flickr, CC0)');
    expect(creditLine({ ...p, creator: '' })).toBe('Photo: Flickr, CC0');
    expect(creditName({ ...p, creator: '' })).toBe('Tea (Flickr, CC0)');
  });
});

describe('what is remembered', () => {
  const answer: PhotoAnswer = { photos: [], total: 3, more: false };
  const now = 1e12;
  it('finds an answer again whatever the case and spacing, until it is two weeks old', () => {
    const kept = keepAnswer([], answerKey(query(), 1), ' mountain  lake', answer, now);
    expect(findAnswer(kept, answerKey(query({ text: 'Mountain Lake' }), 1), now + 1)).toBe(answer);
    expect(findAnswer(kept, answerKey(query(), 2), now)).toBeNull();
    expect(findAnswer(kept, answerKey(query({ orientation: 'tall' }), 1), now)).toBeNull();
    expect(findAnswer(kept, answerKey(query(), 1), now + 15 * 86400000)).toBeNull();
  });
  it('keeps the newest thirty and lists each search once', () => {
    let kept: Kept[] = [];
    for (let i = 0; i < 40; i++) kept = keepAnswer(kept, answerKey(query({ text: `word ${i % 35}` }), 1), `word ${i % 35}`, answer, now + i);
    expect(kept).toHaveLength(30);
    kept = keepAnswer(kept, answerKey(query({ text: 'Word 4' }), 2), 'Word 4', answer, now + 50);
    expect(recentWords(kept, 'openverse', now + 60, 3)).toEqual(['Word 4', 'word 3', 'word 2']);
    expect(recentWords(kept, 'pexels', now + 60)).toEqual([]);
  });
  it('counts the searches of the last day', () => {
    expect(lastDay([now - 90000000, now - 1000, now], now)).toEqual([now - 1000, now]);
  });
  it('shows only the end of a key', () => {
    expect(maskKey('abcdefgh12345678')).toBe('Key ending in 5678');
  });
});

describe('the starter photos', () => {
  it('are all readable, different and CC0, in more than one shape', () => {
    expect(STARTER).toHaveLength(18);
    expect(new Set(STARTER.map((p) => p.id)).size).toBe(18);
    expect(STARTER.every((p) => p.license === 'CC0' && /^https:\/\//.test(p.page) && p.width > 1000)).toBe(true);
    expect(STARTER.some((p) => p.height > p.width)).toBe(true);
  });
});

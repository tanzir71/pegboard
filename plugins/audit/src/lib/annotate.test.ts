import { describe, expect, it } from 'vitest';
import {
  altState,
  bodySize,
  collectNotes,
  confirmed,
  countNotes,
  formatNotes,
  headingFlags,
  labelSpots,
  landmarkFlags,
  levelFromName,
  noteLabel,
  notesToHtml,
  notesToMarkdown,
  parseNotes,
  sortImages,
  type LayerFact,
} from './annotate';

const FRAME = { width: 1440, height: 1200 };
let n = 0;
const fact = (name: string, x: number, y: number, width: number, height: number, more: Partial<LayerFact> = {}): LayerFact => ({ id: `${++n}`, name, path: `Screen / ${name}`, depth: 1, x, y, width, height, notes: {}, ...more });
const box = (name: string, x: number, y: number, w: number, h: number, more: Partial<LayerFact> = {}) => fact(name, x, y, w, h, { box: true, ...more });
const text = (value: string, size: number, y: number, more: Partial<LayerFact> = {}) => fact(value, 40, y, 300, size * 1.3, { depth: 2, text: value, size, weight: 400, ...more });
const roles = (facts: LayerFact[]) => collectNotes(facts, FRAME).landmarks.map((l) => `${l.name}:${l.role}`);

describe('landmark guesses', () => {
  it('reads names', () => {
    expect(roles([box('Header', 0, 0, 1440, 72), box('Main nav', 200, 10, 600, 40, { depth: 2 }), box('Sidebar', 0, 72, 240, 1000), box('Content', 240, 72, 1200, 1000), box('Search bar', 900, 10, 300, 40, { depth: 2 }), box('Footer', 0, 1100, 1440, 100)])).toEqual([
      'Header:banner',
      'Main nav:navigation',
      'Search bar:search',
      'Sidebar:complementary',
      'Content:main',
      'Footer:contentinfo',
    ]);
  });
  it('falls back to the place on the screen', () => {
    const found = collectNotes([box('Frame 1', 0, 0, 1440, 80), box('Frame 2', 0, 80, 1440, 1000), box('Frame 3', 0, 1080, 1440, 120)], FRAME).landmarks;
    expect(found.map((l) => l.role)).toEqual(['banner', 'main', 'contentinfo']);
    expect(found.every((l) => l.guess)).toBe(true);
    expect(found[1].why).toBe('The largest area');
  });
  it('leaves card headers, buttons and icons alone', () => {
    expect(roles([box('Card header', 100, 300, 300, 40, { depth: 3 }), box('Search icon', 10, 10, 24, 24), box('Menu button', 10, 10, 40, 40)])).toEqual([]);
  });
  it('names a region after its first heading, and never brings back what was dismissed', () => {
    const facts = [box('Pricing section', 0, 100, 1440, 400), text('Simple pricing', 32, 120), text('Pay for what you use. Cancel any time, no questions asked.', 16, 180), box('Header', 0, 0, 1440, 72, { notes: { landmark: null } })];
    const found = collectNotes(facts, FRAME).landmarks;
    expect(found.map((l) => [l.role, l.label])).toEqual([['region', 'Simple pricing']]);
  });
});

describe('heading guesses', () => {
  const body = text('Orders placed before noon leave the warehouse the same day.', 16, 300);
  it('ranks sizes, with one h1', () => {
    const found = collectNotes([text('Orders', 32, 0), body, text('Latest', 24, 200), text('Returned', 24, 400), text('Details', 20, 500)], FRAME).headings;
    expect(found.map((h) => `${h.text} ${h.level}`)).toEqual(['Orders 1', 'Latest 2', 'Returned 2', 'Details 3']);
    expect(found[0].why).toBe('32 px, the largest text');
  });
  it('makes the first of several large texts the h1', () => {
    const found = collectNotes([text('One', 24, 0), text('Two', 24, 100), text('Three', 20, 200), body], FRAME).headings;
    expect(found.map((h) => h.level)).toEqual([1, 2, 3]);
  });
  it('fits guesses in below the levels a person set, and leaves an introduction alone', () => {
    const set = (level: number) => ({ notes: { heading: { level } } });
    const intro = text('Lake, temples and the long corridor, with a guide who grew up next door.', 20, 90, { weight: 400 });
    const found = collectNotes([text('Halden Tours', 20, 0, { ...set(6), weight: 700 }), text('A day out', 56, 40, set(1)), intro, text('Plan your visit', 32, 140, set(2)), text('Tower of Incense', 20, 200, { weight: 600 }), text('Fine print', 18, 400, { weight: 600 }), body, text('Every 20 minutes from the east pier, until sunset.', 16, 360)], FRAME).headings;
    expect(found.map((h) => `${h.text} ${h.level}`)).toEqual(['Halden Tours 6', 'A day out 1', 'Plan your visit 2', 'Tower of Incense 3']);
    expect(found[3].why).toBe('20 px, body is 16');
    const next = collectNotes([text('A day out', 56, 0, set(1)), text('Boats', 24, 140, { ...set(3), weight: 600 }), text('Walks', 24, 200, { weight: 600 }), body], FRAME).headings;
    expect(next.map((h) => h.level)).toEqual([1, 3, 3]);
  });
  it('trusts a level in the style name, and skips prices, buttons and long text', () => {
    const found = collectNotes([text('Plans', 20, 0, { styleName: 'Heading/2' }), text('€ 24.00', 48, 40), text('Start free trial', 20, 90, { inControl: true }), body], FRAME).headings;
    expect(found.map((h) => `${h.text} ${h.level}`)).toEqual(['Plans 2']);
    expect(levelFromName('H3')).toBe(3);
    expect(levelFromName('Heading 1 / Bold')).toBe(1);
    expect(levelFromName('Path 2')).toBe(null);
    expect(levelFromName('Title 10')).toBe(null);
  });
  it('finds the body size by how much text has it', () => {
    expect(bodySize([{ text: 'Big', size: 40 }, { text: 'A long line of running text', size: 14 }, { text: 'x', size: 12 }])).toBe(14);
    // Many bold card titles do not make their size the body size.
    expect(bodySize([{ text: 'Tower of Incense, Boats on the lake', size: 20, weight: 600 }, { text: 'Climb early in the day', size: 16, weight: 400 }])).toBe(16);
    expect(bodySize([{ text: 'Bold all over', size: 18, weight: 700 }])).toBe(18);
  });
});

describe('checks', () => {
  it('finds skipped levels and h1 problems', () => {
    const h = (...levels: number[]) => headingFlags(levels.map((level, i) => ({ id: String(i), level })));
    expect(h(1, 2, 3, 2, 3)).toEqual([]);
    expect(h(1, 3)).toEqual([{ id: '1', text: 'Skips h2' }]);
    expect(h(1, 2, 1)).toEqual([{ id: '2', text: 'Second h1' }]);
    expect(h(2, 3)[0].id).toBe(null);
    expect(h()).toEqual([]);
  });
  it('wants one main, and names where they are needed', () => {
    const l = (role: 'main' | 'navigation' | 'region', label = '') => ({ id: `${role}${label}`, role, label });
    expect(landmarkFlags([l('main'), l('navigation')])).toEqual([]);
    expect(landmarkFlags([l('navigation'), l('navigation', 'Footer')]).map((f) => f.text)).toEqual(['No main landmark. There is nothing to skip to.', 'Name it, there are several']);
    expect(landmarkFlags([l('main'), l('region')]).map((f) => f.text)).toEqual(['Needs a name']);
  });
  it('judges alt text', () => {
    const s = (alt: string, decorative = false) => altState({ alt, decorative }).state;
    expect([s(''), s('IMG_2041.jpg'), s('image'), s('Photo of a dog'), s('A courier hands over a parcel'), s('', true)]).toEqual(['missing', 'weak', 'weak', 'weak', 'described', 'decorative']);
    const list = [
      { alt: 'A courier', decorative: false, guess: false },
      { alt: '', decorative: true, guess: true },
      { alt: '', decorative: false, guess: true },
    ];
    expect(sortImages(list).map((i) => list.indexOf(i))).toEqual([2, 0, 1]);
  });
});

describe('storage', () => {
  it('round-trips, keeps a dismissal, and drops what is damaged', () => {
    const notes = { landmark: { role: 'region' as const, label: 'Plans' }, heading: null, image: { alt: 'A dog', decorative: false } };
    expect(parseNotes(formatNotes(notes))).toEqual(notes);
    expect(formatNotes({})).toBe('');
    expect(parseNotes('nope')).toEqual({});
    expect(parseNotes('{"landmark":{"role":"toolbar"},"heading":{"level":9},"image":{"alt":4}}')).toEqual({ image: { alt: '', decorative: false } });
  });
});

describe('output', () => {
  const notes = collectNotes(
    [
      box('Top | bar', 0, 0, 1440, 72, { notes: { landmark: { role: 'banner', label: '' } } }),
      box('Links', 0, 0, 400, 72, { notes: { landmark: { role: 'navigation', label: 'Primary' } } }),
      text('Orders & "returns"', 32, 100, { notes: { heading: { level: 1 } } }),
      text('Latest', 24, 200, { notes: { heading: { level: 3 } } }),
      text('Unconfirmed', 24, 300),
      text('Orders placed before noon leave the warehouse the same day.', 16, 340),
      fact('Courier', 0, 400, 300, 200, { picture: true, notes: { image: { alt: 'A courier at the door', decorative: false } } }),
      fact('Dots', 0, 700, 300, 200, { picture: true, notes: { image: { alt: '', decorative: true } } }),
    ],
    FRAME,
  );
  const sure = confirmed(notes);
  it('hands over only what was confirmed', () => {
    expect(countNotes(notes)).toBe(countNotes(sure) + 1);
    const md = notesToMarkdown('Orders', sure);
    expect(md).toContain('| Top \\| bar | Banner | - |');
    expect(md).toContain('- h1: Orders & "returns"\n  - h3: Latest');
    expect(md).toContain('| Dots | Decorative, empty alt |');
    expect(md).toContain('- Latest: Skips h2');
    expect(md).not.toContain('Unconfirmed');
  });
  it('writes HTML with escaped attributes', () => {
    const html = notesToHtml(sure);
    expect(html).toContain('<header>');
    expect(html).toContain('<nav aria-label="Primary">');
    expect(html).toContain('<h1>Orders &amp; &quot;returns&quot;</h1>');
    expect(html).toContain('<img alt="A courier at the door">');
    expect(html).toContain('<!-- Dots -->\n<img alt="">');
    expect(noteLabel(sure.landmarks[1])).toBe('Navigation: Primary');
  });
});

describe('labels on the canvas', () => {
  it('moves a label that would cover another one', () => {
    const size = { width: 60, height: 16 };
    const spots = labelSpots([
      { x: 0, y: 40, width: 200, height: 100, label: size },
      { x: 0, y: 40, width: 180, height: 60, label: size },
      { x: 300, y: 0, width: 80, height: 40, label: size },
    ]);
    expect(spots[0]).toEqual({ x: 0, y: 24 });
    expect(spots[1]).toEqual({ x: 0, y: 40 });
    expect(spots[2]).toEqual({ x: 300, y: -16 });
  });
});

import { describe, expect, it } from 'vitest';
import { CORNER_SAMPLES, POPULAR, STYLE_SAMPLES } from '../components/montroStarter';
import { MONTRO_CORNERS, MONTRO_STYLES, logoSvg, montroFileUrl, montroSvg, parseMontroIndex, parseMontroLogos, readDrawings, readLogoPaths, searchLogos, styleHasStroke } from './montro';
import { sanitizeSvg } from './svg';

const INDEX = {
  cats: [
    { id: 'files', title: 'Files', drawn: ['file', 'folder'], made: ['file-check'] },
    { id: 'local-letters', title: 'Letters by language', drawn: [], made: ['bold_ar'] },
    { id: 'empty', title: 'Empty', drawn: [], made: ['not a name', 7] },
  ],
};

describe('the index', () => {
  it('lists the categories and says which file holds an icon', () => {
    const index = parseMontroIndex(INDEX);
    expect(index.categories.map((c) => c.id)).toEqual(['files', 'local-letters']);
    expect(index.file.get('folder')).toBe('files');
    expect(index.file.get('file-check')).toBe('files.more');
    expect(index.file.get('bold_ar')).toBe('local-letters.more');
    expect(index.total).toBe(4);
  });
  it('says so when the answer is something else', () => {
    expect(() => parseMontroIndex('<html>')).toThrow('cannot read');
    expect(() => parseMontroIndex({ cats: [] })).toThrow('cannot read');
  });
  it('asks for a file by corners, style and category', () => {
    expect(montroFileUrl({ style: 'duotone', corners: 'sharp' }, 'files.more')).toBe('https://tanzir71.github.io/montro/lib/i/sharp/duotone/files.more.json');
  });
});

describe('drawings', () => {
  it('reads strokes and fills', () => {
    expect(readDrawings({ file: ['file', [['f', 0.18, 'M1 1h2v2z'], ['s', 1, 'M4 4l2-2']], 'rounded'] })).toEqual({
      file: [
        ['f', 0.18, 'M1 1h2v2z'],
        ['s', 1, 'M4 4l2-2'],
      ],
    });
  });
  it('leaves out anything that is not a plain path', () => {
    const bad = { a: ['a', [['s', 1, '"><script>']]], b: ['b', [['x', 1, 'M1 1']]], c: ['c', [['s', 2, 'M1 1']]], d: ['d', []], '../e': ['e', [['s', 1, 'M1 1']]] };
    expect(readDrawings(bad)).toEqual({});
  });
  it('draws a preview that follows the text colour, and a sized, coloured one for the canvas', () => {
    expect(montroSvg([['s', 1, 'M4 4l2-2']], { corners: 'rounded' })).toBe(
      '<svg xmlns="http://www.w3.org/2000/svg" width="1em" height="1em" viewBox="0 0 24 24" fill="none"><path d="M4 4l2-2" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    );
    const svg = montroSvg([['f', 0.18, 'M1 1h2v2z'], ['s', 1, 'M4 4l2-2']], { corners: 'sharp', stroke: 2, height: 32, color: '#FF0000' });
    expect(svg).toContain('width="32" height="32"');
    expect(svg).toContain('<path d="M1 1h2v2z" fill="#FF0000" opacity="0.18"/>');
    expect(svg).toContain('stroke="#FF0000" stroke-width="2" stroke-linejoin="miter"');
    expect(svg).not.toContain('linecap');
    expect(svg).not.toContain('currentColor');
  });
});

describe('the icons kept in the plugin', () => {
  it('have unique names and pass the sanitiser unchanged', () => {
    expect(new Set(POPULAR.map(([name]) => name)).size).toBe(POPULAR.length);
    for (const [, parts] of POPULAR) {
      const svg = montroSvg(parts, { corners: 'rounded' });
      expect(sanitizeSvg(svg)).toBe(svg);
    }
  });
  it('show every style and corner differently', () => {
    expect(new Set(MONTRO_STYLES.map((s) => JSON.stringify(STYLE_SAMPLES[s.value]))).size).toBe(5);
    expect(new Set(MONTRO_CORNERS.map((c) => JSON.stringify(CORNER_SAMPLES[c.value]))).size).toBe(3);
  });
  it('offer a stroke width only where there is a stroke', () => {
    for (const s of MONTRO_STYLES) if (!styleHasStroke(s.value)) expect(STYLE_SAMPLES[s.value].filter((p) => p[0] === 's').length).toBe(0);
  });
});

describe('logos', () => {
  const groups = parseMontroLogos({
    groups: { frontend: 'Frontend', backend: 'Backend', none: 'Nothing here' },
    logos: [
      { slug: 'react', title: 'React', groups: ['frontend', 'backend'], hex: '61dafb', license: null },
      { slug: 'spring_creators', title: 'Spring', groups: ['backend'], hex: 'nope', license: 'CC-BY-SA-4.0' },
      { slug: 'reactivex', title: 'ReactiveX', groups: ['backend'], hex: 'B7178C' },
      { slug: 'Bad slug', title: 'Bad', groups: ['backend'], hex: '000000' },
    ],
  });
  it('puts each logo in its first group, with its colour and licence', () => {
    expect(groups.map((g) => [g.title, g.logos.map((l) => l.slug)])).toEqual([
      ['Frontend', ['react']],
      ['Backend', ['spring_creators', 'reactivex']],
    ]);
    expect(groups[0].logos[0]).toEqual({ slug: 'react', title: 'React', hex: '#61DAFB', licence: '' });
    expect(groups[1].logos[0]).toMatchObject({ hex: '#000000', licence: 'CC-BY-SA-4.0' });
  });
  it('finds a logo by name, the exact one first', () => {
    expect(searchLogos(groups, 'react').map((l) => l.slug)).toEqual(['react', 'reactivex']);
    expect(searchLogos(groups, 'spring creators').map((l) => l.slug)).toEqual([]);
    expect(searchLogos(groups, ' ')).toEqual([]);
  });
  it('draws a logo in one colour', () => {
    expect(readLogoPaths({ react: 'M1 1h2z', bad: 'url(x)' })).toEqual({ react: 'M1 1h2z' });
    expect(logoSvg('M1 1h2z', { height: 24, color: '#61DAFB' })).toContain('<path d="M1 1h2z" fill="#61DAFB"/>');
  });
});

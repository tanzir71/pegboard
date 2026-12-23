import { describe, expect, it } from 'vitest';
import { checkMarkup } from '../testing/checkMarkup';
import { DEFAULT_CODE_OPTIONS, generateCode, type CodeOptions, type CodeTarget } from './codegen';
import { nodeStyle } from './css';
import { assetFolder, projectFiles } from './project';
import { imageType, placePictures, shortenDataUrls, type CodeAssets } from './pictures';
import { samplePage, samplePageArt } from './sample';
import { blankLayout, blankNode, blankText, type SnapNode } from './snapshot';
import { readSvg, singleColour, svgElement } from './svg';
import { declsToClasses } from './tailwind';
import { classCss } from './tailwindCss';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
const JPG = new Uint8Array([0xff, 0xd8, 0xff, 1]);
const big = `<svg width="24" height="24" viewBox="0 0 24 24">${'<path d="M1 1h2" fill="#ff0000"/>'.repeat(600)}</svg>`;
const assets: CodeAssets = {
  art: Object.keys(samplePageArt).map((id) => ({ id, name: 'Mark', svg: id === '3:3' ? big : samplePageArt[id].svg })),
  images: [{ key: 'file:desk', name: 'Photos / Studio desk', width: 1344, height: 480, bytes: JPG }],
  layer: null,
  failed: 0,
};

function zip(target: CodeTarget, over: Partial<CodeOptions> = {}) {
  const options = { ...DEFAULT_CODE_OPTIONS, ...over };
  const { pictures, files } = placePictures(assets, assetFolder(target));
  const out = projectFiles('Plans page', target, options, generateCode(samplePage(), target, options, pictures), files, ['Inter']);
  const text = (name: string) => String((out.filter((f) => f.name === name)[0] || { data: '' }).data);
  return { names: out.map((f) => f.name), text };
}

describe('pictures', () => {
  it('names files by their layer and type, and knows the type from the bytes', () => {
    expect(imageType(PNG).ext).toBe('png');
    expect(imageType(JPG).mime).toBe('image/jpeg');
    const { pictures, files } = placePictures(assets, 'assets/');
    expect(files.map((f) => f.name)).toEqual(['mark.svg', 'studio-desk.jpg']);
    expect(pictures.image['file:desk'].src).toBe('assets/studio-desk.jpg');
    expect(pictures.svgFile).toEqual({ '3:3': 'assets/mark.svg' });
    expect(Object.keys(pictures.svg)).toHaveLength(3);
  });
  it('writes them into the code when asked', () => {
    const { pictures } = placePictures(assets, null);
    expect(pictures.image['file:desk'].src).toBe('data:image/jpeg;base64,/9j/AQ==');
    expect(pictures.svgFile['3:3'].startsWith('data:image/svg+xml,%3Csvg%20width')).toBe(true);
    const short = shortenDataUrls(`<img src="data:image/png;base64,${'A'.repeat(500)}" alt="x">`);
    expect(short.length).toBeLessThan(100);
    expect(short).toMatch(/A…" alt="x">$/);
  });
});

describe('artwork', () => {
  it('finds the one colour, and leaves several alone', () => {
    const one = readSvg('<svg viewBox="0 0 8 8"><path fill="white" d="M0 0"/><mask id="m"><path fill="black"/></mask><path stroke="#FFF" d="M1 1"/></svg>');
    expect(one && singleColour(one)).toBe('#ffffff');
    const two = readSvg('<svg viewBox="0 0 8 8"><path fill="red"/><path fill="#00f"/></svg>');
    expect(two && singleColour(two)).toBe(null);
    expect(readSvg('not a picture')).toBe(null);
  });
  it('shows the layer at its own scale when the picture reaches past it', () => {
    const svg = '<svg width="18" height="18" viewBox="0 0 18 18"><path d="M1 1h16" stroke="#111111" stroke-width="2"/></svg>';
    const even = svgElement({ svg }, 16, 16).el.attrs;
    expect(even).toContainEqual(['viewBox', '1 1 16 16']);
    expect(even).toContainEqual(['overflow', 'visible']);
    expect(svgElement({ svg, dx: 0, dy: 2 }, 16, 16).el.attrs).toContainEqual(['viewBox', '0 2 16 16']);
  });
});

describe('the download', () => {
  it('is a page that opens as it is', () => {
    const plain = zip('html');
    expect(plain.names).toEqual(['index.html', 'plans-page.css', 'assets/mark.svg', 'assets/studio-desk.jpg', 'README.md']);
    expect(plain.text('index.html')).toContain('<link rel="stylesheet" href="plans-page.css">');
    expect(plain.text('index.html')).toContain('src="assets/studio-desk.jpg"');
    // The page starts at the edge of the window, as the frame does.
    expect(plain.text('index.html')).toContain('body { margin: 0; }');
    expect(checkMarkup(plain.text('index.html')).problems).toEqual([]);
    const utilities = zip('tailwind');
    expect(utilities.names).toEqual(['index.html', 'tokens.css', 'utilities.css', 'assets/mark.svg', 'assets/studio-desk.jpg', 'README.md']);
    expect(utilities.text('utilities.css')).toContain('.flex { display: flex; }');
    expect(utilities.text('utilities.css')).toContain('.max-w-\\[360px\\] { max-width: 360px; }');
  });
  it('is a small project for a component, with every import in it', () => {
    for (const target of ['react', 'vue', 'svelte'] as const) {
      for (const reactStyling of ['tailwind', 'module'] as const) {
        const { names, text } = zip(target, { reactStyling });
        expect(names).toContain('public/assets/studio-desk.jpg');
        const pkg = JSON.parse(text('package.json'));
        expect(text('index.html').indexOf('body { margin: 0; }') !== -1).toBe(reactStyling === 'module');
        expect(pkg.name).toBe('plans-page');
        const known = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });
        expect(known.indexOf('tailwindcss') !== -1).toBe(reactStyling === 'tailwind');
        for (const name of names.filter((n) => /\.(tsx?|vue|svelte)$/.test(n))) {
          const from = (text(name).match(/(?:from|import) '([^']+)'/g) || []).map((m) => m.replace(/^\w+ '|'$/g, ''));
          for (const path of from) {
            if (path[0] !== '.') expect(known.some((k) => path === k || path.indexOf(`${k}/`) === 0)).toBe(true);
            else expect(names.some((n) => n === `src/${path.slice(2)}` || n === `src/${path.slice(2)}.tsx`)).toBe(true);
          }
        }
        expect(names.some((n) => text('index.html').indexOf(`src="/${n}"`) !== -1)).toBe(true);
      }
    }
  });
});

describe('utilities as plain CSS', () => {
  const back = (classes: string[]) => classes.map((c) => classCss(c)).reduce((all: string[], d) => all.concat((d || []).map((x) => x.join(': '))), []);
  it('says the same as the declarations the classes came from', () => {
    expect(back(['w-[336px]', '-ml-2', 'px-1.5', 'size-8', 'rounded-lg', 'border-b', 'border-[#D8DDE3]', 'bg-[color:var(--a)]', 'text-xs', 'leading-4', 'tracking-[0.06em]', 'opacity-60', 'rotate-[-12deg]', 'grid-cols-3', '[grid-column:1_/_span_2]'])).toEqual([
      'width: 336px', 'margin-left: -0.5rem', 'padding-left: 0.375rem', 'padding-right: 0.375rem', 'width: 2rem', 'height: 2rem', 'border-radius: 0.5rem', 'border-bottom-width: 1px', 'border-color: #D8DDE3', 'background-color: var(--a)', 'font-size: 0.75rem', 'line-height: 1rem', 'letter-spacing: 0.06em', 'opacity: 0.6', 'transform: rotate(-12deg)', 'grid-template-columns: repeat(3, minmax(0, 1fr))', 'grid-column: 1 / span 2',
    ]);
    expect(classCss('nothing-we-write')).toBe(null);
  });
});

describe('layout that used to be left out', () => {
  const css = (node: SnapNode, parent: SnapNode | null) => nodeStyle(node, parent, { units: 'px', useVariables: false, pictures: true }).decls.map((d) => d.join(': '));
  const row = blankNode({ width: 400, height: 200, layout: { ...blankLayout(), mode: 'row', gap: -8 } });
  it('writes smallest and largest sizes', () => {
    const node = blankNode({ sizing: { horizontal: 'fill', vertical: 'hug' }, limits: { minWidth: 120, maxWidth: 480 } });
    expect(css(node, row)).toEqual(['flex: 1 1 0%', 'min-width: 120px', 'max-width: 480px']);
  });
  it('overlaps items for a negative gap', () => {
    const a = blankNode({ id: 'a', width: 24, height: 24 });
    const b = blankNode({ id: 'b', width: 24, height: 24 });
    const parent = { ...row, children: [a, b] };
    expect(css(a, parent).join()).not.toContain('margin-left');
    expect(css(b, parent)).toContain('margin-left: -8px');
  });
  it('holds a pinned layer to its own edge', () => {
    const plain = blankNode({ width: 300, height: 100 });
    const node = blankNode({ x: 260, y: 10, width: 24, height: 24, pin: { right: true } });
    expect(css(node, plain).slice(0, 3)).toEqual(['position: absolute', 'right: 16px', 'top: 10px']);
  });
  it('places grid children by cell and keeps uneven tracks', () => {
    const grid = blankNode({ sizing: { horizontal: 'fixed', vertical: 'hug' }, layout: { ...blankLayout(), mode: 'grid', columns: 2, columnTracks: ['120px', 'minmax(0, 1fr)'] } });
    expect(css(grid, null)).toContain('grid-template-columns: 120px minmax(0, 1fr)');
    expect(css(blankNode({ cell: { column: 1, row: 2, columnSpan: 2, rowSpan: 1 } }), grid)).toEqual(expect.arrayContaining(['grid-column: 1 / span 2', 'grid-row: 2 / span 1']));
  });
  it('puts an underline on the words that have one, not on the whole paragraph', () => {
    const base = blankText({ characters: 'Terms and more', decoration: 'underline' });
    const runs = [{ ...base, characters: 'Terms' }, { ...base, characters: ' and more', decoration: 'none' as const }];
    const out = generateCode({ root: blankNode({ name: 'Copy', kind: 'text', type: 'TEXT', text: { ...base, runs } }), count: 1, truncated: false }, 'html', DEFAULT_CODE_OPTIONS);
    expect(out.files[0].text).toBe('<p class="copy"><span class="text-part">Terms</span> and more</p>\n');
    expect(out.files[1].text.match(/text-decoration: [a-z]+/g)).toEqual(['text-decoration: underline']);
  });
  it('writes styled stretches of text as spans and lists as lists', () => {
    const base = blankText({ characters: 'One\nTwo', list: 'unordered' });
    const out = generateCode({ root: blankNode({ name: 'Copy', kind: 'text', type: 'TEXT', text: base }), count: 1, truncated: false }, 'html', DEFAULT_CODE_OPTIONS);
    expect(out.files[0].text).toBe('<ul class="copy">\n  <li>One</li>\n  <li>Two</li>\n</ul>\n');
  });
  it('writes a truncated text in Tailwind as one class', () => {
    expect(declsToClasses([['overflow', 'hidden'], ['text-overflow', 'ellipsis'], ['white-space', 'nowrap']])).toEqual(['truncate']);
  });
});

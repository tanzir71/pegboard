import { describe, expect, it } from 'vitest';
import { checkSvg, insideSafeZone, isSquare, linkTags, maskableLayout, normalizeHex, normalizePath, shortNameFor, webManifest, type FaviconOptions } from './favicon';

const opts = (o: Partial<FaviconOptions> = {}): FaviconOptions => ({ name: 'Pegboard Studio', shortName: '', themeColor: '#6a4366', backgroundColor: '#fff', path: '/', svg: true, ...o });

describe('linkTags', () => {
  it('writes the tags in the order browsers should read them', () => {
    expect(linkTags(opts())).toBe(
      [
        '<link rel="icon" href="/favicon.ico" sizes="32x32">',
        '<link rel="icon" href="/favicon.svg" type="image/svg+xml">',
        '<link rel="apple-touch-icon" href="/apple-touch-icon.png">',
        '<link rel="manifest" href="/site.webmanifest">',
        '<meta name="theme-color" content="#6A4366">',
      ].join('\n'),
    );
  });

  it('leaves the SVG tag out when there is no SVG', () => {
    const tags = linkTags(opts({ svg: false }));
    expect(tags).not.toContain('favicon.svg');
    expect(tags.split('\n')).toHaveLength(4);
  });

  it('uses the chosen path and escapes it', () => {
    const tags = linkTags(opts({ path: 'assets/icons', svg: false }));
    expect(tags).toContain('href="/assets/icons/favicon.ico"');
    expect(linkTags(opts({ path: '/a"b/' }))).toContain('href="/a&quot;b/favicon.ico"');
  });
});

describe('normalizePath', () => {
  it('always ends in a slash and starts at the site root', () => {
    expect(normalizePath('')).toBe('/');
    expect(normalizePath(' / ')).toBe('/');
    expect(normalizePath('assets')).toBe('/assets/');
    expect(normalizePath('/static/icons')).toBe('/static/icons/');
    expect(normalizePath('static\\icons\\')).toBe('/static/icons/');
  });
  it('keeps full URLs and relative paths as they are', () => {
    expect(normalizePath('https://cdn.example.com/icons')).toBe('https://cdn.example.com/icons/');
    expect(normalizePath('//cdn.example.com/i/')).toBe('//cdn.example.com/i/');
    expect(normalizePath('./icons')).toBe('./icons/');
  });
});

describe('webManifest', () => {
  it('lists the three icons with sizes and the maskable purpose', () => {
    const manifest = JSON.parse(webManifest(opts({ path: '/icons' })));
    expect(manifest).toEqual({
      name: 'Pegboard Studio',
      short_name: 'Pegboard Stu',
      icons: [
        { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
        { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
        { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      ],
      theme_color: '#6A4366',
      background_color: '#FFFFFF',
      display: 'standalone',
    });
  });

  it('uses the short name when one is given and a default name when none is', () => {
    expect(JSON.parse(webManifest(opts({ shortName: ' Peg ' }))).short_name).toBe('Peg');
    expect(JSON.parse(webManifest(opts({ name: '  ' }))).name).toBe('App');
    expect(shortNameFor('Ab', '')).toBe('Ab');
  });

  it('ends with a new line and is indented for reading', () => {
    const text = webManifest(opts());
    expect(text.endsWith('}\n')).toBe(true);
    expect(text).toContain('\n  "name": "Pegboard Studio",');
  });
});

describe('colours', () => {
  it('normalises hex input', () => {
    expect(normalizeHex('#fff', '#000000')).toBe('#FFFFFF');
    expect(normalizeHex('6a4366', '#000000')).toBe('#6A4366');
    expect(normalizeHex('#6a436680', '#000000')).toBe('#6A4366');
  });
  it('falls back when the text is not a colour', () => {
    expect(normalizeHex('plum', '#123456')).toBe('#123456');
    expect(normalizeHex('', '#123456')).toBe('#123456');
  });
});

describe('maskable icon', () => {
  it('insets the artwork by the padding on every side', () => {
    expect(maskableLayout(512, 20)).toEqual({ inset: 102, inner: 308 });
    expect(maskableLayout(512, 10)).toEqual({ inset: 51, inner: 410 });
    expect(maskableLayout(512, 0)).toEqual({ inset: 0, inner: 512 });
  });
  it('clamps padding that would leave no room', () => {
    expect(maskableLayout(512, 80)).toEqual({ inset: 230, inner: 52 });
    expect(maskableLayout(512, -5)).toEqual({ inset: 0, inner: 512 });
  });
  it('knows when square artwork fits the safe circle', () => {
    // The circle has a radius of 40% of the width. A square fits when half its diagonal is within that.
    expect(insideSafeZone(22)).toBe(true);
    expect(insideSafeZone(21.72)).toBe(true);
    expect(insideSafeZone(20)).toBe(false);
    expect(insideSafeZone(10)).toBe(false);
  });
});

describe('checkSvg', () => {
  const clean = '<svg width="64" height="64" viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg"><rect width="64" height="64" fill="#6A4366"/></svg>';
  it('accepts a small square vector', () => {
    expect(checkSvg(clean, 64, 64)).toEqual({ ok: true });
  });
  it('gives the reason when the SVG would make a poor icon', () => {
    expect(checkSvg(clean, 64, 48)).toEqual({ ok: false, reason: 'the layer is not square' });
    expect(checkSvg('<svg><image href="data:image/png;base64,AAAA"/></svg>', 64, 64)).toEqual({ ok: false, reason: 'the layer holds a bitmap, which an SVG icon would only wrap' });
    expect(checkSvg('<svg><foreignObject></foreignObject></svg>', 64, 64).ok).toBe(false);
    expect(checkSvg(`<svg>${'<path d="M0 0"/>'.repeat(7000)}</svg>`, 64, 64)).toEqual({ ok: false, reason: 'the SVG is larger than 100 KB' });
    expect(checkSvg('', 64, 64)).toEqual({ ok: false, reason: 'Figma did not return an SVG for this layer' });
  });
  it('treats half a pixel of difference as square', () => {
    expect(isSquare(64, 64.4)).toBe(true);
    expect(isSquare(64, 65)).toBe(false);
    expect(checkSvg(clean, 64, 64.4).ok).toBe(true);
  });
});

import { describe, expect, it } from 'vitest';
import { roundedRectPath, sanitizeSvg, stripMetadata, svgDataUri } from './svg';

const ICON = '<svg xmlns="http://www.w3.org/2000/svg" width="1em" height="1em" viewBox="0 0 24 24"><path fill="none" stroke="currentColor" stroke-width="2" d="M7 7h10v10M7 17L17 7"/></svg>';

describe('sanitizeSvg', () => {
  it('leaves a clean icon exactly as it was', () => {
    expect(sanitizeSvg(ICON)).toBe(ICON);
  });
  it('trims the prolog, doctype and comments', () => {
    const wrapped = `\uFEFF<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "x.dtd">\n<!-- made by a tool -->\n${ICON}\n`;
    expect(sanitizeSvg(wrapped)).toBe(ICON);
  });
  it('refuses text that is not an SVG document', () => {
    expect(sanitizeSvg('Bad request')).toBeNull();
    expect(sanitizeSvg('<html><body>404</body></html>')).toBeNull();
    expect(sanitizeSvg('<svg viewBox="0 0 1 1">')).toBeNull();
    expect(sanitizeSvg('<svgx></svgx>')).toBeNull();
    expect(sanitizeSvg('')).toBeNull();
  });
  it('removes scripts, styles and embedded documents', () => {
    const dirty =
      '<svg viewBox="0 0 2 2"><script>alert(1)</script><style>body{display:none}</style>' +
      '<foreignObject><iframe src="https://example.com"></iframe></foreignObject><script src="x.js"/><rect width="2" height="2"/></svg>';
    expect(sanitizeSvg(dirty)).toBe('<svg viewBox="0 0 2 2"><rect width="2" height="2"/></svg>');
  });
  it('removes event handlers in every quoting style', () => {
    const dirty = `<svg viewBox="0 0 2 2" onload="alert(1)"><rect onclick='x()' onmouseover=y() width="2" height="2"/></svg>`;
    expect(sanitizeSvg(dirty)).toBe('<svg viewBox="0 0 2 2"><rect width="2" height="2"/></svg>');
  });
  it('keeps references inside the document and drops the rest', () => {
    const svg =
      '<svg viewBox="0 0 2 2"><defs><linearGradient id="g"><stop stop-color="#f00"/></linearGradient><path id="p" d="M0 0h2"/></defs>' +
      '<use href="#p"/><use xlink:href="#p"/><image href="https://example.com/x.png"/><use xlink:href=\'data:image/svg+xml,x\'/><rect fill="url(#g)" width="2" height="2"/></svg>';
    const clean = sanitizeSvg(svg) as string;
    expect(clean).toContain('<use href="#p"/>');
    expect(clean).toContain('<use xlink:href="#p"/>');
    expect(clean).toContain('fill="url(#g)"');
    expect(clean).toContain('<image/>');
    expect(clean).not.toContain('example.com');
    expect(clean).not.toContain('data:');
  });
  it('turns links into groups and strips script URLs', () => {
    const clean = sanitizeSvg('<svg viewBox="0 0 2 2"><a href="javascript:alert(1)"><rect width="2" height="2"/></a><set attributeName="x" to="javascript:1"/></svg>');
    expect(clean).toBe('<svg viewBox="0 0 2 2"><g><rect width="2" height="2"/></g></svg>');
  });
});

describe('stripMetadata', () => {
  it('removes the licence block an avatar is generated with', () => {
    const svg = '<svg viewBox="0 0 100 100"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><rdf:RDF><dc:title>Shapes</dc:title></rdf:RDF></metadata><rect width="100" height="100"/></svg>';
    expect(stripMetadata(svg)).toBe('<svg viewBox="0 0 100 100"><rect width="100" height="100"/></svg>');
    expect(stripMetadata(ICON)).toBe(ICON);
  });
});

describe('svgDataUri', () => {
  it('escapes the characters that would end a URI early', () => {
    const uri = svgDataUri('<svg fill="#fff">é</svg>');
    expect(uri).toBe('data:image/svg+xml;charset=utf-8,%3Csvg%20fill%3D%22%23fff%22%3E%C3%A9%3C%2Fsvg%3E');
    expect(decodeURIComponent(uri.split(',')[1])).toBe('<svg fill="#fff">é</svg>');
  });
});

describe('roundedRectPath', () => {
  it('draws a plain rectangle without arcs', () => {
    expect(roundedRectPath(0, 0, 10, 20)).toBe('M0 0 h10 v20 h-10 v-20 Z');
  });
  it('draws each corner with its own radius', () => {
    expect(roundedRectPath(2, 4, 100, 50, [8, 8, 0, 0])).toBe('M10 4 h84 a8 8 0 0 1 8 8 v42 h-100 v-42 a8 8 0 0 1 8 -8 Z');
  });
  it('never lets a radius pass half the shorter side', () => {
    expect(roundedRectPath(0, 0, 20, 10, [99, 99, 99, 99])).toBe('M5 0 h10 a5 5 0 0 1 5 5 v0 a5 5 0 0 1 -5 5 h-10 a5 5 0 0 1 -5 -5 v0 a5 5 0 0 1 5 -5 Z');
  });
});

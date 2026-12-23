import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import {
  EMU_PER_PX,
  MAX_SLIDE_EMU,
  MIN_SLIDE_EMU,
  alphaAttr,
  buildPptx,
  fontSizeAttr,
  otherShapes,
  placeFrame,
  pptxFileName,
  pptxParts,
  pxToCentipoints,
  pxToEmu,
  rotationAttr,
  slideFont,
  slideSize,
  slideXml,
  splitParagraphs,
  textBoxXml,
  xmlEscape,
  type Deck,
  type DeckSlide,
} from './pptx';
import type { TextBox, TextRun } from './types';

// ---- A small strict XML reader for the tests: it throws on anything that is not well formed. ----

interface El {
  name: string;
  attrs: Record<string, string>;
  children: El[];
  text: string;
}

const ENTITY = /&(amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);/g;

function checkText(raw: string, where: string): string {
  if (raw.indexOf('<') !== -1) throw new Error(`Raw < in ${where}`);
  if (raw.replace(ENTITY, '').indexOf('&') !== -1) throw new Error(`Raw & in ${where}`);
  return raw.replace(ENTITY, (_m, e: string) => ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" })[e] ?? String.fromCodePoint(e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)));
}

function parseXml(xml: string): El {
  let src = xml;
  const decl = /^<\?xml [^?]*\?>\s*/.exec(src);
  if (decl) src = src.slice(decl[0].length);
  const root: El = { name: '#root', attrs: {}, children: [], text: '' };
  const stack: El[] = [root];
  const tag = /<(\/?)([A-Za-z_][\w.:-]*)((?:\s+[A-Za-z_][\w.:-]*="[^"<]*")*)\s*(\/?)>/y;
  let i = 0;
  while (i < src.length) {
    const top = stack[stack.length - 1];
    if (src[i] !== '<') {
      const next = src.indexOf('<', i);
      const end = next === -1 ? src.length : next;
      top.text += checkText(src.slice(i, end), `text of <${top.name}>`);
      i = end;
      continue;
    }
    tag.lastIndex = i;
    const m = tag.exec(src);
    if (!m) throw new Error(`Bad tag at ${i}: ${src.slice(i, i + 60)}`);
    i = tag.lastIndex;
    const [, closing, name, attrText, selfClosing] = m;
    if (closing) {
      if (top.name !== name) throw new Error(`</${name}> closes <${top.name}>`);
      stack.pop();
      continue;
    }
    const el: El = { name, attrs: {}, children: [], text: '' };
    const attr = /([A-Za-z_][\w.:-]*)="([^"<]*)"/g;
    let a: RegExpExecArray | null;
    while ((a = attr.exec(attrText))) {
      if (a[1] in el.attrs) throw new Error(`Attribute ${a[1]} twice on <${name}>`);
      el.attrs[a[1]] = checkText(a[2], `attribute ${a[1]}`);
    }
    top.children.push(el);
    if (!selfClosing) stack.push(el);
  }
  if (stack.length !== 1) throw new Error(`<${stack[stack.length - 1].name}> is never closed`);
  if (root.children.length !== 1) throw new Error('Expected one root element');
  if (root.text.trim() !== '') throw new Error('Text outside the root element');
  return root.children[0];
}

const all = (el: El, name: string): El[] => el.children.reduce<El[]>((out, c) => out.concat(c.name === name ? [c] : [], all(c, name)), []);
const first = (el: El, name: string): El => {
  const hit = all(el, name)[0];
  if (!hit) throw new Error(`No <${name}> in <${el.name}>`);
  return hit;
};

// ---- Fixtures ----

const run = (text: string, o: Partial<TextRun> = {}): TextRun => ({
  text,
  family: 'Inter',
  style: 'Regular',
  size: 24,
  color: '12181F',
  alpha: 1,
  letterSpacing: 0,
  lineHeight: null,
  underline: false,
  strike: false,
  list: 'none',
  indent: 0,
  ...o,
});

const box = (o: Partial<TextBox> = {}): TextBox => ({
  name: 'Title',
  x: 96,
  y: 120,
  width: 800,
  height: 64,
  rotation: 0,
  align: 'left',
  valign: 'top',
  wrap: true,
  paragraphSpacing: 0,
  runs: [run('Hello')],
  ...o,
});

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const slide = (o: Partial<DeckSlide> = {}): DeckSlide => ({ name: '01 Cover', width: 1920, height: 1080, image: PNG, texts: [], ...o });
const deck = (o: Partial<Deck> = {}): Deck => ({ title: 'Q3 review', author: 'Ada', slides: [slide(), slide({ name: '02 Problem' })], created: '2026-12-23T10:00:00.000Z', ...o });

describe('unit conversion', () => {
  it('turns px into EMU at 96 dpi', () => {
    expect(EMU_PER_PX).toBe(9525);
    expect(pxToEmu(1920)).toBe(18288000);
    expect(pxToEmu(1080)).toBe(10287000);
    expect(pxToEmu(0.5)).toBe(4763);
  });

  it('turns px into hundredths of a point', () => {
    expect(pxToCentipoints(24)).toBe(1800);
    expect(pxToCentipoints(16)).toBe(1200);
    expect(pxToCentipoints(13)).toBe(975);
    expect(pxToCentipoints(-0.8)).toBe(-60);
  });

  it('keeps font sizes inside what PowerPoint accepts', () => {
    expect(fontSizeAttr(24)).toBe(1800);
    expect(fontSizeAttr(0.5)).toBe(100);
    expect(fontSizeAttr(9000)).toBe(400000);
    expect(fontSizeAttr(24, EMU_PER_PX / 2)).toBe(900);
  });

  it('turns clockwise degrees into 60000ths', () => {
    expect(rotationAttr(0)).toBe(0);
    expect(rotationAttr(90)).toBe(5400000);
    expect(rotationAttr(-90)).toBe(16200000);
    expect(rotationAttr(360)).toBe(0);
    expect(rotationAttr(12.5)).toBe(750000);
  });

  it('turns opacity into thousandths of a percent', () => {
    expect(alphaAttr(1)).toBe(100000);
    expect(alphaAttr(0.5)).toBe(50000);
    expect(alphaAttr(-1)).toBe(0);
    expect(alphaAttr(3)).toBe(100000);
  });
});

describe('slide size', () => {
  it('follows the first frame at 9525 EMU a px', () => {
    expect(slideSize(1920, 1080)).toEqual({ cx: 18288000, cy: 10287000, emuPerPx: 9525 });
    expect(slideSize(1080, 1350)).toEqual({ cx: 10287000, cy: 12858750, emuPerPx: 9525 });
  });

  it('scales a very large frame down to the 56 inch limit and keeps its shape', () => {
    const size = slideSize(8000, 4500);
    expect(size.cx).toBe(MAX_SLIDE_EMU);
    expect(size.cx / size.cy).toBeCloseTo(8000 / 4500, 4);
    expect(size.emuPerPx).toBeCloseTo(6400.8, 4);
  });

  it('scales a tiny frame up to the 1 inch limit', () => {
    const size = slideSize(48, 48);
    expect(size.cx).toBe(MIN_SLIDE_EMU);
    expect(size.cy).toBe(MIN_SLIDE_EMU);
  });

  it('fits a frame of another shape inside the slide and centres it', () => {
    const size = slideSize(1920, 1080);
    expect(placeFrame(size, 1920, 1080)).toEqual({ x: 0, y: 0, cx: 18288000, cy: 10287000, emuPerPx: 9525 });
    const portrait = placeFrame(size, 1080, 1920);
    expect(portrait.cy).toBe(10287000);
    expect(portrait.cx).toBe(5786438);
    expect(portrait.x).toBe(6250781);
    expect(portrait.y).toBe(0);
    expect(portrait.emuPerPx).toBeCloseTo(5357.8125, 4);
  });
});

describe('otherShapes', () => {
  it('counts frames whose shape differs from the first', () => {
    expect(otherShapes([{ width: 1920, height: 1080 }, { width: 1280, height: 720 }, { width: 1080, height: 1080 }, { width: 1920, height: 1200 }])).toBe(2);
    expect(otherShapes([{ width: 1920, height: 1080 }, { width: 1921, height: 1080 }])).toBe(0);
    expect(otherShapes([])).toBe(0);
  });
});

describe('fonts and text', () => {
  it('maps Figma styles to a typeface plus bold and italic', () => {
    expect(slideFont('Inter', 'Regular')).toEqual({ typeface: 'Inter', bold: false, italic: false });
    expect(slideFont('Inter', 'Bold')).toEqual({ typeface: 'Inter', bold: true, italic: false });
    expect(slideFont('Inter', 'Bold Italic')).toEqual({ typeface: 'Inter', bold: true, italic: true });
    expect(slideFont('Inter', 'Italic')).toEqual({ typeface: 'Inter', bold: false, italic: true });
    expect(slideFont('Inter', 'SemiBold')).toEqual({ typeface: 'Inter SemiBold', bold: false, italic: false });
    expect(slideFont('Inter', 'Extra Light Italic')).toEqual({ typeface: 'Inter Extra Light', bold: false, italic: true });
    expect(slideFont('Geist', 'Black')).toEqual({ typeface: 'Geist Black', bold: false, italic: false });
  });

  it('escapes XML and drops control characters', () => {
    expect(xmlEscape('R&D <b> "x" > y')).toBe('R&amp;D &lt;b&gt; &quot;x&quot; &gt; y');
    expect(xmlEscape('a\u0000b\u0007c\td\ne')).toBe('abc\td\ne');
  });

  it('splits runs into paragraphs at new lines', () => {
    const bold = run('world\nSecond ', { style: 'Bold' });
    const paragraphs = splitParagraphs([run('Hello '), bold, run('line\n\nLast')]);
    expect(paragraphs.map((p) => p.items.map((i) => (i.kind === 'text' ? i.text : '<br>')))).toEqual([['Hello ', 'world'], ['Second ', 'line'], [], ['Last']]);
    expect(paragraphs[0].style.style).toBe('Regular');
    expect(paragraphs[1].style.style).toBe('Bold');
    expect(paragraphs[1].items[0].style.style).toBe('Bold');
    expect(paragraphs[1].items[1].style.style).toBe('Regular');
  });

  it('keeps a line separator inside its paragraph as a break', () => {
    const paragraphs = splitParagraphs([run('One\u2028Two\r\nThree')]);
    expect(paragraphs.map((p) => p.items.map((i) => (i.kind === 'text' ? i.text : '<br>')))).toEqual([['One', '<br>', 'Two'], ['Three']]);
  });

  it('returns nothing for no runs', () => {
    expect(splitParagraphs([])).toEqual([]);
  });
});

describe('textBoxXml', () => {
  const place = placeFrame(slideSize(1920, 1080), 1920, 1080);

  it('places the box in EMU with no insets', () => {
    const el = parseXml(textBoxXml(box(), place, 3));
    expect(el.name).toBe('p:sp');
    expect(first(el, 'p:cNvPr').attrs).toEqual({ id: '3', name: 'Title' });
    expect(first(el, 'p:cNvSpPr').attrs.txBox).toBe('1');
    expect(first(el, 'a:off').attrs).toEqual({ x: '914400', y: '1143000' });
    expect(first(el, 'a:ext').attrs).toEqual({ cx: '7620000', cy: '609600' });
    expect(first(el, 'a:xfrm').attrs.rot).toBeUndefined();
    expect(first(el, 'a:bodyPr').attrs).toEqual({ wrap: 'square', lIns: '0', tIns: '0', rIns: '0', bIns: '0', rtlCol: '0', anchor: 't' });
    expect(first(el, 'a:bodyPr').children.map((c) => c.name)).toEqual(['a:noAutofit']);
  });

  it('writes family, size, colour, weight and alignment', () => {
    const styled = box({
      align: 'center',
      valign: 'middle',
      runs: [run('Launch ', { style: 'Bold', size: 48, color: '6a4366' }), run('today', { style: 'Medium Italic', size: 48, color: 'FF0000', alpha: 0.5, underline: true, letterSpacing: -0.96, lineHeight: 56 })],
    });
    const el = parseXml(textBoxXml(styled, place, 4));
    expect(first(el, 'a:bodyPr').attrs.anchor).toBe('ctr');
    expect(first(el, 'a:pPr').attrs.algn).toBe('ctr');
    const runs = all(el, 'a:r');
    expect(runs.map((r) => first(r, 'a:t').text)).toEqual(['Launch ', 'today']);
    expect(first(runs[0], 'a:rPr').attrs).toEqual({ sz: '3600', b: '1', i: '0', dirty: '0' });
    expect(first(runs[0], 'a:srgbClr').attrs.val).toBe('6A4366');
    expect(first(runs[0], 'a:srgbClr').children).toEqual([]);
    expect(first(runs[0], 'a:latin').attrs.typeface).toBe('Inter');
    expect(first(runs[1], 'a:rPr').attrs).toEqual({ sz: '3600', b: '0', i: '1', u: 'sng', spc: '-72', dirty: '0' });
    expect(first(runs[1], 'a:latin').attrs.typeface).toBe('Inter Medium');
    expect(first(runs[1], 'a:alpha').attrs.val).toBe('50000');
    // Children of rPr must come in schema order: fill first, then the fonts.
    expect(first(runs[1], 'a:rPr').children.map((c) => c.name)).toEqual(['a:solidFill', 'a:latin', 'a:ea', 'a:cs']);
  });

  it('writes line height and paragraph spacing in points', () => {
    const spaced = box({ paragraphSpacing: 12, runs: [run('One\nTwo', { size: 20, lineHeight: 28 })] });
    const el = parseXml(textBoxXml(spaced, place, 3));
    const paragraphs = all(el, 'a:p');
    expect(paragraphs).toHaveLength(2);
    expect(first(first(paragraphs[0], 'a:lnSpc'), 'a:spcPts').attrs.val).toBe('2100');
    expect(first(first(paragraphs[0], 'a:spcAft'), 'a:spcPts').attrs.val).toBe('900');
    expect(first(paragraphs[0], 'a:pPr').children.map((c) => c.name)).toEqual(['a:lnSpc', 'a:spcBef', 'a:spcAft', 'a:buNone']);
  });

  it('writes bullets and numbers with a hanging indent', () => {
    const list = box({ runs: [run('First\n', { size: 20, list: 'bullet', indent: 1 }), run('Nested\n', { size: 20, list: 'bullet', indent: 2 }), run('Step', { size: 20, list: 'number', indent: 1 })] });
    const paragraphs = all(parseXml(textBoxXml(list, place, 3)), 'a:p');
    expect(paragraphs).toHaveLength(3);
    // 20 px text hangs by 30 px: 285750 EMU.
    expect(first(paragraphs[0], 'a:pPr').attrs).toEqual({ marL: '285750', indent: '-285750', algn: 'l' });
    expect(first(paragraphs[0], 'a:buChar').attrs.char).toBe('\u2022');
    expect(first(paragraphs[1], 'a:pPr').attrs.marL).toBe('571500');
    expect(first(paragraphs[2], 'a:buAutoNum').attrs.type).toBe('arabicPeriod');
    expect(first(paragraphs[2], 'a:pPr').children.map((c) => c.name)).toEqual(['a:spcBef', 'a:spcAft', 'a:buFontTx', 'a:buAutoNum']);
    expect(first(parseXml(textBoxXml(box(), place, 3)), 'a:pPr').attrs).toEqual({ marL: '0', indent: '0', algn: 'l' });
  });

  it('leaves line spacing out when Figma uses the font default', () => {
    const el = parseXml(textBoxXml(box(), place, 3));
    expect(all(el, 'a:lnSpc')).toEqual([]);
  });

  it('gives an empty line the size of its paragraph', () => {
    const el = parseXml(textBoxXml(box({ runs: [run('A\n\nB', { size: 32 })] }), place, 3));
    const paragraphs = all(el, 'a:p');
    expect(paragraphs).toHaveLength(3);
    expect(all(paragraphs[1], 'a:r')).toEqual([]);
    expect(first(paragraphs[1], 'a:endParaRPr').attrs.sz).toBe('2400');
  });

  it('rotates, and does not wrap auto-width text', () => {
    const el = parseXml(textBoxXml(box({ rotation: 90, wrap: false, align: 'right', valign: 'bottom' }), place, 3));
    expect(first(el, 'a:xfrm').attrs.rot).toBe('5400000');
    expect(first(el, 'a:bodyPr').attrs.wrap).toBe('none');
    expect(first(el, 'a:bodyPr').attrs.anchor).toBe('b');
    expect(first(el, 'a:bodyPr').children.map((c) => c.name)).toEqual(['a:spAutoFit']);
    expect(first(el, 'a:pPr').attrs.algn).toBe('r');
  });

  it('scales and offsets with the frame placement', () => {
    const portrait = placeFrame(slideSize(1920, 1080), 1080, 1920);
    const el = parseXml(textBoxXml(box({ x: 100, y: 200, width: 400, height: 80, runs: [run('Hi', { size: 32 })] }), portrait, 3));
    expect(first(el, 'a:off').attrs).toEqual({ x: String(6250781 + Math.round(100 * portrait.emuPerPx)), y: String(Math.round(200 * portrait.emuPerPx)) });
    expect(first(el, 'a:ext').attrs).toEqual({ cx: '2143125', cy: '428625' });
    // 32 px on a frame drawn at 5357.8125 EMU a px is 13.5 pt.
    expect(first(el, 'a:rPr').attrs.sz).toBe('1350');
  });

  it('escapes text and names', () => {
    const el = parseXml(textBoxXml(box({ name: 'A & "B"', runs: [run('1 < 2 & 3 > 2')] }), place, 3));
    expect(first(el, 'p:cNvPr').attrs.name).toBe('A & "B"');
    expect(first(el, 'a:t').text).toBe('1 < 2 & 3 > 2');
  });

  it('falls back to black for a colour that is not hex', () => {
    const el = parseXml(textBoxXml(box({ runs: [run('x', { color: 'nope' })] }), place, 3));
    expect(first(el, 'a:srgbClr').attrs.val).toBe('000000');
  });
});

describe('slideXml', () => {
  it('draws the picture across the frame placement and stacks text boxes on top with unique ids', () => {
    const size = slideSize(1920, 1080);
    const el = parseXml(slideXml(slide({ texts: [box(), box({ name: 'Body' })] }), size, 'rId2'));
    expect(el.name).toBe('p:sld');
    expect(first(el, 'p:cSld').attrs.name).toBe('01 Cover');
    const tree = first(el, 'p:spTree');
    expect(tree.children.map((c) => c.name)).toEqual(['p:nvGrpSpPr', 'p:grpSpPr', 'p:pic', 'p:sp', 'p:sp']);
    const pic = first(tree, 'p:pic');
    expect(pic.children.map((c) => c.name)).toEqual(['p:nvPicPr', 'p:blipFill', 'p:spPr']);
    expect(first(pic, 'a:blip').attrs['r:embed']).toBe('rId2');
    expect(first(pic, 'a:off').attrs).toEqual({ x: '0', y: '0' });
    expect(first(pic, 'a:ext').attrs).toEqual({ cx: '18288000', cy: '10287000' });
    const ids = all(tree, 'p:cNvPr').map((c) => c.attrs.id);
    expect(ids).toEqual(['1', '2', '3', '4']);
    expect(el.children.map((c) => c.name)).toEqual(['p:cSld', 'p:clrMapOvr']);
  });
});

describe('the package', () => {
  const parts = pptxParts(deck({ slides: [slide({ texts: [box()] }), slide({ name: '02 Problem & fix' }), slide({ name: '03', width: 1080, height: 1920 })] }));
  const byPath = new Map(parts.map((p) => [p.path, p.data]));
  const xmlOf = (path: string): El => {
    const data = byPath.get(path);
    if (typeof data !== 'string') throw new Error(`${path} is not an XML part`);
    return parseXml(data);
  };

  it('starts with the content types and holds every part once', () => {
    expect(parts[0].path).toBe('[Content_Types].xml');
    expect(parts.map((p) => p.path).sort()).toEqual(
      [
        '[Content_Types].xml',
        '_rels/.rels',
        'docProps/app.xml',
        'docProps/core.xml',
        'ppt/_rels/presentation.xml.rels',
        'ppt/media/image1.png',
        'ppt/media/image2.png',
        'ppt/media/image3.png',
        'ppt/presentation.xml',
        'ppt/slideLayouts/_rels/slideLayout1.xml.rels',
        'ppt/slideLayouts/slideLayout1.xml',
        'ppt/slideMasters/_rels/slideMaster1.xml.rels',
        'ppt/slideMasters/slideMaster1.xml',
        'ppt/slides/_rels/slide1.xml.rels',
        'ppt/slides/_rels/slide2.xml.rels',
        'ppt/slides/_rels/slide3.xml.rels',
        'ppt/slides/slide1.xml',
        'ppt/slides/slide2.xml',
        'ppt/slides/slide3.xml',
        'ppt/theme/theme1.xml',
      ].sort(),
    );
    expect(new Set(parts.map((p) => p.path)).size).toBe(parts.length);
  });

  it('has only well-formed XML parts that start with a declaration', () => {
    for (const part of parts) {
      if (typeof part.data !== 'string') continue;
      expect(part.data.startsWith('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>')).toBe(true);
      expect(() => parseXml(part.data as string)).not.toThrow();
    }
  });

  it('gives every part a content type', () => {
    const types = xmlOf('[Content_Types].xml');
    const defaults = new Map(all(types, 'Default').map((d) => [d.attrs.Extension, d.attrs.ContentType]));
    const overrides = new Map(all(types, 'Override').map((o) => [o.attrs.PartName, o.attrs.ContentType]));
    expect(defaults.get('png')).toBe('image/png');
    expect(defaults.get('rels')).toBe('application/vnd.openxmlformats-package.relationships+xml');
    expect(overrides.get('/ppt/presentation.xml')).toBe('application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml');
    expect(overrides.get('/ppt/slides/slide3.xml')).toBe('application/vnd.openxmlformats-officedocument.presentationml.slide+xml');
    for (const part of parts) {
      if (part.path === '[Content_Types].xml') continue;
      const ext = part.path.slice(part.path.lastIndexOf('.') + 1);
      const covered = overrides.has(`/${part.path}`) || (ext !== 'xml' && defaults.has(ext));
      expect(covered, part.path).toBe(true);
    }
    for (const name of overrides.keys()) expect(byPath.has(name.slice(1)), name).toBe(true);
  });

  it('has relationships that all point at parts in the package', () => {
    const resolve = (relsPath: string, target: string): string => {
      // "ppt/slides/_rels/slide1.xml.rels" describes "ppt/slides/slide1.xml"; targets are relative to its folder.
      const base = relsPath.replace(/_rels\/[^/]*$/, '').split('/').filter(Boolean);
      for (const seg of target.split('/')) {
        if (seg === '..') base.pop();
        else base.push(seg);
      }
      return base.join('/');
    };
    let checked = 0;
    for (const part of parts) {
      if (!part.path.endsWith('.rels')) continue;
      const rels = all(xmlOf(part.path), 'Relationship');
      expect(new Set(rels.map((r) => r.attrs.Id)).size).toBe(rels.length);
      for (const rel of rels) {
        expect(byPath.has(resolve(part.path, rel.attrs.Target)), `${part.path} -> ${rel.attrs.Target}`).toBe(true);
        checked++;
      }
    }
    expect(checked).toBe(3 + 5 + 2 + 1 + 3 * 2);
  });

  it('lists slides in order and sizes the deck from the first frame', () => {
    const pres = xmlOf('ppt/presentation.xml');
    expect(pres.children.map((c) => c.name)).toEqual(['p:sldMasterIdLst', 'p:sldIdLst', 'p:sldSz', 'p:notesSz']);
    expect(first(pres, 'p:sldSz').attrs).toEqual({ cx: '18288000', cy: '10287000' });
    const ids = all(pres, 'p:sldId');
    expect(ids.map((s) => s.attrs.id)).toEqual(['256', '257', '258']);
    const rels = new Map(all(xmlOf('ppt/_rels/presentation.xml.rels'), 'Relationship').map((r) => [r.attrs.Id, r.attrs.Target]));
    expect(ids.map((s) => rels.get(s.attrs['r:id']))).toEqual(['slides/slide1.xml', 'slides/slide2.xml', 'slides/slide3.xml']);
    expect(rels.get(first(pres, 'p:sldMasterId').attrs['r:id'])).toBe('slideMasters/slideMaster1.xml');
  });

  it('links each slide to the layout and to its own picture', () => {
    const rels = all(xmlOf('ppt/slides/_rels/slide2.xml.rels'), 'Relationship');
    expect(rels.map((r) => [r.attrs.Id, r.attrs.Type.split('/').pop(), r.attrs.Target])).toEqual([
      ['rId1', 'slideLayout', '../slideLayouts/slideLayout1.xml'],
      ['rId2', 'image', '../media/image2.png'],
    ]);
    expect(first(xmlOf('ppt/slides/slide2.xml'), 'a:blip').attrs['r:embed']).toBe('rId2');
    expect(first(xmlOf('ppt/slides/slide2.xml'), 'p:cSld').attrs.name).toBe('02 Problem & fix');
  });

  it('fits a frame of another shape on its slide', () => {
    const pic = first(xmlOf('ppt/slides/slide3.xml'), 'p:pic');
    expect(first(pic, 'a:off').attrs).toEqual({ x: '6250781', y: '0' });
    expect(first(pic, 'a:ext').attrs).toEqual({ cx: '5786438', cy: '10287000' });
  });

  it('has a master with a layout list, a blank layout and a complete theme', () => {
    const master = xmlOf('ppt/slideMasters/slideMaster1.xml');
    expect(master.children.map((c) => c.name)).toEqual(['p:cSld', 'p:clrMap', 'p:sldLayoutIdLst', 'p:txStyles']);
    const masterId = Number(first(xmlOf('ppt/presentation.xml'), 'p:sldMasterId').attrs.id);
    const layoutId = Number(first(master, 'p:sldLayoutId').attrs.id);
    expect(masterId).toBeGreaterThanOrEqual(2147483648);
    expect(layoutId).toBeGreaterThan(masterId);
    expect(xmlOf('ppt/slideLayouts/slideLayout1.xml').attrs.type).toBe('blank');
    const theme = xmlOf('ppt/theme/theme1.xml');
    expect(first(theme, 'a:clrScheme').children.map((c) => c.name)).toEqual(['a:dk1', 'a:lt1', 'a:dk2', 'a:lt2', 'a:accent1', 'a:accent2', 'a:accent3', 'a:accent4', 'a:accent5', 'a:accent6', 'a:hlink', 'a:folHlink']);
    expect(first(theme, 'a:fillStyleLst').children).toHaveLength(3);
    expect(first(theme, 'a:lnStyleLst').children).toHaveLength(3);
    expect(first(theme, 'a:effectStyleLst').children).toHaveLength(3);
    expect(first(theme, 'a:bgFillStyleLst').children).toHaveLength(3);
  });

  it('writes the title, author and slide count into the properties', () => {
    const core = xmlOf('docProps/core.xml');
    expect(first(core, 'dc:title').text).toBe('Q3 review');
    expect(first(core, 'dc:creator').text).toBe('Ada');
    expect(first(core, 'dcterms:created').text).toBe('2026-12-23T10:00:00Z');
    expect(first(xmlOf('docProps/app.xml'), 'Slides').text).toBe('3');
  });

  it('refuses an empty deck', () => {
    expect(() => pptxParts(deck({ slides: [] }))).toThrow('A deck needs at least one slide.');
  });
});

describe('buildPptx', () => {
  it('zips the parts, with the content types first and the pictures untouched', () => {
    const file = buildPptx(deck());
    // A zip starts with a local file header: PK 03 04.
    expect(Array.from(file.subarray(0, 4))).toEqual([0x50, 0x4b, 0x03, 0x04]);
    const files = unzipSync(file);
    expect(Object.keys(files)[0]).toBe('[Content_Types].xml');
    expect(Object.keys(files)).toHaveLength(17);
    expect(Array.from(files['ppt/media/image2.png'])).toEqual(Array.from(PNG));
    expect(strFromU8(files['ppt/slides/slide1.xml'])).toContain('<p:cSld name="01 Cover">');
    expect(() => parseXml(strFromU8(files['ppt/presentation.xml']))).not.toThrow();
  });

  it('names the file after the title or the first frame', () => {
    expect(pptxFileName('Q3 review', '01 Cover')).toBe('Q3 review.pptx');
    expect(pptxFileName('', '01 Cover')).toBe('01 Cover.pptx');
    expect(pptxFileName('', '')).toBe('slides.pptx');
  });
});

describe('the test XML reader', () => {
  it('rejects XML that is not well formed', () => {
    expect(() => parseXml('<a><b></a></b>')).toThrow();
    expect(() => parseXml('<a>R&D</a>')).toThrow();
    expect(() => parseXml('<a x="1" x="2"/>')).toThrow();
    expect(() => parseXml('<a><b/>')).toThrow();
    expect(parseXml('<a x="1 &amp; 2"><b/>t</a>').attrs.x).toBe('1 & 2');
  });
});

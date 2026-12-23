import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { everyItem, fontsOf, mediaKey, mediaOf, scaleSlide, textOf, titleOf, type Item } from './deck';
import { buildPptx } from './pptx';
import { readPptx, type OpenDeck } from './pptxread';
import { child, parseXml } from './xml';

const NS = 'xmlns:a="a" xmlns:p="p" xmlns:r="r"';
const TYPE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const E = 9525;

const rels = (list: Array<[string, string, string, boolean?]>): string => `<Relationships>${list.map(([id, type, target, out]) => `<Relationship Id="${id}" Type="${TYPE}${type}" Target="${target}"${out ? ' TargetMode="External"' : ''}/>`).join('')}</Relationships>`;
const xfrm = (x: number, y: number, w: number, h: number, more = ''): string => `<a:xfrm${more}><a:off x="${x * E}" y="${y * E}"/><a:ext cx="${w * E}" cy="${h * E}"/></a:xfrm>`;
const geom = (prst: string, guides = ''): string => `<a:prstGeom prst="${prst}"><a:avLst>${guides}</a:avLst></a:prstGeom>`;
const sp = (name: string, spPr: string, rest = '', nvPr = '<p:nvPr/>'): string => `<p:sp><p:nvSpPr><p:cNvPr id="2" name="${name}"/><p:cNvSpPr/>${nvPr}</p:nvSpPr><p:spPr>${spPr}</p:spPr>${rest}</p:sp>`;
const words = (text: string, rPr = '', pPr = '', body = '<a:bodyPr/>'): string => `<p:txBody>${body}<a:p>${pPr}<a:r><a:rPr${rPr.startsWith('<') ? `>${rPr}</a:rPr>` : `${rPr}/>`}<a:t>${text}</a:t></a:r></a:p></p:txBody>`;
const ph = (type: string, idx = ''): string => `<p:nvPr><p:ph${type ? ` type="${type}"` : ''}${idx ? ` idx="${idx}"` : ''}/></p:nvPr>`;

const THEME = `<a:theme ${NS}><a:themeElements>
  <a:clrScheme name="t"><a:dk1><a:sysClr val="windowText" lastClr="111111"/></a:dk1><a:lt1><a:srgbClr val="FEFEFE"/></a:lt1><a:dk2><a:srgbClr val="222244"/></a:dk2><a:lt2><a:srgbClr val="EEEEDD"/></a:lt2><a:accent1><a:srgbClr val="804020"/></a:accent1></a:clrScheme>
  <a:fontScheme name="t"><a:majorFont><a:latin typeface="Georgia"/></a:majorFont><a:minorFont><a:latin typeface="Verdana"/></a:minorFont></a:fontScheme>
  <a:fmtScheme name="t"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:gradFill><a:gsLst><a:gs pos="0"><a:schemeClr val="phClr"/></a:gs><a:gs pos="100000"><a:srgbClr val="FFFFFF"/></a:gs></a:gsLst><a:lin ang="5400000"/></a:gradFill></a:fillStyleLst><a:lnStyleLst><a:ln w="19050"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst><a:effectStyleLst/><a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme>
</a:themeElements></a:theme>`;

const MASTER = `<p:sldMaster ${NS}><p:cSld><p:bg><p:bgRef idx="1001"><a:schemeClr val="bg2"/></p:bgRef></p:bg><p:spTree>
  ${sp('Title', xfrm(10, 20, 300, 40), '<p:txBody><a:bodyPr anchor="b" lIns="0"/><a:lstStyle/><a:p/></p:txBody>', ph('title'))}
  ${sp('Body', xfrm(10, 80, 300, 200), '<p:txBody><a:bodyPr/><a:lstStyle/><a:p/></p:txBody>', ph('body', '1'))}
  ${sp('Stripe', `${xfrm(0, 0, 640, 4)}${geom('rect')}<a:solidFill><a:schemeClr val="accent1"/></a:solidFill>`)}
</p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1"/><p:txStyles>
  <p:titleStyle><a:lvl1pPr algn="ctr"><a:defRPr sz="4400"><a:solidFill><a:schemeClr val="tx2"/></a:solidFill><a:latin typeface="+mj-lt"/></a:defRPr></a:lvl1pPr></p:titleStyle>
  <p:bodyStyle><a:lvl1pPr marL="228600" indent="-228600"><a:spcBef><a:spcPts val="1000"/></a:spcBef><a:buChar char="x"/><a:defRPr sz="2800"/></a:lvl1pPr><a:lvl2pPr marL="685800" indent="-228600"><a:buChar char="x"/><a:defRPr sz="2400"/></a:lvl2pPr></p:bodyStyle>
  <p:otherStyle><a:lvl1pPr><a:defRPr sz="1800"/></a:lvl1pPr></p:otherStyle></p:txStyles></p:sldMaster>`;

const LAYOUT = `<p:sldLayout ${NS}><p:cSld><p:spTree>
  ${sp('Body here', xfrm(50, 90, 200, 100), '<p:txBody><a:bodyPr/><a:lstStyle><a:lvl1pPr><a:defRPr b="1"/></a:lvl1pPr></a:lstStyle><a:p/></p:txBody>', ph('', '7'))}
</p:spTree></p:cSld></p:sldLayout>`;

/** A whole file around the shapes of its slides. */
function deck(slides: string[], more: { files?: Record<string, string | Uint8Array>; links?: Array<[string, string, string, boolean?]>; attrs?: string; top?: string } = {}): OpenDeck {
  const files: Record<string, Uint8Array> = {};
  const put = (path: string, text: string | Uint8Array) => {
    files[path] = typeof text === 'string' ? strToU8(text) : text;
  };
  put('_rels/.rels', rels([['r1', 'officeDocument', 'ppt/presentation.xml']]));
  put('ppt/presentation.xml', `<?xml version="1.0"?><p:presentation ${NS}><p:sldIdLst>${slides.map((_, i) => `<p:sldId id="${256 + i}" r:id="s${i}"/>`).join('')}</p:sldIdLst><p:sldSz cx="${640 * E}" cy="${360 * E}"/></p:presentation>`);
  put('ppt/_rels/presentation.xml.rels', rels([...slides.map((_, i): [string, string, string] => [`s${i}`, 'slide', `slides/slide${i + 1}.xml`]), ['m', 'slideMaster', 'slideMasters/slideMaster1.xml'], ['t', 'tableStyles', 'tableStyles.xml']]));
  slides.forEach((tree, i) => {
    put(`ppt/slides/slide${i + 1}.xml`, `<p:sld ${NS}${more.attrs || ''}><p:cSld>${more.top || ''}<p:spTree><p:nvGrpSpPr/><p:grpSpPr/>${tree}</p:spTree></p:cSld></p:sld>`);
    put(`ppt/slides/_rels/slide${i + 1}.xml.rels`, rels([['l', 'slideLayout', '../slideLayouts/slideLayout1.xml'], ...(more.links || [])]));
  });
  put('ppt/slideLayouts/slideLayout1.xml', LAYOUT);
  put('ppt/slideLayouts/_rels/slideLayout1.xml.rels', rels([['m', 'slideMaster', '../slideMasters/slideMaster1.xml']]));
  put('ppt/slideMasters/slideMaster1.xml', MASTER);
  put('ppt/slideMasters/_rels/slideMaster1.xml.rels', rels([['t', 'theme', '/ppt/theme/theme1.xml']]));
  put('ppt/theme/theme1.xml', THEME);
  put('ppt/tableStyles.xml', `<a:tblStyleLst ${NS}><a:tblStyle styleId="{S}"><a:wholeTbl><a:tcTxStyle><a:schemeClr val="dk1"/></a:tcTxStyle><a:tcStyle><a:tcBdr><a:insideH><a:ln w="12700"><a:solidFill><a:srgbClr val="ABCDEF"/></a:solidFill></a:ln></a:insideH></a:tcBdr><a:fill><a:solidFill><a:srgbClr val="F0F0F0"/></a:solidFill></a:fill></a:tcStyle></a:wholeTbl><a:firstRow><a:tcTxStyle b="on"><a:schemeClr val="lt1"/></a:tcTxStyle><a:tcStyle><a:fill><a:solidFill><a:schemeClr val="accent1"/></a:solidFill></a:fill></a:tcStyle></a:firstRow></a:tblStyle></a:tblStyleLst>`);
  for (const [path, text] of Object.entries(more.files || {})) put(path, text);
  return readPptx(zipSync(files));
}

/** The items of a one-slide file without the stripe of the master. */
const itemsOf = (tree: string, more = {}): Item[] => deck([tree], more).slides[0].items.slice(1);
const one = (tree: string, more = {}): Item => itemsOf(tree, more)[0];
const solid = (hex: string) => `<a:solidFill><a:srgbClr val="${hex}"/></a:solidFill>`;

describe('the file', () => {
  it('has the size, the slides in order and what lies under them', () => {
    const read = deck([sp('A', `${xfrm(1, 2, 3, 4)}${solid('FF0000')}`), sp('B', `${xfrm(1, 2, 3, 4)}${solid('00FF00')}`)]);
    expect([read.width, read.height]).toEqual([640, 360]);
    expect(read.slides.map((s) => s.items.map((i) => i.name))).toEqual([['Stripe', 'A'], ['Stripe', 'B']]);
    expect(read.slides[0].background).toEqual({ kind: 'solid', hex: '#EEEEDD', alpha: 1 });
    expect(read.slides.map((s) => s.name)).toEqual(['Slide 1', 'Slide 2']);
    expect(read.notes).toEqual([]);
  });

  it('leaves the shapes of the master out when the slide says so, and knows hidden slides', () => {
    const [slide] = deck([sp('A', `${xfrm(1, 2, 3, 4)}${solid('FF0000')}`)], { attrs: ' showMasterSp="0" show="0"' }).slides;
    expect(slide.items.map((i) => i.name)).toEqual(['A']);
    expect(slide.hidden).toBe(true);
  });

  it('takes the background of the slide itself first', () => {
    expect(deck([''], { top: `<p:bg><p:bgPr>${solid('010203')}</p:bgPr></p:bg>` }).slides[0].background).toEqual({ kind: 'solid', hex: '#010203', alpha: 1 });
  });

  it('says what is wrong with other files', () => {
    expect(() => readPptx(new Uint8Array([1, 2, 3]))).toThrow('not a PowerPoint file');
    expect(() => readPptx(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0]))).toThrow('old .ppt');
    expect(() => readPptx(zipSync({ 'word/document.xml': strToU8('<w/>') }))).toThrow('not a PowerPoint file');
    expect(() => deck([])).toThrow('no slides');
  });
});

describe('colours', () => {
  const fillOf = (inner: string) => one(sp('A', `${xfrm(0, 0, 10, 10)}<a:solidFill>${inner}</a:solidFill>`)).fill;
  it('come from the theme through the map of the master', () => {
    expect(fillOf('<a:schemeClr val="tx1"/>')).toMatchObject({ hex: '#111111' });
    expect(fillOf('<a:schemeClr val="accent1"/>')).toMatchObject({ hex: '#804020' });
  });
  it('are made lighter, darker and see-through', () => {
    expect(fillOf('<a:srgbClr val="808080"><a:lumMod val="50000"/></a:srgbClr>')).toMatchObject({ hex: '#404040' });
    expect(fillOf('<a:srgbClr val="000000"><a:lumMod val="50000"/><a:lumOff val="50000"/></a:srgbClr>')).toMatchObject({ hex: '#808080' });
    expect(fillOf('<a:srgbClr val="FF0000"><a:alpha val="40000"/></a:srgbClr>')).toEqual({ kind: 'solid', hex: '#FF0000', alpha: 0.4 });
    expect(fillOf('<a:srgbClr val="000000"><a:tint val="0"/></a:srgbClr>')).toMatchObject({ hex: '#FFFFFF' });
    expect(fillOf('<a:srgbClr val="FFFFFF"><a:shade val="0"/></a:srgbClr>')).toMatchObject({ hex: '#000000' });
    // The two bands of the blue table everyone knows, as PowerPoint draws them.
    expect(fillOf('<a:srgbClr val="4472C4"><a:tint val="40000"/></a:srgbClr>')).toMatchObject({ hex: '#CFD5EA' });
    expect(fillOf('<a:srgbClr val="4472C4"><a:tint val="20000"/></a:srgbClr>')).toMatchObject({ hex: '#E9EBF5' });
  });
  it('come in the other ways of writing them', () => {
    expect(fillOf('<a:prstClr val="white"/>')).toMatchObject({ hex: '#FFFFFF' });
    expect(fillOf('<a:sysClr val="windowText" lastClr="0A0B0C"/>')).toMatchObject({ hex: '#0A0B0C' });
    expect(fillOf('<a:hslClr hue="0" sat="100000" lum="50000"/>')).toMatchObject({ hex: '#FF0000' });
  });
});

describe('shapes', () => {
  it('keep place, turn, flips, outline, line and shadow', () => {
    const item = one(
      sp('A', `${xfrm(10, 20, 100, 50, ' rot="1800000" flipH="1"')}${geom('roundRect', '<a:gd name="adj" fmla="val 20000"/>')}${solid('FF0000')}<a:ln w="19050">${solid('0000FF')}<a:prstDash val="dash"/></a:ln><a:effectLst><a:outerShdw blurRad="95250" dist="19050" dir="5400000"><a:srgbClr val="000000"><a:alpha val="50000"/></a:srgbClr></a:outerShdw></a:effectLst>`),
    );
    expect(item).toMatchObject({ x: 10, y: 20, width: 100, height: 50, turn: 30, flipX: true, flipY: false, shape: { kind: 'box', radius: [10, 10, 10, 10] } });
    expect(item.stroke).toEqual({ hex: '#0000FF', alpha: 1, width: 2, dash: [8, 6] });
    expect(item.shadow).toMatchObject({ alpha: 0.5, blur: 10 });
    expect(item.shadow?.y).toBeCloseTo(2);
    expect(item.shadow?.x).toBeCloseTo(0);
  });

  it('take fill and line from the theme when only a style is set', () => {
    const style = (fill: number) => `<p:style><a:lnRef idx="1"><a:schemeClr val="accent1"/></a:lnRef><a:fillRef idx="${fill}"><a:schemeClr val="accent1"/></a:fillRef><a:effectRef idx="0"/><a:fontRef idx="minor"><a:schemeClr val="lt1"/></a:fontRef></p:style>`;
    const [plain, graded] = itemsOf(sp('A', `${xfrm(0, 0, 10, 10)}${geom('rect')}`, style(1) + words('Hi')) + sp('B', `${xfrm(0, 0, 10, 10)}${geom('rect')}`, style(2)));
    expect(plain.fill).toMatchObject({ kind: 'solid', hex: '#804020' });
    expect(plain.stroke).toMatchObject({ hex: '#804020', width: 2 });
    expect(plain.text?.paragraphs[0].runs[0].hex).toBe('#FEFEFE');
    expect(graded.fill).toMatchObject({ kind: 'gradient', angle: 90, center: null });
  });

  it('take the style of the layout when the slide has none', () => {
    const layout = LAYOUT.replace('</p:sp>', '<p:style><a:fillRef idx="1"><a:schemeClr val="accent1"/></a:fillRef></p:style></p:sp>');
    expect(one(sp('B', '', words('Point'), ph('', '7')), { files: { 'ppt/slideLayouts/slideLayout1.xml': layout } }).fill).toMatchObject({ hex: '#804020' });
  });

  it('light a round gradient from the middle its rectangle names', () => {
    const round = (sides: string) => one(sp('A', `${xfrm(0, 0, 10, 10)}<a:gradFill><a:gsLst><a:gs pos="0"><a:srgbClr val="FFFFFF"/></a:gs><a:gs pos="100000"><a:srgbClr val="000000"/></a:gs></a:gsLst><a:path path="circle"><a:fillToRect ${sides}/></a:path></a:gradFill>`)).fill;
    expect(round('l="50000" t="-80000" r="50000" b="180000"')).toMatchObject({ center: [0.5, -0.8] });
    expect(round('l="50000" t="50000" r="100000" b="100000"')).toMatchObject({ center: [0.5, 0.5] });
  });

  it('know no fill and no line from nothing said', () => {
    expect(itemsOf(sp('A', `${xfrm(0, 0, 10, 10)}<a:noFill/>`))).toEqual([]);
    expect(one(sp('A', `${xfrm(0, 0, 10, 10)}${solid('FF0000')}<a:ln><a:noFill/></a:ln>`)).stroke).toBeNull();
  });

  it('draw lines with their heads', () => {
    const line = (head: string, tail: string) => one(`<p:cxnSp><p:nvCxnSpPr><p:cNvPr id="4" name="Line"/></p:nvCxnSpPr><p:spPr>${xfrm(0, 0, 30, 40)}${geom('line')}<a:ln w="9525">${solid('000000')}<a:headEnd type="${head}"/><a:tailEnd type="${tail}"/></a:ln></p:spPr></p:cxnSp>`);
    expect(line('none', 'triangle')).toMatchObject({ fill: null, shape: { kind: 'line', points: [[0, 0], [30, 40]], start: 'none', end: 'arrow' } });
    expect(line('oval', 'arrow').shape).toMatchObject({ start: 'dot', end: 'open' });
    expect(line('diamond', 'stealth').shape).toMatchObject({ start: 'diamond', end: 'arrow' });
  });

  it('follow an outline drawn by hand, and say when one is not known', () => {
    const drawn = one(sp('A', `${xfrm(0, 0, 100, 50)}<a:custGeom><a:pathLst><a:path w="10" h="10"><a:moveTo><a:pt x="0" y="0"/></a:moveTo><a:lnTo><a:pt x="10" y="5"/></a:lnTo><a:close/></a:path></a:pathLst></a:custGeom>${solid('FF0000')}`));
    expect(drawn.shape).toEqual({ kind: 'path', d: 'M 0 0 L 100 25 Z' });
    const odd = deck([sp('A', `${xfrm(0, 0, 100, 50)}${geom('funnel')}${solid('FF0000')}`)]);
    expect(odd.slides[0].items[1].shape).toEqual({ kind: 'box', radius: [0, 0, 0, 0] });
    expect(odd.notes).toEqual(['One unusual shape drawn as a rectangle.']);
  });
});

describe('groups', () => {
  const group = (move: string, inner: string) => `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="9" name="Group"/></p:nvGrpSpPr><p:grpSpPr>${move}</p:grpSpPr>${inner}</p:grpSp>`;
  const move = (x: number, y: number, w: number, h: number, inner: [number, number, number, number], more = '') => `<a:xfrm${more}><a:off x="${x * E}" y="${y * E}"/><a:ext cx="${w * E}" cy="${h * E}"/><a:chOff x="${inner[0] * E}" y="${inner[1] * E}"/><a:chExt cx="${inner[2] * E}" cy="${inner[3] * E}"/></a:xfrm>`;
  const square = sp('A', `${xfrm(100, 100, 50, 50)}${solid('FF0000')}`);

  it('move and scale what is in them, at any depth', () => {
    const [outer] = itemsOf(group(move(0, 0, 200, 100, [100, 100, 100, 100]), group(move(100, 100, 50, 50, [100, 100, 50, 50]), square)));
    const inner = outer.items?.[0].items?.[0];
    expect(inner).toMatchObject({ x: 0, y: 0, width: 100, height: 50 });
  });

  it('turn and flip what is in them about the middle of the group', () => {
    const [turned] = itemsOf(group(move(0, 0, 100, 100, [100, 100, 100, 100], ' rot="5400000"'), square));
    const a = turned.items?.[0] as Item;
    expect([a.x, a.y, a.turn].map(Math.round)).toEqual([50, 0, 90]);
    const [flipped] = itemsOf(group(move(0, 0, 100, 100, [100, 100, 100, 100], ' flipH="1"'), square));
    expect(flipped.items?.[0]).toMatchObject({ x: 50, y: 0, flipX: true });
  });

  it('hand their fill down', () => {
    const [item] = itemsOf(group(`${move(0, 0, 100, 100, [100, 100, 100, 100])}${solid('00FF00')}`, sp('A', `${xfrm(100, 100, 50, 50)}<a:grpFill/>`)));
    expect(item.items?.[0].fill).toMatchObject({ hex: '#00FF00' });
  });
});

describe('text', () => {
  it('takes place and style from the layout and the master', () => {
    const [title, body] = itemsOf(sp('T', '', words('Hello'), ph('title')) + sp('B', '', words('Point'), ph('', '7')));
    expect(title).toMatchObject({ x: 10, y: 20, width: 300 });
    expect(title.text).toMatchObject({ anchor: 'bottom', paragraphs: [{ align: 'center', bullet: 'none', runs: [{ text: 'Hello', family: 'Georgia', hex: '#222244' }] }] });
    expect(title.text?.inset[0]).toBe(0);
    expect(title.text?.paragraphs[0].runs[0].size).toBeCloseTo((44 * 96) / 72);
    expect(body).toMatchObject({ x: 50, y: 90, width: 200 });
    expect(body.text?.paragraphs[0]).toMatchObject({ bullet: 'bullet', left: 24, first: -24, before: 0, runs: [{ family: 'Verdana', bold: true, hex: '#111111' }] });
  });

  it('leaves out placeholders nobody filled in', () => {
    expect(itemsOf(sp('T', '', '<p:txBody><a:bodyPr/><a:p><a:endParaRPr/></a:p></p:txBody>', ph('title')))).toEqual([]);
  });

  it('keeps every way to dress words', () => {
    const [run] = one(sp('A', xfrm(0, 0, 100, 50), words('Go', ' sz="1200" b="1" i="1" u="sng" strike="sngStrike" cap="all" spc="300"'))).text?.paragraphs[0].runs || [];
    expect(run).toMatchObject({ size: 16, bold: true, italic: true, underline: true, strike: true, caps: 'all', spacing: 4 });
  });

  it('reads links, breaks, fields and lines without words', () => {
    const body = `<p:txBody><a:bodyPr wrap="none" vert="vert270"/><a:p><a:r><a:rPr><a:hlinkClick r:id="x"/></a:rPr><a:t>Site</a:t></a:r><a:br/><a:fld type="slidenum"><a:t>4</a:t></a:fld></a:p><a:p><a:endParaRPr sz="900"/></a:p><a:p><a:pPr lvl="1"><a:lnSpc><a:spcPct val="90000"/></a:lnSpc><a:spcAft><a:spcPts val="600"/></a:spcAft><a:buAutoNum type="arabicPeriod"/></a:pPr><a:r><a:t>End &amp; on</a:t></a:r></a:p><a:p><a:r><a:t>Last</a:t></a:r></a:p></p:txBody>`;
    const { text } = one(sp('A', xfrm(0, 0, 100, 50), body), { links: [['x', 'hyperlink', 'https://example.com/a', true]] });
    expect(text).toMatchObject({ wrap: false, turn: 270 });
    expect(text && textOf(text)).toBe('Site\u20284\n\nEnd & on\nLast');
    expect(text?.paragraphs[0].runs[0]).toMatchObject({ link: 'https://example.com/a', underline: true });
    expect(text?.paragraphs[1].runs[0].size).toBe(12);
    expect(text?.paragraphs[2]).toMatchObject({ bullet: 'number', level: 1, line: { share: 0.9 }, after: 8 });
  });

  it('shrinks words that PowerPoint shrank to fit', () => {
    const { text } = one(sp('A', xfrm(0, 0, 100, 50), words('Go', ' sz="2400"', '', '<a:bodyPr><a:normAutofit fontScale="50000" lnSpcReduction="20000"/></a:bodyPr>')));
    expect(text?.paragraphs[0]).toMatchObject({ line: { share: 0.8 }, runs: [{ size: 16 }] });
  });

  it('gives a cover title the place and look of the title on its layout', () => {
    const layout = LAYOUT.replace('</p:sp>', `</p:sp>${sp('Title', xfrm(70, 80, 90, 100), '<p:txBody><a:bodyPr/><a:lstStyle><a:lvl1pPr><a:defRPr cap="small"/></a:lvl1pPr></a:lstStyle><a:p/></p:txBody>', ph('title'))}`);
    const title = one(sp('T', '', words('Hello'), ph('ctrTitle')), { files: { 'ppt/slideLayouts/slideLayout1.xml': layout } });
    expect(title).toMatchObject({ x: 70, y: 80, text: { paragraphs: [{ runs: [{ caps: 'small', family: 'Georgia' }] }] } });
  });

  it('starts further in for round shapes', () => {
    const { text } = one(sp('A', `${xfrm(0, 0, 100, 100)}${geom('ellipse')}${solid('FF0000')}`, words('Go')));
    expect(text?.inset[0]).toBeCloseTo(9.6 + 14.64);
  });
});

describe('pictures', () => {
  const pic = (id: string, extra = '') => `<p:pic><p:nvPicPr><p:cNvPr id="5" name="Photo"/></p:nvPicPr><p:blipFill><a:blip r:embed="${id}">${extra}</a:blip><a:srcRect l="10000" b="25000"/><a:stretch/></p:blipFill><p:spPr>${xfrm(0, 0, 40, 30)}${geom('rect')}</p:spPr></p:pic>`;
  const more = { links: [['p', 'image', '../media/a.png'], ['w', 'image', '../media/a.emf']] as Array<[string, string, string]>, files: { 'ppt/media/a.png': PNG, 'ppt/media/a.emf': PNG } };

  it('keep their crop and their tint', () => {
    const read = deck([pic('p') + pic('p', '<a:duotone><a:srgbClr val="000000"/><a:srgbClr val="00FF00"/></a:duotone>')], more);
    const [plain, tinted] = read.slides[0].items.slice(1);
    expect(plain.fill).toEqual({ kind: 'picture', media: 'ppt/media/a.png', crop: { left: 0.1, top: 0, right: 0, bottom: 0.25 }, alpha: 1, tint: null });
    expect(tinted.fill).toMatchObject({ tint: ['#000000', '#00FF00'] });
    expect(mediaOf(read.slides[0]).map(mediaKey)).toEqual(['ppt/media/a.png', 'ppt/media/a.png|#000000|#00FF00']);
    expect(read.media('ppt/media/a.png')).toEqual(PNG);
  });

  it('are named when only Office can draw them', () => {
    const read = deck([pic('w') + pic('w')], more);
    expect(read.slides[0].items).toHaveLength(1);
    expect(read.notes).toEqual(['2 pictures left out: they are in a format only Office can draw.']);
  });
});

describe('tables, SmartArt and charts', () => {
  const frame = (inner: string, uri = 'table') => `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="6" name="Table"/></p:nvGraphicFramePr><p:xfrm><a:off x="${100 * E}" y="${50 * E}"/><a:ext cx="${200 * E}" cy="${60 * E}"/></p:xfrm><a:graphic><a:graphicData uri="${uri}">${inner}</a:graphicData></a:graphic></p:graphicFrame>`;
  const cell = (text: string, attrs = '') => `<a:tc${attrs}><a:txBody><a:bodyPr/><a:p><a:r><a:t>${text}</a:t></a:r></a:p></a:txBody><a:tcPr anchor="ctr"/></a:tc>`;

  it('lay out the cells of a table and dress them by its style', () => {
    const table = `<a:tbl><a:tblPr firstRow="1"><a:tableStyleId>{S}</a:tableStyleId></a:tblPr><a:tblGrid><a:gridCol w="${120 * E}"/><a:gridCol w="${80 * E}"/></a:tblGrid><a:tr h="${40 * E}">${cell('Both', ' gridSpan="2"')}${cell('', ' hMerge="1"')}</a:tr><a:tr h="0">${cell('A')}${cell('B')}</a:tr></a:tbl>`;
    const item = one(frame(table));
    const cells = (item.items || []).filter((i) => i.text);
    expect(cells.map((c) => [c.text && textOf(c.text), c.x, c.y, c.width, c.height])).toEqual([['Both', 100, 50, 200, 40], ['A', 100, 90, 120, 38.4], ['B', 220, 90, 80, 38.4]]);
    expect(cells[0]).toMatchObject({ fill: { hex: '#804020' }, text: { anchor: 'middle', paragraphs: [{ runs: [{ bold: true, hex: '#FEFEFE' }] }] } });
    expect(cells[1]).toMatchObject({ fill: { hex: '#F0F0F0' }, text: { paragraphs: [{ runs: [{ bold: false, hex: '#111111' }] }] } });
    expect((item.items || []).filter((i) => i.stroke).map((i) => [i.y, i.width, i.stroke?.hex])).toEqual([[90, 200, '#ABCDEF']]);
  });

  it('know the usual table style when a file only names it', () => {
    const row = `<a:tr h="${40 * E}">${cell('A')}</a:tr>`;
    const item = one(frame(`<a:tbl><a:tblPr firstRow="1" bandRow="1"><a:tableStyleId>{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}</a:tableStyleId></a:tblPr><a:tblGrid><a:gridCol w="${120 * E}"/></a:tblGrid>${row}${row}${row}</a:tbl>`));
    const cells = (item.items || []).filter((i) => i.text);
    expect(cells.map((c) => c.fill)).toMatchObject([{ hex: '#804020' }, { hex: '#D8CECC' }, { hex: '#EDE8E7' }]);
    expect(cells.map((c) => c.text?.paragraphs[0].runs[0])).toMatchObject([{ bold: true, hex: '#FEFEFE' }, { bold: false, hex: '#111111' }, { bold: false }]);
  });

  const smart = (shape: string) => ({
    files: {
      'ppt/diagrams/data1.xml': '<dgm:dataModel xmlns:dgm="d"><dgm:extLst><a:ext><dsp:dataModelExt relId="d2"/></a:ext></dgm:extLst></dgm:dataModel>',
      'ppt/diagrams/drawing1.xml': `<dsp:drawing><dsp:spTree>${shape}</dsp:spTree></dsp:drawing>`,
    },
    links: [['d1', 'diagramData', '../diagrams/data1.xml'], ['d2', 'diagramDrawing', '../diagrams/drawing1.xml']] as Array<[string, string, string]>,
  });

  it('take SmartArt from the copy the file keeps of it', () => {
    const item = one(frame('<dgm:relIds r:dm="d1" r:lo="x"/>', 'diagram'), smart(sp('Step', `${xfrm(5, 6, 20, 10)}${solid('123456')}`, words('One')).replace(/p:(sp|nvSpPr|cNvPr|cNvSpPr|nvPr|spPr|txBody)\b/g, 'dsp:$1')));
    expect(item.items?.[0]).toMatchObject({ name: 'Step', x: 105, y: 56, fill: { hex: '#123456' } });
  });

  it('keep the words of SmartArt upright in a shape that is turned', () => {
    const place = (attrs: string, x: number, y: number, w: number, h: number) => xfrm(x, y, w, h, attrs).replace(/a:xfrm/g, 'dsp:txXfrm');
    const item = one(frame('<dgm:relIds r:dm="d1"/>', 'diagram'), smart(sp('Bar', `${xfrm(40, -30, 20, 100, ' rot="5400000"')}${solid('123456')}`, words('One') + place(' rot="-5400000"', 0, 10, 100, 20)) + sp('Box', `${xfrm(0, 50, 40, 40)}${solid('123456')}`, words('Two') + place('', 5, 60, 30, 20))));
    const [bar, box] = item.items || [];
    expect(bar.items?.[0]).toMatchObject({ turn: 90, x: 140, y: 20, text: null });
    expect(bar.items?.[1]).toMatchObject({ name: 'Text', turn: 0, x: 100, y: 60, width: 100, height: 20 });
    expect(box.text?.inset.map(Math.round)).toEqual([15, 15, 15, 15]);
  });

  it('say how to bring in SmartArt from an old file', () => {
    const read = deck([frame('<dgm:relIds r:dm="d1"/>', 'http://schemas.openxmlformats.org/drawingml/2006/diagram')]);
    expect(read.notes).toEqual(['One SmartArt drawing left as an empty box. Save the file again in PowerPoint to import it.']);
  });

  it('leave a box for a chart and say so', () => {
    const read = deck([frame('<c:chart r:id="c"/>', 'http://schemas.openxmlformats.org/drawingml/2006/chart')]);
    expect(read.slides[0].items[1]).toMatchObject({ name: 'Chart, not imported', x: 100, width: 200 });
    expect(read.notes).toEqual(['One chart left as an empty box. A PowerPoint file keeps only the numbers of a chart.']);
  });

  it('take the plain version of what only new programs know', () => {
    const items = itemsOf(`<mc:AlternateContent><mc:Choice Requires="p14">${sp('New', `${xfrm(0, 0, 1, 1)}${solid('FF0000')}`)}</mc:Choice><mc:Fallback>${sp('Old', `${xfrm(0, 0, 1, 1)}${solid('FF0000')}`)}</mc:Fallback></mc:AlternateContent>`);
    expect(items.map((i) => i.name)).toEqual(['Old']);
  });
});

describe('a file this plugin wrote', () => {
  it('reads back as it was', () => {
    const run = { family: 'Inter', style: 'Bold', size: 48, color: '12181F', alpha: 1, letterSpacing: 0, lineHeight: 56, underline: false, strike: false, list: 'none' as const, indent: 0 };
    const box = { name: 'Title', x: 96, y: 120, width: 800, height: 64, rotation: 15, align: 'center' as const, valign: 'middle' as const, wrap: true, paragraphSpacing: 0 };
    const read = readPptx(buildPptx({ title: 'T', author: 'A', slides: [{ name: 'Cover & more', width: 1920, height: 1080, image: PNG, texts: [{ ...box, runs: [{ ...run, text: 'Hello <you>\n' }, { ...run, text: 'Second', style: 'Regular', list: 'bullet', indent: 1 }] }] }] }));
    expect([read.width, read.height]).toEqual([1920, 1080]);
    const [slide] = read.slides;
    expect(slide.name).toBe('Cover & more');
    const [picture, title] = slide.items;
    expect(picture).toMatchObject({ width: 1920, height: 1080, fill: { kind: 'picture' } });
    expect(title).toMatchObject({ name: 'Title', x: 96, y: 120, width: 800, height: 64, turn: 15, text: { anchor: 'middle', inset: [0, 0, 0, 0] } });
    expect(title.text?.paragraphs).toMatchObject([
      { align: 'center', line: { px: 56 }, runs: [{ text: 'Hello <you>', size: 48, bold: true, family: 'Inter', hex: '#12181F' }] },
      { bullet: 'bullet', level: 0, runs: [{ text: 'Second', bold: false }] },
    ]);
  });
});

describe('slides as data', () => {
  const [slide] = deck([sp('T', '', words('The title'), ph('title')) + sp('A', `${xfrm(10, 20, 100, 50)}${geom('triangle')}${solid('FF0000')}<a:ln w="9525">${solid('0000FF')}</a:ln>`, words('small', ' sz="900"'))]).slides;
  it('are named after their title, or else after their largest words', () => {
    expect(titleOf(slide.items)).toBe('The title');
    expect(slide.name).toBe('The title');
    expect(deck([sp('T', '', words('Quarter', ' sz="900"'), ph('title')) + sp('A', xfrm(0, 0, 9, 9), words('42%', ' sz="9900"'))]).slides[0].name).toBe('Quarter');
    expect(deck([sp('A', xfrm(0, 0, 9, 9), words('42%', ' sz="9900"')) + sp('B', xfrm(0, 0, 9, 9), words('small'))]).slides[0].name).toBe('42%');
  });
  it('list each font once', () => {
    expect(fontsOf([slide, slide])).toEqual([{ family: 'Georgia', bold: false, italic: false }, { family: 'Verdana', bold: false, italic: false }]);
  });
  it('scale with everything on them', () => {
    const twice = scaleSlide(slide, 2);
    const shape = twice.items[2];
    expect(shape).toMatchObject({ x: 20, y: 40, width: 200, height: 100, shape: { kind: 'path', d: 'M 100 0 L 200 100 L 0 100 Z' }, stroke: { width: 2 } });
    expect(shape.text?.paragraphs[0].runs[0].size).toBe(24);
    expect(everyItem(twice.items)).toHaveLength(3);
    expect(scaleSlide(slide, 1)).toBe(slide);
  });
});

describe('XML', () => {
  it('reads names without their prefix, entities, comments and text marked as such', () => {
    const top = parseXml('<?xml version="1.0"?><!-- <no> --><a:x b="1 &gt; 0" r:id=\'q"\'>t&#233;&amp;<c/><![CDATA[<raw>]]></a:x>');
    expect(top).toEqual({ name: 'x', attrs: { b: '1 > 0', 'r:id': 'q"' }, text: 't\u00e9&<raw>', children: [{ name: 'c', attrs: {}, text: '', children: [] }] });
    expect(child(top, 'c', 'nothing')).toBeUndefined();
  });
  it('refuses a damaged part', () => {
    expect(() => parseXml('<a><b></a>')).toThrow('damaged');
    expect(() => parseXml('<a>')).toThrow('damaged');
    expect(() => parseXml('')).toThrow('damaged');
  });
  it.each([
    ['an open tag full of quotes', `<a>${'<b "'.repeat(20000)}`],
    ['an attribute that never ends', `<a ${'x="1" '.repeat(20000)}`],
    ['quotes that do not close', `<a ${`'"`.repeat(20000)}>`],
    ['a comment that never ends', `<a><!-- ${'- '.repeat(40000)}`],
    ['a declaration that never ends', `<!DOCTYPE ${'['.repeat(40000)}`],
    ['marks without tags', '<'.repeat(40000)],
  ])('refuses %s at once', (_what, source) => {
    const start = performance.now();
    expect(() => parseXml(source)).toThrow('damaged');
    expect(performance.now() - start).toBeLessThan(6000);
  });
});

describe('large files', () => {
  /** A zip whose list says that one file is larger than it is, as a trap would. */
  const claims = (name: string, size: number): Uint8Array => {
    const bytes = zipSync({ [name]: strToU8('x') }, { level: 0 });
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    for (let i = 0; i + 4 <= bytes.length; i++) if (view.getUint32(i, true) === 0x02014b50) view.setUint32(i + 24, size, true);
    return bytes;
  };
  it('are refused before they fill the memory', () => {
    expect(() => readPptx(claims('ppt/media/image1.png', 700e6))).toThrow('too large');
  });
  it('may have any amount of video in them, which is not read', () => {
    expect(() => readPptx(claims('ppt/media/media1.mp4', 3e9))).toThrow('not a PowerPoint file');
  });
});

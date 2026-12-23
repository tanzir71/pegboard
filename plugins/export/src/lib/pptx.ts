// Writes a PowerPoint file (.pptx) from scratch: an OOXML package of XML parts and PNG media, zipped with fflate.
// Every builder here is a pure function. Lengths are in EMU (914400 to the inch), the unit the format uses.
import { strToU8, zipSync, type Zippable } from 'fflate';
import { fileBase } from './paths';
import { containRect } from './scale';
import type { TextBox, TextRun } from './types';

/** EMU in one CSS pixel at 96 dpi. A 1920 px frame becomes a 20 inch slide and a 24 px font becomes 18 pt. */
export const EMU_PER_PX = 9525;
export const EMU_PER_PT = 12700;
/** PowerPoint accepts slide sides from 1 to 56 inches. */
export const MIN_SLIDE_EMU = 914400;
export const MAX_SLIDE_EMU = 51206400;

export interface SlideSize {
  cx: number;
  cy: number;
  /** EMU for one px of the first frame. */
  emuPerPx: number;
}

/** Slide size from the first frame: same shape, one px to 9525 EMU, scaled only when a side would leave the allowed range. */
export function slideSize(widthPx: number, heightPx: number): SlideSize {
  const w = widthPx > 0 ? widthPx : 1920;
  const h = heightPx > 0 ? heightPx : 1080;
  let emuPerPx = EMU_PER_PX;
  const long = Math.max(w, h);
  const short = Math.min(w, h);
  if (long * emuPerPx > MAX_SLIDE_EMU) emuPerPx = MAX_SLIDE_EMU / long;
  if (short * emuPerPx < MIN_SLIDE_EMU) emuPerPx = MIN_SLIDE_EMU / short;
  const clamp = (v: number) => Math.min(MAX_SLIDE_EMU, Math.max(MIN_SLIDE_EMU, Math.round(v)));
  return { cx: clamp(w * emuPerPx), cy: clamp(h * emuPerPx), emuPerPx };
}

export interface FramePlacement {
  /** Top-left and size of the frame's picture on the slide, in EMU. */
  x: number;
  y: number;
  cx: number;
  cy: number;
  /** EMU for one px of this frame. */
  emuPerPx: number;
}

/** A frame fitted inside the slide and centred. The first frame fills it; frames of another shape get bars. */
export function placeFrame(size: SlideSize, widthPx: number, heightPx: number): FramePlacement {
  const r = containRect(widthPx, heightPx, size.cx, size.cy);
  return { x: Math.round(r.x), y: Math.round(r.y), cx: Math.round(r.width), cy: Math.round(r.height), emuPerPx: widthPx > 0 ? r.width / widthPx : EMU_PER_PX };
}

/** How many frames after the first have another shape, and so will sit on their slide with bars beside them. */
export function otherShapes(frames: ReadonlyArray<{ width: number; height: number }>): number {
  if (frames.length === 0) return 0;
  const ratio = frames[0].width / frames[0].height;
  return frames.filter((f) => Math.abs(f.width / f.height - ratio) > ratio * 0.005).length;
}

export const pxToEmu = (px: number, emuPerPx = EMU_PER_PX): number => Math.round(px * emuPerPx);

/** A px length as hundredths of a point, the unit of font size, letter spacing and line spacing. */
export function pxToCentipoints(px: number, emuPerPx = EMU_PER_PX): number {
  return Math.round((px * emuPerPx * 100) / EMU_PER_PT);
}

/** Font size attribute: hundredths of a point, within what PowerPoint accepts (1 to 4000 pt). */
export function fontSizeAttr(px: number, emuPerPx = EMU_PER_PX): number {
  return Math.min(400000, Math.max(100, pxToCentipoints(px, emuPerPx)));
}

/** Degrees clockwise to 60000ths of a degree, 0 to 21599999. */
export function rotationAttr(degrees: number): number {
  const turned = ((degrees % 360) + 360) % 360;
  return Math.round(turned * 60000) % 21600000;
}

/** Opacity 0 to 1 as thousandths of a percent. */
export function alphaAttr(alpha: number): number {
  return Math.round(Math.min(1, Math.max(0, alpha)) * 100000);
}

export interface SlideFont {
  typeface: string;
  bold: boolean;
  italic: boolean;
}

/**
 * Slides only know bold and italic. Regular and Bold map to the family with the flag; every other weight uses the
 * name Office lists that style under, such as "Inter SemiBold".
 */
export function slideFont(family: string, style: string): SlideFont {
  const italic = /italic|oblique/i.test(style);
  const weight = style.replace(/italic|oblique/gi, ' ').replace(/\s+/g, ' ').trim();
  if (weight === '' || /^(regular|normal|roman|book)$/i.test(weight)) return { typeface: family, bold: false, italic };
  if (/^bold$/i.test(weight)) return { typeface: family, bold: true, italic };
  return { typeface: `${family} ${weight}`, bold: false, italic };
}

/** Escape text for XML and drop control characters XML 1.0 does not allow. */
export function xmlEscape(text: string): string {
  return text
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export type ParagraphItem = { kind: 'text'; text: string; style: TextRun } | { kind: 'break'; style: TextRun };

export interface Paragraph {
  items: ParagraphItem[];
  /** The style in force where the paragraph starts. Sets its line height and the size of an empty line. */
  style: TextRun;
}

/** Cut styled runs into paragraphs at new lines. A line separator (U+2028) stays inside its paragraph as a break. */
export function splitParagraphs(runs: ReadonlyArray<TextRun>): Paragraph[] {
  const paragraphs: Paragraph[] = [];
  let current: Paragraph | null = null;
  for (const run of runs) {
    const lines = run.text.replace(/\r\n?/g, '\n').split('\n');
    lines.forEach((line, index) => {
      if (index > 0 || !current) {
        current = { items: [], style: run };
        paragraphs.push(current);
      }
      const paragraph = current as Paragraph;
      const pieces = line.split('\u2028');
      pieces.forEach((piece, p) => {
        // A paragraph opened by the new line that ended the previous run belongs to the run that fills it.
        if ((p > 0 || piece !== '') && paragraph.items.length === 0) paragraph.style = run;
        if (p > 0) paragraph.items.push({ kind: 'break', style: run });
        if (piece !== '') paragraph.items.push({ kind: 'text', text: piece, style: run });
      });
    });
  }
  return paragraphs;
}

function runProps(tag: string, run: TextRun, emuPerPx: number): string {
  const font = slideFont(run.family, run.style);
  const attrs = [
    `sz="${fontSizeAttr(run.size, emuPerPx)}"`,
    `b="${font.bold ? 1 : 0}"`,
    `i="${font.italic ? 1 : 0}"`,
    run.underline ? 'u="sng"' : '',
    run.strike ? 'strike="sngStrike"' : '',
    run.letterSpacing !== 0 ? `spc="${pxToCentipoints(run.letterSpacing, emuPerPx)}"` : '',
    'dirty="0"',
  ]
    .filter(Boolean)
    .join(' ');
  const alpha = run.alpha < 1 ? `<a:alpha val="${alphaAttr(run.alpha)}"/>` : '';
  const colour = /^[0-9A-Fa-f]{6}$/.test(run.color) ? run.color.toUpperCase() : '000000';
  const face = xmlEscape(font.typeface);
  return `<${tag} ${attrs}><a:solidFill><a:srgbClr val="${colour}">${alpha}</a:srgbClr></a:solidFill><a:latin typeface="${face}"/><a:ea typeface="${face}"/><a:cs typeface="${face}"/></${tag}>`;
}

const ALIGN: Record<TextBox['align'], string> = { left: 'l', center: 'ctr', right: 'r', justify: 'just' };
const ANCHOR: Record<TextBox['valign'], string> = { top: 't', middle: 'ctr', bottom: 'b' };

export function paragraphXml(paragraph: Paragraph, box: TextBox, emuPerPx: number): string {
  const spacing: string[] = [];
  if (paragraph.style.lineHeight !== null && paragraph.style.lineHeight > 0) {
    spacing.push(`<a:lnSpc><a:spcPts val="${Math.min(158400, pxToCentipoints(paragraph.style.lineHeight, emuPerPx))}"/></a:lnSpc>`);
  }
  spacing.push('<a:spcBef><a:spcPts val="0"/></a:spcBef>');
  spacing.push(`<a:spcAft><a:spcPts val="${Math.min(158400, Math.max(0, pxToCentipoints(box.paragraphSpacing, emuPerPx)))}"/></a:spcAft>`);
  // Figma hangs list text by one and a half times the font size for each level of nesting.
  const listed = paragraph.style.list !== 'none';
  const hang = listed ? pxToEmu(paragraph.style.size * 1.5, emuPerPx) : 0;
  const margin = hang * Math.max(1, paragraph.style.indent);
  const bullet = !listed ? '<a:buNone/>' : paragraph.style.list === 'bullet' ? '<a:buFont typeface="Arial"/><a:buChar char="&#8226;"/>' : '<a:buFontTx/><a:buAutoNum type="arabicPeriod"/>';
  const props = `<a:pPr marL="${listed ? margin : 0}" indent="${listed ? -hang : 0}" algn="${ALIGN[box.align]}">${spacing.join('')}${bullet}</a:pPr>`;
  const body = paragraph.items
    .map((item) => (item.kind === 'break' ? `<a:br>${runProps('a:rPr', item.style, emuPerPx)}</a:br>` : `<a:r>${runProps('a:rPr', item.style, emuPerPx)}<a:t>${xmlEscape(item.text)}</a:t></a:r>`))
    .join('');
  // An empty paragraph still needs a size, or the blank line collapses to the default 18 pt.
  const end = paragraph.items.length === 0 ? runProps('a:endParaRPr', paragraph.style, emuPerPx) : '';
  return `<a:p>${props}${body}${end}</a:p>`;
}

/** One text layer as a text box shape. `id` must be unique on its slide. */
export function textBoxXml(box: TextBox, place: FramePlacement, id: number): string {
  const e = place.emuPerPx;
  const x = place.x + pxToEmu(box.x, e);
  const y = place.y + pxToEmu(box.y, e);
  const cx = Math.max(1, pxToEmu(box.width, e));
  const cy = Math.max(1, pxToEmu(box.height, e));
  const rot = rotationAttr(box.rotation);
  const paragraphs = splitParagraphs(box.runs);
  const body = paragraphs.length > 0 ? paragraphs.map((p) => paragraphXml(p, box, e)).join('') : '<a:p/>';
  return (
    `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${xmlEscape(box.name || 'Text')}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>` +
    `<p:spPr><a:xfrm${rot ? ` rot="${rot}"` : ''}><a:off x="${x}" y="${y}"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr>` +
    `<p:txBody><a:bodyPr wrap="${box.wrap ? 'square' : 'none'}" lIns="0" tIns="0" rIns="0" bIns="0" rtlCol="0" anchor="${ANCHOR[box.valign]}">${box.wrap ? '<a:noAutofit/>' : '<a:spAutoFit/>'}</a:bodyPr><a:lstStyle/>${body}</p:txBody></p:sp>`
  );
}

const NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
const DECL = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const EMPTY_TREE =
  '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>';

export interface DeckSlide {
  name: string;
  /** Frame size in px. Text boxes are measured in this space. */
  width: number;
  height: number;
  /** The frame as a PNG. */
  image: Uint8Array;
  texts: TextBox[];
}

export interface Deck {
  title: string;
  author: string;
  slides: DeckSlide[];
  /** ISO time for the file's properties. Defaults to now. */
  created?: string;
}

/** One slide: the frame's picture across its placement, then a text box per text layer on top. */
export function slideXml(slide: DeckSlide, size: SlideSize, imageRelId: string): string {
  const place = placeFrame(size, slide.width, slide.height);
  const picture =
    `<p:pic><p:nvPicPr><p:cNvPr id="2" name="${xmlEscape(slide.name || 'Frame')}"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr>` +
    `<p:blipFill><a:blip r:embed="${imageRelId}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>` +
    `<p:spPr><a:xfrm><a:off x="${place.x}" y="${place.y}"/><a:ext cx="${place.cx}" cy="${place.cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`;
  const texts = slide.texts.map((box, i) => textBoxXml(box, place, 3 + i)).join('');
  return `${DECL}<p:sld ${NS}><p:cSld name="${xmlEscape(slide.name)}"><p:spTree>${EMPTY_TREE}${picture}${texts}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`;
}

interface Rel {
  id: string;
  type: string;
  target: string;
}

export function relsXml(rels: ReadonlyArray<Rel>): string {
  const body = rels.map((r) => `<Relationship Id="${r.id}" Type="${r.type}" Target="${xmlEscape(r.target)}"/>`).join('');
  return `${DECL}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${body}</Relationships>`;
}

export function contentTypesXml(slideCount: number): string {
  const ct = 'application/vnd.openxmlformats-officedocument';
  const overrides = [
    ['/ppt/presentation.xml', `${ct}.presentationml.presentation.main+xml`],
    ['/ppt/slideMasters/slideMaster1.xml', `${ct}.presentationml.slideMaster+xml`],
    ['/ppt/slideLayouts/slideLayout1.xml', `${ct}.presentationml.slideLayout+xml`],
    ['/ppt/theme/theme1.xml', `${ct}.theme+xml`],
    ['/docProps/core.xml', 'application/vnd.openxmlformats-package.core-properties+xml'],
    ['/docProps/app.xml', `${ct}.extended-properties+xml`],
  ];
  for (let i = 1; i <= slideCount; i++) overrides.push([`/ppt/slides/slide${i}.xml`, `${ct}.presentationml.slide+xml`]);
  return (
    `${DECL}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Default Extension="png" ContentType="image/png"/>' +
    overrides.map(([part, type]) => `<Override PartName="${part}" ContentType="${type}"/>`).join('') +
    '</Types>'
  );
}

export function presentationXml(size: SlideSize, slideCount: number): string {
  let ids = '';
  // Slide ids start at 256. Relationship ids 1 and 2 are the master and the theme.
  for (let i = 0; i < slideCount; i++) ids += `<p:sldId id="${256 + i}" r:id="rId${3 + i}"/>`;
  return (
    `${DECL}<p:presentation ${NS} saveSubsetFonts="1">` +
    '<p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>' +
    `<p:sldIdLst>${ids}</p:sldIdLst>` +
    `<p:sldSz cx="${size.cx}" cy="${size.cy}"/><p:notesSz cx="6858000" cy="9144000"/>` +
    '</p:presentation>'
  );
}

const levelStyle = (size: number, font: string) => `<a:lvl1pPr marL="0" indent="0" algn="l"><a:buNone/><a:defRPr sz="${size}"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="${font}"/></a:defRPr></a:lvl1pPr>`;

export function slideMasterXml(): string {
  return (
    `${DECL}<p:sldMaster ${NS}><p:cSld><p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg><p:spTree>${EMPTY_TREE}</p:spTree></p:cSld>` +
    '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>' +
    '<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst>' +
    `<p:txStyles><p:titleStyle>${levelStyle(4400, '+mj-lt')}</p:titleStyle><p:bodyStyle>${levelStyle(1800, '+mn-lt')}</p:bodyStyle><p:otherStyle>${levelStyle(1800, '+mn-lt')}</p:otherStyle></p:txStyles>` +
    '</p:sldMaster>'
  );
}

export function slideLayoutXml(): string {
  return `${DECL}<p:sldLayout ${NS} type="blank" preserve="1"><p:cSld name="Blank"><p:spTree>${EMPTY_TREE}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`;
}

export function themeXml(): string {
  const colours: Array<[string, string]> = [
    ['dk1', '000000'],
    ['lt1', 'FFFFFF'],
    ['dk2', '44546A'],
    ['lt2', 'E7E6E6'],
    ['accent1', '4472C4'],
    ['accent2', 'ED7D31'],
    ['accent3', 'A5A5A5'],
    ['accent4', 'FFC000'],
    ['accent5', '5B9BD5'],
    ['accent6', '70AD47'],
    ['hlink', '0563C1'],
    ['folHlink', '954F72'],
  ];
  const fill = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>';
  const line = (w: number) => `<a:ln w="${w}" cap="flat" cmpd="sng" algn="ctr">${fill}<a:prstDash val="solid"/></a:ln>`;
  const font = '<a:latin typeface="Arial"/><a:ea typeface=""/><a:cs typeface=""/>';
  return (
    `${DECL}<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Pegboard"><a:themeElements>` +
    `<a:clrScheme name="Pegboard">${colours.map(([name, hex]) => `<a:${name}><a:srgbClr val="${hex}"/></a:${name}>`).join('')}</a:clrScheme>` +
    `<a:fontScheme name="Pegboard"><a:majorFont>${font}</a:majorFont><a:minorFont>${font}</a:minorFont></a:fontScheme>` +
    `<a:fmtScheme name="Pegboard"><a:fillStyleLst>${fill}${fill}${fill}</a:fillStyleLst>` +
    `<a:lnStyleLst>${line(6350)}${line(12700)}${line(19050)}</a:lnStyleLst>` +
    '<a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst>' +
    `<a:bgFillStyleLst>${fill}${fill}${fill}</a:bgFillStyleLst></a:fmtScheme>` +
    '</a:themeElements></a:theme>'
  );
}

export function corePropsXml(title: string, author: string, created: string): string {
  const stamp = xmlEscape(created);
  return (
    `${DECL}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">` +
    `<dc:title>${xmlEscape(title)}</dc:title><dc:creator>${xmlEscape(author)}</dc:creator><cp:lastModifiedBy>${xmlEscape(author)}</cp:lastModifiedBy>` +
    `<dcterms:created xsi:type="dcterms:W3CDTF">${stamp}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${stamp}</dcterms:modified>` +
    '</cp:coreProperties>'
  );
}

export function appPropsXml(slideCount: number): string {
  return `${DECL}<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Pegboard Export</Application><Slides>${slideCount}</Slides><PresentationFormat>Custom</PresentationFormat></Properties>`;
}

export interface PackagePart {
  path: string;
  data: string | Uint8Array;
}

/** Every part of the package, in the order it is zipped. [Content_Types].xml comes first, as readers expect. */
export function pptxParts(deck: Deck): PackagePart[] {
  if (deck.slides.length === 0) throw new Error('A deck needs at least one slide.');
  const count = deck.slides.length;
  const size = slideSize(deck.slides[0].width, deck.slides[0].height);
  const created = (deck.created || new Date().toISOString()).replace(/\.\d+Z$/, 'Z');
  const parts: PackagePart[] = [
    { path: '[Content_Types].xml', data: contentTypesXml(count) },
    {
      path: '_rels/.rels',
      data: relsXml([
        { id: 'rId1', type: `${REL}/officeDocument`, target: 'ppt/presentation.xml' },
        { id: 'rId2', type: 'http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties', target: 'docProps/core.xml' },
        { id: 'rId3', type: `${REL}/extended-properties`, target: 'docProps/app.xml' },
      ]),
    },
    { path: 'docProps/core.xml', data: corePropsXml(deck.title, deck.author, created) },
    { path: 'docProps/app.xml', data: appPropsXml(count) },
    { path: 'ppt/presentation.xml', data: presentationXml(size, count) },
    {
      path: 'ppt/_rels/presentation.xml.rels',
      data: relsXml(
        [
          { id: 'rId1', type: `${REL}/slideMaster`, target: 'slideMasters/slideMaster1.xml' },
          { id: 'rId2', type: `${REL}/theme`, target: 'theme/theme1.xml' },
        ].concat(deck.slides.map((_s, i) => ({ id: `rId${3 + i}`, type: `${REL}/slide`, target: `slides/slide${i + 1}.xml` }))),
      ),
    },
    { path: 'ppt/theme/theme1.xml', data: themeXml() },
    { path: 'ppt/slideMasters/slideMaster1.xml', data: slideMasterXml() },
    {
      path: 'ppt/slideMasters/_rels/slideMaster1.xml.rels',
      data: relsXml([
        { id: 'rId1', type: `${REL}/slideLayout`, target: '../slideLayouts/slideLayout1.xml' },
        { id: 'rId2', type: `${REL}/theme`, target: '../theme/theme1.xml' },
      ]),
    },
    { path: 'ppt/slideLayouts/slideLayout1.xml', data: slideLayoutXml() },
    { path: 'ppt/slideLayouts/_rels/slideLayout1.xml.rels', data: relsXml([{ id: 'rId1', type: `${REL}/slideMaster`, target: '../slideMasters/slideMaster1.xml' }]) },
  ];
  deck.slides.forEach((slide, i) => {
    const n = i + 1;
    parts.push({ path: `ppt/slides/slide${n}.xml`, data: slideXml(slide, size, 'rId2') });
    parts.push({
      path: `ppt/slides/_rels/slide${n}.xml.rels`,
      data: relsXml([
        { id: 'rId1', type: `${REL}/slideLayout`, target: '../slideLayouts/slideLayout1.xml' },
        { id: 'rId2', type: `${REL}/image`, target: `../media/image${n}.png` },
      ]),
    });
    parts.push({ path: `ppt/media/image${n}.png`, data: slide.image });
  });
  return parts;
}

/** The finished .pptx. XML is deflated; PNG media is stored, since it is compressed already. */
export function buildPptx(deck: Deck): Uint8Array {
  const tree: Zippable = {};
  for (const part of pptxParts(deck)) {
    tree[part.path] = typeof part.data === 'string' ? [strToU8(part.data), { level: 6 }] : [part.data, { level: 0 }];
  }
  return zipSync(tree);
}

export function pptxFileName(title: string, firstFrame: string): string {
  return `${fileBase(title, firstFrame, 'slides')}.pptx`;
}

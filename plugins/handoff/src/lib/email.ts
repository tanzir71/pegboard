// Email, pure side: writes table-based HTML with inline styles from a snapshot.
// Auto-layout becomes nested tables, wide rows become columns that stack on a phone, text stays live, layers named
// button or btn become real buttons, and whatever a table cannot express is listed for export as a PNG.
import { contrastRatio, escapeHtml, kebabCase, num, pluralize, rgbToHex, words, type RGB } from '@ofp/shared';
import { DarkClasses, darkInk, darkPage, darkSurface, darkValue, groundFrom, type DarkRole, type Ground } from './emailDark';
import { altFor } from './semantics';
import { blankLayout, blankNode, cornersEqual, eachNode, hasImageFill, hasStroke, lineAsBox, sidesEqual, topSolid, wholeDecoration, type SnapNode, type SnapPaint, type SnapRun, type SnapSides, type SnapText, type SnapVariable } from './snapshot';

/** Wider than this and most mail clients show a horizontal scrollbar. */
export const MAX_EMAIL_WIDTH = 640;
/** Gmail cuts a message off past this many bytes of HTML. */
export const GMAIL_LIMIT = 102 * 1024;
/** A row wider than this does not fit across a phone. */
const PHONE_WIDTH = 340;
/** Narrower than this is an icon or a thumbnail, which stays beside its text. */
const COLUMN_WIDTH = 100;
/** Space between columns once they are stacked. */
const STACK_GAP = 16;

export interface EmailOptions {
  /** The grey preview line a mail client shows after the subject. */
  preheader: string;
  /** Layer id to the address it opens, for buttons, pictures and text. Wins over the link on the layer. */
  links: Record<string, string>;
  /** Colour around the email, "#RRGGBB". */
  background: string;
  title: string;
  /** Layer id to the description of its picture. */
  alts?: Record<string, string>;
  /** Row id to whether its columns stack on a phone. Rows not listed decide by their width. */
  stack?: Record<string, boolean>;
  /** Write dark mode colours. */
  dark?: boolean;
  /** The variables of the snapshot, for colours that have a dark mode of their own. */
  variables?: ReadonlyArray<SnapVariable>;
}

export const DEFAULT_EMAIL_OPTIONS: EmailOptions = { preheader: '', links: {}, background: '#F1F3F5', title: 'Email' };

export interface EmailImage {
  /** The layer to export. */
  id: string;
  /** Path inside the zip, such as "images/logo.png". */
  file: string;
  alt: string;
  /** Size in CSS pixels. The export is twice this. */
  width: number;
  height: number;
  /** The address it opens, when it has one. */
  link?: string;
  /** Why a layer that holds text had to become a picture. */
  reason?: string;
}

export interface EmailButton {
  id: string;
  label: string;
  /** The address found on the layer itself. */
  link?: string;
}

export interface EmailRow {
  id: string;
  name: string;
  columns: number;
  stacks: boolean;
}

export interface EmailResult {
  html: string;
  images: EmailImage[];
  /** Everything a person can press that is not a picture: buttons first come first served, then linked text. */
  buttons: EmailButton[];
  /** Rows with columns wide enough to stack. */
  rows: EmailRow[];
  /** Width of the centred container in pixels. */
  width: number;
  /** Text layers written as live text. */
  liveText: number;
  /** Colours that switch in dark mode. */
  darkColours: number;
  /** Size of the HTML in bytes. */
  bytes: number;
  /** True when the frame has no auto-layout and went out as one image. */
  wholeImage: boolean;
  /** Fonts that are not on every device, each with the one that takes over. */
  fonts: Array<{ family: string; fallback: string }>;
  /** What was simplified or left out, in sentences. */
  notes: string[];
}

type Role = 'box' | 'text' | 'spacer' | 'button' | 'image';
type Align = 'left' | 'center' | 'right';

interface Ctx {
  o: EmailOptions;
  images: EmailImage[];
  buttons: EmailButton[];
  rows: EmailRow[];
  names: Record<string, number>;
  liveText: number;
  notes: string[];
  dark: DarkClasses | null;
  ground: Ground;
  /** The address of the box around what is being written, which its text and pictures take over. */
  link: string;
  /** Design pixels to email pixels, for a frame wider than an email can be. */
  scale: number;
  families: string[];
  /** Which phone rules the markup ended up using. */
  phone: Record<string, boolean>;
}

const TABLE = 'role="presentation" cellpadding="0" cellspacing="0" border="0"';
const px = (v: number) => `${num(v, 2)}px`;
const attr = (v: string) => escapeHtml(v);
const pad = (lines: string[], levels = 1) => lines.map((l) => '  '.repeat(levels) + l);
const plural = (n: number, one: string) => pluralize(n, one);

function note(ctx: Ctx, text: string): void {
  if (ctx.notes.indexOf(text) === -1) ctx.notes.push(text);
}

/** True for layers named like a button: "Button / Primary", "btn-buy", "SubmitButton". */
export function isButtonName(name: string): boolean {
  return words(name).some((w) => w === 'button' || w === 'btn');
}

/** Figma names a text layer after its words, so "Press the button" says nothing about what the layer is. */
const ownName = (node: SnapNode) => (node.text && node.text.characters.replace(/\s+/g, ' ').indexOf(node.name.replace(/\s+/g, ' ').trim()) === 0 ? '' : node.name);

/** True for text named like a link: "Link / Unsubscribe". */
const isLink = (node: SnapNode) => words(ownName(node)).indexOf('link') !== -1;

/** A web, mail or phone address written into a layer name: "Logo https://example.com". */
export function linkInName(name: string): string {
  const hit = /(https?:\/\/|mailto:|tel:)[^\s"'<>]+/i.exec(name);
  return hit ? hit[0] : '';
}

/** The design font first, then fonts every mail client has. */
export function emailFontStack(family: string): string {
  const clean = family.replace(/['"]/g, '');
  if (/mono|code|courier|consol/i.test(clean)) return `'${clean}', 'Courier New', Courier, monospace`;
  if (/serif|georgia|times|garamond|playfair|merriweather|baskerville|caslon|didot|bodoni/i.test(clean) && !/sans/i.test(clean)) return `'${clean}', Georgia, 'Times New Roman', Times, serif`;
  return `'${clean}', Arial, Helvetica, sans-serif`;
}

/** The fonts of a stack that are on every device. Outlook gets these, because it falls back to Times on a font it lacks. */
const safeFonts = (family: string) => emailFontStack(family).split(', ').slice(1).join(', ');
const SAFE = /^(arial|helvetica|georgia|times|times new roman|courier|courier new|verdana|tahoma|trebuchet ms)$/i;

const solidOnly = (paints: ReadonlyArray<SnapPaint>) => paints.every((p) => p.kind === 'solid');

/** The first text layer with something in it, searching depth first. */
function firstText(node: SnapNode): SnapNode | null {
  if (node.kind === 'text') return node.text && node.text.characters.trim() !== '' ? node : null;
  for (const child of node.children) {
    const hit = firstText(child);
    if (hit) return hit;
  }
  return null;
}

/** The words inside a layer, for a mail client that cannot show its picture. */
function wordsIn(node: SnapNode): string {
  const all: string[] = [];
  eachNode(node, (n) => {
    if (n.text) all.push(n.text.characters);
  });
  const text = all.join(' ').replace(/\s+/g, ' ').trim();
  return text.length > 200 ? `${text.slice(0, 200).replace(/\s+\S*$/, '')}…` : text;
}

function holdsButton(node: SnapNode): boolean {
  return node.children.some((c) => (c.kind !== 'text' && isButtonName(c.name)) || holdsButton(c));
}

/** A frame named like a button with a label in it. A "Button group" that holds buttons is a container, not a button. */
function isButtonFrame(node: SnapNode): boolean {
  return node.kind === 'frame' && isButtonName(node.name) && solidOnly(node.fills) && firstText(node) !== null && !holdsButton(node);
}

/** Children on the same line, for a layout that runs over several lines. Null when they overlap in a way rows cannot show. */
function linesOf(node: SnapNode): SnapNode[][] | null {
  const lines: SnapNode[][] = [];
  const sorted = node.children.slice().sort((a, b) => a.y - b.y || a.x - b.x);
  for (const child of sorted) {
    const line = lines[lines.length - 1];
    if (!line || child.y >= Math.max(...line.map((c) => c.y + c.height)) - 0.5) lines.push([child]);
    else line.push(child);
  }
  for (const line of lines) {
    line.sort((a, b) => a.x - b.x);
    for (let i = 1; i < line.length; i++) if (line[i].x < line[i - 1].x + line[i - 1].width - 0.5) return null;
  }
  return lines;
}

/** Why a layer cannot be written with tables, or '' when it can. */
function obstacle(node: SnapNode): string {
  if (node.rotation !== 0) return 'It is turned';
  if (node.blend !== 'normal') return 'It has a blend mode';
  if (node.kind === 'text') {
    const top = node.fills[node.fills.length - 1];
    return top && top.kind !== 'solid' ? 'Its text has a gradient' : '';
  }
  if (isButtonFrame(node)) return '';
  if (node.opacity < 1) return 'It is see-through';
  if (hasImageFill(node)) return 'It has a picture behind it';
  if (!solidOnly(node.fills)) return 'It has a gradient';
  if (node.kind === 'rect' || (node.kind === 'frame' && node.children.length === 0)) return '';
  if (node.kind === 'group') return 'It is a group';
  if (node.kind !== 'frame') return 'It is a drawing';
  if (node.layout.mode === 'none') return 'It has no auto-layout';
  if (node.children.some((c) => c.absolute)) return 'It has layers on top of each other';
  if ((node.layout.wrap || node.layout.mode === 'grid') && linesOf(node) === null) return 'Its cells span several rows';
  return '';
}

/** How a layer is written. Anything a table cannot express becomes an image. */
function roleOf(node: SnapNode): Role {
  if (obstacle(node) !== '') return 'image';
  if (node.kind === 'text') return isButtonName(ownName(node)) ? 'button' : 'text';
  if (isButtonFrame(node)) return 'button';
  return node.kind === 'rect' || node.children.length === 0 ? 'spacer' : 'box';
}

/** A wrapping row or a grid as a column of plain rows, which is what a table can hold. */
function asLines(node: SnapNode): SnapNode {
  if (!node.layout.wrap && node.layout.mode !== 'grid') return node;
  const lines = linesOf(node) || [];
  const side = node.layout.padding;
  const rows = lines.map((line, i): SnapNode => {
    const y = Math.min(...line.map((c) => c.y));
    const height = Math.max(...line.map((c) => c.y + c.height)) - y;
    return blankNode({
      id: `${node.id}/${i + 1}`,
      name: `${node.name}, line ${i + 1}`,
      x: side.left,
      y,
      width: node.width - side.left - side.right,
      height,
      sizing: { horizontal: 'fill', vertical: 'hug' },
      layout: { ...blankLayout(), mode: 'row', gap: node.layout.gap },
      children: line.map((c) => ({ ...c, x: c.x - side.left, y: c.y - y })),
    });
  });
  return { ...node, layout: { ...node.layout, mode: 'column', wrap: false, justify: 'start', align: 'start' }, children: rows };
}

const variablesOf = (ctx: Ctx) => ctx.o.variables || [];

/** A solid colour as hex, with the class that changes it at night. */
function shade(paints: ReadonlyArray<SnapPaint>, role: DarkRole, ctx: Ctx, on: Ground = ctx.ground): { hex: string; cls: string; ground: Ground } | null {
  const solid = topSolid(paints);
  if (!solid) return null;
  if (solid.color.a < 1) note(ctx, 'Translucent colours are written as solid: mail clients do not blend reliably.');
  const light: RGB = { r: solid.color.r, g: solid.color.g, b: solid.color.b };
  const dark = darkValue(solid.variable, variablesOf(ctx)) || (role === 'bg' ? darkSurface(light, on) : darkInk(light, on));
  return { hex: rgbToHex(light), cls: ctx.dark ? ctx.dark.use(role, light, dark) : '', ground: { light, dark } };
}

function paddingCss(p: SnapSides): string | null {
  if (p.top === 0 && p.right === 0 && p.bottom === 0 && p.left === 0) return null;
  if (sidesEqual(p)) return px(p.top);
  if (p.top === p.bottom && p.left === p.right) return `${px(p.top)} ${px(p.left)}`;
  return `${px(p.top)} ${px(p.right)} ${px(p.bottom)} ${px(p.left)}`;
}

const classAttr = (names: string[]) => {
  const list = names.filter(Boolean);
  return list.length > 0 ? ` class="${list.join(' ')}"` : '';
};

interface Look {
  attrs: string;
  style: string[];
  classes: string[];
  /** What the children sit on. */
  ground: Ground;
  fill: string;
  line: { color: string; width: number } | null;
}

/** Background, border and radius of a box, as inline declarations plus the bgcolor attribute old clients read. */
function surface(node: SnapNode, ctx: Ctx): Look {
  const out: Look = { attrs: '', style: [], classes: [], ground: ctx.ground, fill: '', line: null };
  const bg = shade(node.fills, 'bg', ctx);
  if (bg) {
    out.attrs += ` bgcolor="${bg.hex}"`;
    out.style.push(`background-color:${bg.hex}`);
    out.classes.push(bg.cls);
    out.ground = bg.ground;
    out.fill = bg.hex;
  }
  if (node.stroke && hasStroke(node)) {
    const color = shade(node.stroke.paints, 'bd', ctx);
    if (color) {
      const line = node.stroke.dashed ? 'dashed' : 'solid';
      const w = node.stroke.weights;
      out.classes.push(color.cls);
      out.line = { color: color.hex, width: Math.max(w.top, w.right, w.bottom, w.left) };
      if (sidesEqual(w)) out.style.push(`border:${px(w.top)} ${line} ${color.hex}`);
      else {
        if (w.top > 0) out.style.push(`border-top:${px(w.top)} ${line} ${color.hex}`);
        if (w.right > 0) out.style.push(`border-right:${px(w.right)} ${line} ${color.hex}`);
        if (w.bottom > 0) out.style.push(`border-bottom:${px(w.bottom)} ${line} ${color.hex}`);
        if (w.left > 0) out.style.push(`border-left:${px(w.left)} ${line} ${color.hex}`);
      }
    } else {
      note(ctx, 'Gradient strokes are left out.');
    }
  }
  const r = node.radius;
  if (!cornersEqual(r)) out.style.push(`border-radius:${[r.tl, r.tr, r.br, r.bl].map(px).join(' ')}`);
  else if (r.tl > 0) out.style.push(`border-radius:${px(r.tl)}`);
  if (node.effects.length > 0) note(ctx, 'Shadows and blurs are left out: most mail clients do not draw them.');
  return out;
}

type Font = Pick<SnapRun, 'fontFamily' | 'fontWeight' | 'italic' | 'fontSize' | 'lineHeight' | 'letterSpacing' | 'textCase' | 'decoration'>;
const CASES: Record<SnapText['textCase'], string> = { none: 'none', upper: 'uppercase', lower: 'lowercase', title: 'capitalize', 'small-caps': 'none' };
const lineHeight = (t: Font) => (t.lineHeight.unit === 'px' ? px(t.lineHeight.value) : t.lineHeight.unit === 'percent' ? `${num(t.lineHeight.value, 2)}%` : 'normal');
const spacing = (t: Font) => (t.letterSpacing.value === 0 ? 'normal' : t.letterSpacing.unit === 'px' ? px(t.letterSpacing.value) : `${num(t.letterSpacing.value / 100, 4)}em`);

function useFont(family: string, ctx: Ctx): void {
  if (ctx.families.indexOf(family) === -1) ctx.families.push(family);
}

function fontStyle(node: SnapNode, ctx: Ctx, link: boolean): { style: string[]; cls: string } {
  const t = node.text;
  if (!t) return { style: [], cls: '' };
  useFont(t.fontFamily, ctx);
  const style = [`font-family:${emailFontStack(t.fontFamily)}`, `font-size:${px(t.fontSize)}`];
  if (t.lineHeight.unit !== 'auto') style.push(`line-height:${lineHeight(t)}`);
  style.push(`font-weight:${t.fontWeight}`);
  if (t.italic) style.push('font-style:italic');
  if (t.letterSpacing.value !== 0) style.push(`letter-spacing:${spacing(t)}`);
  if (CASES[t.textCase] !== 'none') style.push(`text-transform:${CASES[t.textCase]}`);
  const color = shade(node.fills, 'tx', ctx);
  if (color) style.push(`color:${color.hex}`);
  const line = wholeDecoration(t);
  if (link) style.push(`text-decoration:${line === 'underline' ? 'underline' : 'none'}`);
  else if (line === 'underline') style.push('text-decoration:underline');
  else if (line === 'strikethrough') style.push('text-decoration:line-through');
  return { style, cls: color ? color.cls : '' };
}

const textHtml = (s: string) => escapeHtml(s).replace(/\r\n|\r|\n|\u2028/g, '<br>');

/** An address that is safe to write. Merge tags such as {{unsubscribe}} pass through as typed, script and data addresses never do. */
function safeLink(link: string, ctx: Ctx): string {
  if (/^\s*(javascript|vbscript|data):/i.test(link)) {
    note(ctx, 'A link that would run a script was replaced with #.');
    return '#';
  }
  return attr(link.trim());
}

/** What a stretch of text sets differently from the layer around it. */
function runHtml(run: SnapRun, t: SnapText, node: SnapNode, ctx: Ctx, linked: boolean): string {
  const style: string[] = [];
  useFont(run.fontFamily, ctx);
  if (run.fontFamily !== t.fontFamily) style.push(`font-family:${emailFontStack(run.fontFamily)}`);
  if (run.fontSize !== t.fontSize) style.push(`font-size:${px(run.fontSize)}`);
  if (lineHeight(run) !== lineHeight(t)) style.push(`line-height:${lineHeight(run)}`);
  if (run.fontWeight !== t.fontWeight) style.push(`font-weight:${run.fontWeight}`);
  if (run.italic !== t.italic) style.push(`font-style:${run.italic ? 'italic' : 'normal'}`);
  if (spacing(run) !== spacing(t)) style.push(`letter-spacing:${spacing(run)}`);
  if (run.textCase !== t.textCase) style.push(`text-transform:${CASES[run.textCase]}`);
  const own = shade(run.fill ? [run.fill] : node.fills, 'tx', ctx);
  const base = shade(node.fills, 'tx', ctx);
  const link = linked ? '' : run.link || '';
  // A link has a colour of its own in every client, so its colour is always written.
  const recolour = own !== null && (link !== '' || !base || own.hex !== base.hex);
  if (own && recolour) style.push(`color:${own.hex}`);
  if (link !== '' || run.decoration !== wholeDecoration(t)) style.push(`text-decoration:${run.decoration === 'underline' ? 'underline' : run.decoration === 'strikethrough' ? 'line-through' : 'none'}`);
  const cls = classAttr([own && recolour ? own.cls : '']);
  if (link !== '') return `<a href="${safeLink(link, ctx)}" target="_blank"${cls} style="${style.join('; ')};">${textHtml(run.characters)}</a>`;
  return style.length > 0 ? `<span${cls} style="${style.join('; ')};">${textHtml(run.characters)}</span>` : textHtml(run.characters);
}

/** The words of a layer, cut into paragraphs of runs. */
function paragraphs(t: SnapText): SnapRun[][] {
  const runs: SnapRun[] = t.runs && t.runs.length > 0 ? t.runs : [{ ...t }];
  const out: SnapRun[][] = [[]];
  for (const run of runs) {
    run.characters.split(/\r\n|\r|\n/).forEach((part, i) => {
      if (i > 0) out.push([]);
      if (part !== '') out[out.length - 1].push({ ...run, characters: part });
    });
  }
  return out;
}

function imageFile(node: SnapNode, ctx: Ctx): string {
  const base = kebabCase(node.name.replace(linkInName(node.name), '')) || 'image';
  const seen = ctx.names[base] || 0;
  ctx.names[base] = seen + 1;
  return `images/${seen === 0 ? base : `${base}-${seen + 1}`}.png`;
}

/** The address on the layer itself: a prototype link, or one written into its name. */
const ownLink = (node: SnapNode) => node.link || linkInName(node.name);

function linkFor(node: SnapNode, ctx: Ctx): string {
  const typed = ctx.o.links[node.id];
  return (typed !== undefined && typed.trim() !== '' ? typed : ownLink(node) || ctx.link).trim();
}

function renderImage(node: SnapNode, ctx: Ctx, align: Align, fluid: boolean, linked = false): string[] {
  const file = imageFile(node, ctx);
  const width = Math.max(1, Math.round(node.width));
  const height = Math.max(1, Math.round(node.height));
  const typed = ctx.o.alts ? ctx.o.alts[node.id] : undefined;
  const alt = (typed !== undefined ? typed : (node.alt === undefined && wordsIn(node)) || altFor({ ...node, name: node.name.replace(linkInName(node.name), '') })).trim();
  const link = linked ? '' : linkFor(node, ctx);
  const image: EmailImage = { id: node.id, file, alt, width, height };
  if (link) image.link = link;
  if (firstText(node)) image.reason = obstacle(node);
  ctx.images.push(image);
  const fill = node.children.length === 0 ? topSolid(node.fills) : null;
  if (ctx.dark && node.kind === 'vector' && fill && contrastRatio(fill.color, ctx.ground.light) >= 3 && contrastRatio(fill.color, ctx.ground.dark) < 1.6) note(ctx, `"${node.name}" is a dark picture and nearly disappears in dark mode. Give it a light outline or a background.`);
  const style = ['display:block', 'border:0', 'outline:none', 'text-decoration:none'];
  // Fluid images shrink with the email on a narrow screen; the width attribute keeps Outlook at the design size.
  style.push(fluid ? 'width:100%' : `width:${width}px`, fluid ? `max-width:${width}px` : 'max-width:100%', 'height:auto');
  if (align === 'center') style.push('margin:0 auto');
  else if (align === 'right') style.push('margin-left:auto');
  if (fluid) ctx.phone.fluid = true;
  const img = `<img src="${file}" width="${width}" height="${height}" alt="${attr(alt)}"${classAttr([fluid ? 'fluid' : ''])} style="${style.join('; ')};">`;
  return [link ? `<a href="${safeLink(link, ctx)}" target="_blank" style="text-decoration:none;">${img}</a>` : img];
}

function href(node: SnapNode, label: string, ctx: Ctx): string {
  const own = ownLink(node) || ctx.link;
  const button: EmailButton = { id: node.id, label };
  if (own) button.link = own;
  ctx.buttons.push(button);
  return safeLink(linkFor(node, ctx) || '#', ctx);
}

function tableAlign(align: Align): string {
  return align === 'left' ? '' : ` align="${align}"`;
}

/** width attribute and style for a table that holds one layer. */
function tableWidth(node: SnapNode): string {
  if (node.sizing.horizontal === 'fill') return ' width="100%"';
  if (node.sizing.horizontal === 'fixed') {
    const w = Math.round(node.width);
    return ` width="${w}" style="width:100%; max-width:${w}px;"`;
  }
  return '';
}

/** The shape Outlook on Windows draws, because it ignores padding on links and round corners. */
function vmlButton(node: SnapNode, text: SnapNode, link: string, look: Look, color: string): string[] {
  const t = text.text as SnapText;
  const width = Math.round(node.width);
  const height = Math.round(node.height);
  const arc = Math.min(50, Math.round((node.radius.tl / Math.max(1, Math.min(width, height))) * 100));
  const shape = arc > 0 ? 'v:roundrect' : 'v:rect';
  const line = look.line ? `strokecolor="${look.line.color}" strokeweight="${px(look.line.width)}"` : 'stroke="f"';
  return [
    '<!--[if mso]>',
    `<${shape} xmlns:v="urn:schemas-microsoft-com:vml" xmlns:w="urn:schemas-microsoft-com:office:word" href="${link}" style="height:${height}px; v-text-anchor:middle; width:${width}px;"${arc > 0 ? ` arcsize="${arc}%"` : ''} ${line} ${look.fill ? `fillcolor="${look.fill}"` : 'filled="f"'}>`,
    '  <w:anchorlock/>',
    `  <center style="color:${color}; font-family:${safeFonts(t.fontFamily)}; font-size:${px(t.fontSize)}; font-weight:${t.fontWeight >= 600 ? 'bold' : 'normal'};">${textHtml(t.characters)}</center>`,
    `</${shape}>`,
    '<![endif]-->',
  ];
}

function renderButton(node: SnapNode, ctx: Ctx, align: Align): string[] {
  if (node.kind === 'text' && node.text) {
    const label = node.text.characters;
    const font = fontStyle(node, ctx, true);
    return [`<p style="margin:0;"><a href="${href(node, label.trim(), ctx)}" target="_blank"${classAttr([font.cls])} style="${font.style.join('; ')};">${textHtml(label)}</a></p>`];
  }
  const text = firstText(node) as SnapNode;
  const label = text.text ? text.text.characters : node.name;
  const look = surface(node, ctx);
  let padding = node.layout.padding;
  if (node.layout.mode === 'none') {
    // No auto-layout: read the padding off where the label sits.
    padding = { top: Math.max(0, text.y), left: Math.max(0, text.x), bottom: Math.max(0, node.height - text.y - text.height), right: Math.max(0, node.width - text.x - text.width) };
  }
  const before = ctx.ground;
  ctx.ground = look.ground;
  const font = fontStyle(text, ctx, true);
  ctx.ground = before;
  const color = topSolid(text.fills);
  const p = paddingCss(padding);
  // The padding is on the link and not on the cell, so the whole button can be pressed and not only its words.
  const wide = node.sizing.horizontal !== 'hug';
  const link = [wide ? 'display:block' : 'display:inline-block'].concat(p ? [`padding:${p}`] : [], font.style);
  if (node.children.length > 1 || text !== node.children[0]) note(ctx, 'Only the label of a button is written. Icons and other layers inside it are left out.');
  const to = href(node, label.trim(), ctx);
  return [
    ...vmlButton(node, text, to, look, color ? rgbToHex({ r: color.color.r, g: color.color.g, b: color.color.b }) : '#000000'),
    '<!--[if !mso]><!-->',
    `<table ${TABLE}${tableAlign(align)}${tableWidth(node)}>`,
    '  <tr>',
    `    <td align="center"${look.attrs}${classAttr(look.classes)} style="${look.style.join('; ')};">`.replace(' style=";"', ''),
    `      <a href="${to}" target="_blank"${classAttr([font.cls])} style="${link.join('; ')};">${textHtml(label)}</a>`,
    '    </td>',
    '  </tr>',
    '</table>',
    '<!--<![endif]-->',
  ];
}

function renderSpacer(node: SnapNode, ctx: Ctx, align: Align): string[] {
  const look = surface(node, ctx);
  const h = Math.max(1, Math.round(node.height));
  const style = [`height:${h}px`, 'font-size:0', 'line-height:0'].concat(look.style);
  return [`<table ${TABLE}${tableAlign(align)}${tableWidth(node)}>`, '  <tr>', `    <td height="${h}"${look.attrs}${classAttr(look.classes)} style="${style.join('; ')};">&nbsp;</td>`, '  </tr>', '</table>'];
}

function renderText(node: SnapNode, ctx: Ctx): string[] {
  const t = node.text as SnapText;
  ctx.liveText++;
  const typed = (ctx.o.links[node.id] || '').trim();
  const whole = typed || ownLink(node) || ctx.link;
  const align = t.alignH !== 'left' ? [`text-align:${t.alignH}`] : [];
  if (whole || isLink(node)) {
    const font = fontStyle(node, ctx, true);
    return [`<p style="${['margin:0'].concat(align).join('; ')};"><a href="${href(node, t.characters.trim(), ctx)}" target="_blank"${classAttr([font.cls])} style="${font.style.join('; ')};">${paragraphs(t).map((line) => line.map((r) => runHtml(r, t, node, ctx, true)).join('')).join('<br>')}</a></p>`];
  }
  const font = fontStyle(node, ctx, false);
  const style = font.style.concat(align);
  const lines = paragraphs(t).map((line) => line.map((r) => runHtml(r, t, node, ctx, false)).join(''));
  if (t.list) {
    const tag = t.list === 'ordered' ? 'ol' : 'ul';
    const items = lines.filter((l) => l !== '').map((l) => `  <li>${l}</li>`);
    return [`<${tag}${classAttr([font.cls])} style="${['margin:0 0 0 24px', 'padding:0'].concat(style).join('; ')};">`, ...items, `</${tag}>`];
  }
  return [`<p${classAttr([font.cls])} style="${['margin:0'].concat(style).join('; ')};">${lines.join('<br>')}</p>`];
}

interface Cell {
  attrs: string;
  content: string[];
}

function writeCells(tableAttrs: string, cells: Cell[], direction: 'row' | 'column'): string[] {
  const out = [`<table ${TABLE}${tableAttrs}>`];
  const cell = (c: Cell, depth: number) => {
    if (c.content.length === 1) out.push(`${'  '.repeat(depth)}<td${c.attrs}>${c.content[0]}</td>`);
    else out.push(`${'  '.repeat(depth)}<td${c.attrs}>`, ...pad(c.content, depth + 1), `${'  '.repeat(depth)}</td>`);
  };
  if (direction === 'row') {
    out.push('  <tr>');
    for (const c of cells) cell(c, 2);
    out.push('  </tr>');
  } else {
    for (const c of cells) {
      out.push('  <tr>');
      cell(c, 2);
      out.push('  </tr>');
    }
  }
  out.push('</table>');
  return out;
}

const crossAlign = (node: SnapNode): Align => (node.layout.align === 'center' ? 'center' : node.layout.align === 'end' ? 'right' : 'left');
const mainAlign = (node: SnapNode): Align => (node.layout.justify === 'center' ? 'center' : node.layout.justify === 'end' ? 'right' : 'left');
const vertical = (value: 'start' | 'center' | 'end' | 'baseline' | 'between'): string => (value === 'center' ? 'middle' : value === 'end' ? 'bottom' : value === 'baseline' ? 'baseline' : 'top');

/** The space Figma really left before a child, which also covers "auto" spacing. */
function gapBefore(children: SnapNode[], i: number, mode: 'row' | 'column'): number {
  if (i === 0) return 0;
  const prev = children[i - 1];
  const cur = children[i];
  const gap = mode === 'row' ? cur.x - (prev.x + prev.width) : cur.y - (prev.y + prev.height);
  return Math.max(0, Math.round(gap * 100) / 100);
}

/** True when a row holds real columns: two to six layers, none of them just an icon. */
function hasColumns(node: SnapNode): boolean {
  return node.layout.mode === 'row' && node.children.length > 1 && node.children.length <= 6 && node.children.every((c) => c.width >= COLUMN_WIDTH);
}

const taken = (node: SnapNode) => node.children.reduce((sum, c) => sum + c.width, 0) + (node.layout.justify === 'between' ? 0 : node.children.reduce((sum, _c, i) => sum + gapBefore(node.children, i, 'row'), 0));

/**
 * Columns that stack. Each is an inline block with a largest width, so a client that ignores media queries still drops
 * the second one onto its own line when both do not fit. Outlook on Windows gets a plain table around the same content.
 */
function renderColumns(node: SnapNode, ctx: Ctx): string[] {
  const kids = node.children;
  const valign = vertical(node.layout.align);
  const main = node.layout.justify === 'between' ? 'left' : mainAlign(node);
  ctx.phone.stack = true;
  const out: string[] = [`<div style="font-size:0; text-align:${main};">`, '<!--[if mso]>', `<table ${TABLE}${main === 'left' ? '' : ` align="${main}"`}><tr>`];
  kids.forEach((child, i) => {
    const gap = i < kids.length - 1 ? gapBefore(kids, i + 1, 'row') : 0;
    // Rounded down, or the last column would be a hair too wide to stay on the line.
    const width = Math.floor((child.width + gap) * ctx.scale * 100) / 100;
    const edge = gap * ctx.scale;
    out.push(`<td width="${Math.round(width)}" valign="${valign}">`, '<![endif]-->');
    out.push(`<div class="stack" style="display:inline-block; width:100%; max-width:${px(width)}; vertical-align:${valign};">`);
    const last = i === kids.length - 1;
    const attrs = `${classAttr([last ? '' : 'stack-gap'])}${edge > 0 ? ` style="padding-right:${px(edge)};"` : ''}`;
    out.push(...pad(writeCells(' width="100%"', [{ attrs, content: renderNode({ ...child, sizing: { horizontal: child.sizing.horizontal === 'hug' ? 'hug' : 'fill', vertical: child.sizing.vertical } }, ctx, 'left') }], 'column')));
    out.push('</div>', '<!--[if mso]>', '</td>');
  });
  out.push('</tr></table>', '<![endif]-->', '</div>');
  return out;
}

/** The children of a box, as lines that go inside its cell. */
function renderChildren(node: SnapNode, ctx: Ctx): string[] {
  const kids = node.children;
  if (node.layout.mode === 'column') {
    const align = crossAlign(node);
    const cells = kids.map((child, i): Cell => {
      const gap = gapBefore(kids, i, 'column');
      return { attrs: `${align === 'left' ? '' : ` align="${align}"`}${gap > 0 ? ` style="padding-top:${px(gap)};"` : ''}`, content: renderNode(child, ctx, align) };
    });
    return writeCells(' width="100%"', cells, 'column');
  }
  if (hasColumns(node)) {
    const asked = ctx.o.stack ? ctx.o.stack[node.id] : undefined;
    const wide = taken(node) * ctx.scale > PHONE_WIDTH;
    const stacks = asked !== undefined ? asked : wide;
    if (wide || asked !== undefined) ctx.rows.push({ id: node.id, name: node.name, columns: kids.length, stacks });
    if (stacks) return renderColumns(node, ctx);
  }
  const between = node.layout.justify === 'between' && kids.length > 1;
  const stretch = between || kids.some((c) => c.sizing.horizontal === 'fill');
  const valign = vertical(node.layout.align);
  const cells = kids.map((child, i): Cell => {
    let attrs = ` valign="${valign}"`;
    let align: Align = 'left';
    if (between) align = i === 0 ? 'left' : i === kids.length - 1 ? 'right' : 'center';
    if (align !== 'left') attrs += ` align="${align}"`;
    if (child.sizing.horizontal === 'fixed') attrs += ` width="${Math.round(child.width)}"`;
    // With auto spacing the table stretches and the free space falls between the cells on its own.
    const gap = between ? 0 : gapBefore(kids, i, 'row');
    if (gap > 0) attrs += ` style="padding-left:${px(gap)};"`;
    return { attrs, content: renderNode(child, ctx, align) };
  });
  return writeCells(`${stretch ? ' width="100%"' : ''}${stretch ? '' : tableAlign(mainAlign(node))}`, cells, 'row');
}

/** The cell that carries a box's own padding, colour and border, with everything inside it. */
function boxCell(source: SnapNode, ctx: Ctx, root: boolean): Cell {
  const node = asLines(source);
  const look = surface(node, ctx);
  const p = paddingCss(node.layout.padding);
  const style = (p ? [`padding:${p}`] : []).concat(look.style);
  const column = node.layout.mode === 'column';
  const align = column ? crossAlign(node) : mainAlign(node);
  let attrs = align === 'left' ? '' : ` align="${align}"`;
  attrs += ` valign="${column ? vertical(node.layout.justify) : vertical(node.layout.align)}"`;
  if (node.sizing.vertical === 'fixed' && !root) attrs += ` height="${Math.round(node.height)}"`;
  // Wide side padding eats a phone screen, so sections that span the email get less of it there.
  const wide = node.layout.padding.left > 24 && node.layout.padding.right > 24 && node.width * ctx.scale > PHONE_WIDTH;
  if (wide) ctx.phone.edge = true;
  const classes = classAttr(look.classes.concat(wide ? 'edge' : ''));
  const before = { ground: ctx.ground, link: ctx.link };
  ctx.ground = look.ground;
  ctx.link = ownLink(source) || ctx.link;
  const content = renderChildren(node, ctx);
  ctx.ground = before.ground;
  ctx.link = before.link;
  return { attrs: `${attrs}${look.attrs}${classes}${style.length > 0 ? ` style="${style.join('; ')};"` : ''}`, content };
}

function renderNode(node: SnapNode, ctx: Ctx, align: Align): string[] {
  const role = roleOf(node);
  if (role === 'text' && node.text) return renderText(node, ctx);
  if (role === 'button') return renderButton(node, ctx, align);
  if (role === 'spacer') return renderSpacer(node, ctx, align);
  if (role === 'box') return writeCells(`${tableAlign(align)}${tableWidth(node)}`, [boxCell(node, ctx, false)], 'column');
  if (isButtonName(node.name)) {
    // A button that has to be a picture still gets its link.
    const img = renderImage(node, ctx, align, false, true);
    return [`<a href="${href(node, wordsIn(node) || node.name, ctx)}" target="_blank" style="text-decoration:none;">${img[0]}</a>`];
  }
  return renderImage(node, ctx, align, node.sizing.horizontal === 'fill');
}

/** Rules a phone reads. Everything else is inline, so nothing breaks where these are ignored. */
function phoneCss(used: Record<string, boolean>): string[] {
  const rules: string[] = [];
  if (used.stack) {
    rules.push('  .stack { display: block !important; width: 100% !important; max-width: 100% !important; }');
    rules.push(`  .stack-gap { padding-right: 0 !important; padding-bottom: ${STACK_GAP}px !important; }`);
  }
  if (used.fluid) rules.push('  .fluid { width: 100% !important; max-width: 100% !important; height: auto !important; }');
  if (used.edge) rules.push('  .edge { padding-left: 20px !important; padding-right: 20px !important; }');
  return rules.length > 0 ? ['@media (max-width: 480px) {', ...rules, '}'] : [];
}

/** Bytes the text takes as UTF-8, which is how an email is sent. */
export function byteLength(text: string): number {
  let n = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c < 0xdc00) {
      n += 4;
      i++;
    } else n += 3;
  }
  return n;
}

/** Dividers drawn with the line tool become coloured cells, not pictures. */
function linesAsBoxes(node: SnapNode): SnapNode {
  const box = lineAsBox(node);
  return box.children.length > 0 ? { ...box, children: box.children.map(linesAsBoxes) } : box;
}

/** The whole email for a frame. Call it again with links and a preheader once the person has typed them. */
export function buildEmail(source: SnapNode, options: EmailOptions): EmailResult {
  const root = linesAsBoxes(source);
  const width = Math.min(MAX_EMAIL_WIDTH, Math.max(1, Math.round(root.width)));
  const page = groundFrom(options.background);
  page.dark = darkPage(page.light);
  const ctx: Ctx = { o: options, images: [], buttons: [], rows: [], names: {}, liveText: 0, notes: [], dark: options.dark ? new DarkClasses() : null, ground: page, link: '', scale: width / Math.max(1, root.width), families: [], phone: {} };
  if (root.width > MAX_EMAIL_WIDTH) note(ctx, `The frame is ${num(root.width, 0)} px wide. The email is capped at ${MAX_EMAIL_WIDTH} px, so wide layers inside it shrink to fit.`);
  const pageClass = ctx.dark ? ctx.dark.use('bg', page.light, page.dark) : '';
  const wholeImage = roleOf(root) !== 'box';
  let cell: Cell;
  if (wholeImage) {
    const image = renderImage(root, ctx, 'left', true);
    // The container is capped, so the picture must not claim more than that.
    cell = { attrs: '', content: [image[0].replace(/width="\d+" height="\d+"/, `width="${width}"`).replace(/max-width:\d+px/, `max-width:${width}px`)] };
  } else {
    cell = boxCell(root, ctx, true);
  }
  const container = writeCells(` align="center" width="${width}" style="width:100%; max-width:${width}px;"`, [cell], 'column');
  const background = options.background;
  const preheader = options.preheader.trim();

  eachNode(root, (n) => {
    if (n.text && n.text.truncate) note(ctx, 'Cut-off text is written in full: mail clients cannot shorten it.');
  });

  const css = ['body { margin: 0; padding: 0; }', ...phoneCss(ctx.phone)];
  if (ctx.dark) css.unshift(':root { color-scheme: light dark; supported-color-schemes: light dark; }');
  if (ctx.dark) css.push(...ctx.dark.css());
  const lines = [
    '<!doctype html>',
    '<html lang="en" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">',
    '<head>',
    '  <meta charset="utf-8">',
    '  <meta name="viewport" content="width=device-width, initial-scale=1">',
    '  <meta http-equiv="X-UA-Compatible" content="IE=edge">',
    '  <meta name="x-apple-disable-message-reformatting">',
    ...(ctx.dark ? ['  <meta name="color-scheme" content="light dark">', '  <meta name="supported-color-schemes" content="light dark">'] : []),
    `  <title>${escapeHtml(options.title)}</title>`,
    '  <!--[if mso]>',
    '  <xml><o:OfficeDocumentSettings><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml>',
    `  <style>p, a, span, li { font-family: ${ctx.families.length > 0 ? safeFonts(ctx.families[0]) : 'Arial, Helvetica, sans-serif'} !important; mso-line-height-rule: exactly; }</style>`,
    '  <![endif]-->',
    '  <style>',
    ...pad(css, 2),
    '  </style>',
    '</head>',
    `<body${classAttr([pageClass])} style="margin:0; padding:0; background-color:${background};">`,
  ];
  if (preheader) {
    const hidden = `display:none; max-height:0; max-width:0; overflow:hidden; opacity:0; mso-hide:all; font-size:1px; line-height:1px; color:${background};`;
    // The second block is blank space, so a client with room left does not fill it with the first words of the email.
    lines.push(`  <div style="${hidden}">${escapeHtml(preheader)}</div>`, `  <div style="${hidden}">${'&#847;&zwnj;&nbsp;'.repeat(60)}</div>`);
  }
  lines.push(`  <table ${TABLE} width="100%" bgcolor="${background}"${classAttr([pageClass])} style="background-color:${background};">`, '    <tr>', '      <td align="center">', ...pad(container, 4), '      </td>', '    </tr>', '  </table>', '</body>', '</html>');
  const html = lines.join('\n') + '\n';
  const bytes = byteLength(html);
  if (bytes > GMAIL_LIMIT) note(ctx, `The HTML is ${num(bytes / 1024, 0)} KB. Gmail cuts a message off at 102 KB, so the end would be hidden behind a link. Split the email or remove layers.`);
  // Two rows of the same name could not be told apart in the panel.
  const seen: Record<string, number> = {};
  for (const row of ctx.rows) {
    seen[row.name] = (seen[row.name] || 0) + 1;
    if (seen[row.name] > 1) row.name = `${row.name} ${seen[row.name]}`;
  }
  const fonts = ctx.families.filter((f) => !SAFE.test(f)).map((family) => ({ family, fallback: safeFonts(family).split(', ')[0].replace(/'/g, '') }));
  const pictured = ctx.images.filter((i) => i.reason && !wholeImage);
  if (pictured.length > 0) note(ctx, `${plural(pictured.length, 'layer')} with text ${pictured.length === 1 ? 'goes' : 'go'} out as a picture, so the words cannot be selected or translated.`);
  return { html, images: ctx.images, buttons: ctx.buttons, rows: ctx.rows, width, liveText: ctx.liveText, darkColours: ctx.dark ? ctx.dark.size : 0, bytes, wholeImage, fonts, notes: ctx.notes };
}

/** The email as a preview shows it: the pictures filled in, and one colour scheme held whatever the computer is set to. */
export function emailPreview(html: string, urls: Record<string, string>, dark: boolean): string {
  return inlineImages(html, urls)
    .replace(/\(prefers-color-scheme: dark\)/g, dark ? 'all' : 'not all')
    .replace('</head>', `<style>:root{color-scheme:${dark ? 'dark' : 'light'} !important}html{scrollbar-width:thin}</style></head>`);
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** Base64 without btoa, so it behaves the same in a test, a worker and the plugin iframe. */
export function bytesToBase64(bytes: Uint8Array): string {
  const out: string[] = [];
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    out.push(B64[a >> 2], B64[((a & 3) << 4) | (b >> 4)], i + 1 < bytes.length ? B64[((b & 15) << 2) | (c >> 6)] : '=', i + 2 < bytes.length ? B64[c & 63] : '=');
  }
  return out.join('');
}

export function pngDataUrl(bytes: Uint8Array): string {
  return `data:image/png;base64,${bytesToBase64(bytes)}`;
}

/** The same email with each "images/…" path replaced, for a preview that cannot load files. */
export function inlineImages(html: string, urls: Record<string, string>): string {
  let out = html;
  for (const file of Object.keys(urls)) out = out.split(`src="${file}"`).join(`src="${urls[file]}"`);
  return out;
}

/** True for an address a mail client will open: a web page, an email address or a phone number. Empty counts as not set yet. */
export function isEmailLink(link: string): boolean {
  return /^(https?:\/\/[^\s]+|mailto:[^\s]+|tel:[^\s]+)$/i.test(link.trim());
}

/** The export scale for an image: 2x, lowered so neither side passes the limit. */
export function exportScale(width: number, height: number, wanted = 2, limit = 4096): number {
  const longest = Math.max(width, height, 1);
  return Math.max(0.01, Math.min(wanted, limit / longest));
}

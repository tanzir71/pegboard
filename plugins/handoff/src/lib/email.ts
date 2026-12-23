// Email, pure side: writes table-based HTML with inline styles from a snapshot.
// Auto-layout rows and columns become nested tables, text stays live, layers named button or btn become
// padded table cells with a link, and whatever a table cannot express is listed for export as a PNG.
import { escapeHtml, kebabCase, num, rgbToHex, words } from '@ofp/shared';
import { cornersEqual, hasStroke, sidesEqual, topSolid, type SnapNode, type SnapPaint, type SnapSides } from './snapshot';

/** Wider than this and most mail clients show a horizontal scrollbar. */
export const MAX_EMAIL_WIDTH = 640;

export interface EmailOptions {
  /** The grey preview line a mail client shows after the subject. */
  preheader: string;
  /** Button layer id to the address it opens. */
  links: Record<string, string>;
  /** Colour around the email, "#RRGGBB". */
  background: string;
  title: string;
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
}

export interface EmailButton {
  id: string;
  label: string;
}

export interface EmailResult {
  html: string;
  images: EmailImage[];
  buttons: EmailButton[];
  /** Width of the centred container in pixels. */
  width: number;
  /** Text layers written as live text. */
  liveText: number;
  /** True when the frame has no auto-layout and went out as one image. */
  wholeImage: boolean;
  /** What was simplified or left out, in sentences. */
  notes: string[];
}

type Role = 'box' | 'text' | 'spacer' | 'button' | 'image';
type Align = 'left' | 'center' | 'right';

interface Ctx {
  o: EmailOptions;
  images: EmailImage[];
  buttons: EmailButton[];
  names: Record<string, number>;
  liveText: number;
  notes: string[];
}

const TABLE = 'role="presentation" cellpadding="0" cellspacing="0" border="0"';
const px = (v: number) => `${num(v, 2)}px`;
const attr = (v: string) => escapeHtml(v);
const pad = (lines: string[], levels = 1) => lines.map((l) => '  '.repeat(levels) + l);

function note(ctx: Ctx, text: string): void {
  if (ctx.notes.indexOf(text) === -1) ctx.notes.push(text);
}

/** True for layers named like a button: "Button / Primary", "btn-buy", "SubmitButton". */
export function isButtonName(name: string): boolean {
  return words(name).some((w) => w === 'button' || w === 'btn');
}

/** The design font first, then fonts every mail client has. */
export function emailFontStack(family: string): string {
  const clean = family.replace(/['"]/g, '');
  if (/mono|code|courier|consol/i.test(clean)) return `'${clean}', 'Courier New', Courier, monospace`;
  if (/serif|georgia|times|garamond|playfair|merriweather|baskerville|caslon|didot|bodoni/i.test(clean) && !/sans/i.test(clean)) return `'${clean}', Georgia, 'Times New Roman', Times, serif`;
  return `'${clean}', Arial, Helvetica, sans-serif`;
}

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

function holdsButton(node: SnapNode): boolean {
  return node.children.some((c) => (c.kind !== 'text' && isButtonName(c.name)) || holdsButton(c));
}

/** A frame named like a button with a label in it. A "Button group" that holds buttons is a container, not a button. */
function isButtonFrame(node: SnapNode): boolean {
  return node.kind === 'frame' && isButtonName(node.name) && solidOnly(node.fills) && firstText(node) !== null && !holdsButton(node);
}

/** How a layer is written. Anything a table cannot express becomes an image. */
function roleOf(node: SnapNode): Role {
  if (node.rotation !== 0 || node.blend !== 'normal') return 'image';
  if (node.kind === 'text') {
    const top = node.fills[node.fills.length - 1];
    if (top && top.kind !== 'solid') return 'image';
    return isButtonName(node.name) ? 'button' : 'text';
  }
  if (isButtonFrame(node)) return 'button';
  if (node.opacity < 1) return 'image';
  if (node.kind === 'rect') return solidOnly(node.fills) ? 'spacer' : 'image';
  if (node.kind !== 'frame' || !solidOnly(node.fills)) return 'image';
  if (node.children.length === 0) return 'spacer';
  const lay = node.layout;
  if ((lay.mode !== 'row' && lay.mode !== 'column') || lay.wrap) return 'image';
  if (node.children.some((c) => c.absolute)) return 'image';
  return 'box';
}

function hex(paints: ReadonlyArray<SnapPaint>, ctx: Ctx): string | null {
  const solid = topSolid(paints);
  if (!solid) return null;
  if (solid.color.a < 1) note(ctx, 'Translucent colours are written as solid: mail clients do not blend reliably.');
  return rgbToHex({ r: solid.color.r, g: solid.color.g, b: solid.color.b });
}

function paddingCss(p: SnapSides): string | null {
  if (p.top === 0 && p.right === 0 && p.bottom === 0 && p.left === 0) return null;
  if (sidesEqual(p)) return px(p.top);
  if (p.top === p.bottom && p.left === p.right) return `${px(p.top)} ${px(p.left)}`;
  return `${px(p.top)} ${px(p.right)} ${px(p.bottom)} ${px(p.left)}`;
}

/** Background, border and radius of a box, as inline declarations plus the bgcolor attribute old clients read. */
function surface(node: SnapNode, ctx: Ctx): { attrs: string; style: string[] } {
  const style: string[] = [];
  let attrs = '';
  const bg = hex(node.fills, ctx);
  if (bg) {
    attrs += ` bgcolor="${bg}"`;
    style.push(`background-color:${bg}`);
  }
  if (node.stroke && hasStroke(node)) {
    const color = hex(node.stroke.paints, ctx);
    if (color) {
      const line = node.stroke.dashed ? 'dashed' : 'solid';
      const w = node.stroke.weights;
      if (sidesEqual(w)) style.push(`border:${px(w.top)} ${line} ${color}`);
      else {
        if (w.top > 0) style.push(`border-top:${px(w.top)} ${line} ${color}`);
        if (w.right > 0) style.push(`border-right:${px(w.right)} ${line} ${color}`);
        if (w.bottom > 0) style.push(`border-bottom:${px(w.bottom)} ${line} ${color}`);
        if (w.left > 0) style.push(`border-left:${px(w.left)} ${line} ${color}`);
      }
    } else {
      note(ctx, 'Gradient strokes are left out.');
    }
  }
  const r = node.radius;
  if (!cornersEqual(r)) style.push(`border-radius:${[r.tl, r.tr, r.br, r.bl].map(px).join(' ')}`);
  else if (r.tl > 0) style.push(`border-radius:${px(r.tl)}`);
  if (node.effects.length > 0) note(ctx, 'Shadows and blurs are left out: most mail clients do not draw them.');
  return { attrs, style };
}

function fontStyle(node: SnapNode, ctx: Ctx, link: boolean): string[] {
  const t = node.text;
  if (!t) return [];
  const style = [`font-family:${emailFontStack(t.fontFamily)}`, `font-size:${px(t.fontSize)}`];
  if (t.lineHeight.unit === 'px') style.push(`line-height:${px(t.lineHeight.value)}`);
  else if (t.lineHeight.unit === 'percent') style.push(`line-height:${num(t.lineHeight.value, 2)}%`);
  style.push(`font-weight:${t.fontWeight}`);
  if (t.italic) style.push('font-style:italic');
  if (t.letterSpacing.value !== 0) style.push(`letter-spacing:${t.letterSpacing.unit === 'px' ? px(t.letterSpacing.value) : `${num(t.letterSpacing.value / 100, 4)}em`}`);
  if (t.textCase === 'upper') style.push('text-transform:uppercase');
  else if (t.textCase === 'lower') style.push('text-transform:lowercase');
  else if (t.textCase === 'title') style.push('text-transform:capitalize');
  const color = hex(node.fills, ctx);
  if (color) style.push(`color:${color}`);
  if (link) style.push(`text-decoration:${t.decoration === 'underline' ? 'underline' : 'none'}`);
  else if (t.decoration === 'underline') style.push('text-decoration:underline');
  else if (t.decoration === 'strikethrough') style.push('text-decoration:line-through');
  if (node.mixed.length > 0) note(ctx, 'Text with several styles in one layer uses its first style throughout.');
  return style;
}

const textHtml = (s: string) => escapeHtml(s).replace(/\r\n|\r|\n|\u2028/g, '<br>');

function imageFile(node: SnapNode, ctx: Ctx): string {
  const base = kebabCase(node.name) || 'image';
  const seen = ctx.names[base] || 0;
  ctx.names[base] = seen + 1;
  return `images/${seen === 0 ? base : `${base}-${seen + 1}`}.png`;
}

function renderImage(node: SnapNode, ctx: Ctx, align: Align, fluid: boolean): string[] {
  const file = imageFile(node, ctx);
  const width = Math.max(1, Math.round(node.width));
  const height = Math.max(1, Math.round(node.height));
  ctx.images.push({ id: node.id, file, alt: node.name, width, height });
  const style = ['display:block', 'border:0', 'outline:none', 'text-decoration:none'];
  // Fluid images shrink with the email on a narrow screen; the width attribute keeps Outlook at the design size.
  style.push(fluid ? 'width:100%' : `width:${width}px`, fluid ? `max-width:${width}px` : 'max-width:100%', 'height:auto');
  if (align === 'center') style.push('margin:0 auto');
  else if (align === 'right') style.push('margin-left:auto');
  return [`<img src="${file}" width="${width}" height="${height}" alt="${attr(node.name)}" style="${style.join('; ')};">`];
}

function href(node: SnapNode, label: string, ctx: Ctx): string {
  ctx.buttons.push({ id: node.id, label });
  const link = (ctx.o.links[node.id] || '').trim();
  // Merge tags such as {{unsubscribe}} pass through as typed. Script and data addresses never do.
  if (/^(javascript|vbscript|data):/i.test(link)) {
    note(ctx, 'A link that would run a script was replaced with #.');
    return '#';
  }
  return attr(link || '#');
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

function renderButton(node: SnapNode, ctx: Ctx, align: Align): string[] {
  if (node.kind === 'text' && node.text) {
    const label = node.text.characters;
    const style = fontStyle(node, ctx, true);
    return [`<p style="margin:0;"><a href="${href(node, label.trim(), ctx)}" target="_blank" style="${style.join('; ')};">${textHtml(label)}</a></p>`];
  }
  const text = firstText(node) as SnapNode;
  const label = text.text ? text.text.characters : node.name;
  const look = surface(node, ctx);
  let padding = node.layout.padding;
  if (node.layout.mode === 'none') {
    // No auto-layout: read the padding off where the label sits.
    padding = { top: Math.max(0, text.y), left: Math.max(0, text.x), bottom: Math.max(0, node.height - text.y - text.height), right: Math.max(0, node.width - text.x - text.width) };
  }
  const p = paddingCss(padding);
  const cell = (p ? [`padding:${p}`] : []).concat(look.style);
  const link = ['display:inline-block'].concat(fontStyle(text, ctx, true));
  if (node.children.length > 1 || text !== node.children[0]) note(ctx, 'Only the label of a button is written. Icons and other layers inside it are left out.');
  return [
    `<table ${TABLE}${tableAlign(align)}${tableWidth(node)}>`,
    '  <tr>',
    `    <td align="center"${look.attrs} style="${cell.join('; ')};">`,
    `      <a href="${href(node, label.trim(), ctx)}" target="_blank" style="${link.join('; ')};">${textHtml(label)}</a>`,
    '    </td>',
    '  </tr>',
    '</table>',
  ];
}

function renderSpacer(node: SnapNode, ctx: Ctx, align: Align): string[] {
  const look = surface(node, ctx);
  const h = Math.max(1, Math.round(node.height));
  const style = [`height:${h}px`, 'font-size:0', 'line-height:0'].concat(look.style);
  return [`<table ${TABLE}${tableAlign(align)}${tableWidth(node)}>`, '  <tr>', `    <td height="${h}"${look.attrs} style="${style.join('; ')};">&nbsp;</td>`, '  </tr>', '</table>'];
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

/** The attributes of the cell that carries a box's own padding, colour and border. */
function boxCell(node: SnapNode, ctx: Ctx): string {
  const look = surface(node, ctx);
  const p = paddingCss(node.layout.padding);
  const style = (p ? [`padding:${p}`] : []).concat(look.style);
  const column = node.layout.mode === 'column';
  const align = column ? crossAlign(node) : mainAlign(node);
  let attrs = align === 'left' ? '' : ` align="${align}"`;
  attrs += ` valign="${column ? vertical(node.layout.justify) : vertical(node.layout.align)}"`;
  if (node.sizing.vertical === 'fixed') attrs += ` height="${Math.round(node.height)}"`;
  return `${attrs}${look.attrs}${style.length > 0 ? ` style="${style.join('; ')};"` : ''}`;
}

function renderNode(node: SnapNode, ctx: Ctx, align: Align): string[] {
  const role = roleOf(node);
  if (role === 'text' && node.text) {
    ctx.liveText++;
    const style = ['margin:0'].concat(fontStyle(node, ctx, false));
    if (node.text.alignH !== 'left') style.push(`text-align:${node.text.alignH}`);
    return [`<p style="${style.join('; ')};">${textHtml(node.text.characters)}</p>`];
  }
  if (role === 'button') return renderButton(node, ctx, align);
  if (role === 'spacer') return renderSpacer(node, ctx, align);
  if (role === 'box') return writeCells(`${tableAlign(align)}${tableWidth(node)}`, [{ attrs: boxCell(node, ctx), content: renderChildren(node, ctx) }], 'column');
  if (isButtonName(node.name)) {
    // A button that has to be a picture still gets its link.
    const img = renderImage(node, ctx, align, false);
    return [`<a href="${href(node, node.name, ctx)}" target="_blank" style="text-decoration:none;">${img[0]}</a>`];
  }
  return renderImage(node, ctx, align, node.sizing.horizontal === 'fill');
}

/** The whole email for a frame. Call it again with links and a preheader once the person has typed them. */
export function buildEmail(root: SnapNode, options: EmailOptions): EmailResult {
  const ctx: Ctx = { o: options, images: [], buttons: [], names: {}, liveText: 0, notes: [] };
  const width = Math.min(MAX_EMAIL_WIDTH, Math.max(1, Math.round(root.width)));
  if (root.width > MAX_EMAIL_WIDTH) note(ctx, `The frame is ${num(root.width, 0)} px wide. The email is capped at ${MAX_EMAIL_WIDTH} px, so wide layers inside it shrink to fit.`);
  const wholeImage = roleOf(root) !== 'box';
  let cell: Cell;
  if (wholeImage) {
    const image = renderImage(root, ctx, 'left', true);
    // The container is capped, so the picture must not claim more than that.
    cell = { attrs: '', content: [image[0].replace(/width="\d+" height="\d+"/, `width="${width}"`).replace(/max-width:\d+px/, `max-width:${width}px`)] };
  } else {
    cell = { attrs: boxCell({ ...root, sizing: { horizontal: root.sizing.horizontal, vertical: 'hug' } }, ctx), content: renderChildren(root, ctx) };
  }
  const container = writeCells(` align="center" width="${width}" style="width:100%; max-width:${width}px;"`, [cell], 'column');
  const background = options.background;
  const preheader = options.preheader.trim();
  const lines = [
    '<!doctype html>',
    '<html lang="en">',
    '<head>',
    '  <meta charset="utf-8">',
    '  <meta name="viewport" content="width=device-width, initial-scale=1">',
    '  <meta http-equiv="X-UA-Compatible" content="IE=edge">',
    '  <meta name="x-apple-disable-message-reformatting">',
    `  <title>${escapeHtml(options.title)}</title>`,
    '</head>',
    `<body style="margin:0; padding:0; background-color:${background};">`,
  ];
  if (preheader) lines.push(`  <div style="display:none; max-height:0; max-width:0; overflow:hidden; opacity:0; mso-hide:all; font-size:1px; line-height:1px; color:${background};">${escapeHtml(preheader)}</div>`);
  lines.push(`  <table ${TABLE} width="100%" bgcolor="${background}" style="background-color:${background};">`, '    <tr>', '      <td align="center">', ...pad(container, 4), '      </td>', '    </tr>', '  </table>', '</body>', '</html>');
  return { html: lines.join('\n') + '\n', images: ctx.images, buttons: ctx.buttons, width, liveText: ctx.liveText, wholeImage, notes: ctx.notes };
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

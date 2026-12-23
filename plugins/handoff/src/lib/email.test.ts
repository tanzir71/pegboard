import { describe, expect, it } from 'vitest';
import { hexToRgb } from '@ofp/shared';
import { checkMarkup } from '../testing/checkMarkup';
import { GMAIL_LIMIT, DEFAULT_EMAIL_OPTIONS, buildEmail, byteLength, bytesToBase64, emailFontStack, emailPreview, exportScale, inlineImages, isButtonName, isEmailLink, linkInName, pngDataUrl, type EmailOptions } from './email';
import { sampleEmail } from './sample';
import { blankLayout, blankNode, blankText, type SnapNode, type SnapPaint, type SnapRun } from './snapshot';

const opts = (o: Partial<EmailOptions> = {}): EmailOptions => ({ ...DEFAULT_EMAIL_OPTIONS, ...o });
const TABLE = '<table role="presentation" cellpadding="0" cellspacing="0" border="0"';
/** The markup without its indentation, for checks that are about structure. */
const flat = (html: string) => html.replace(/\n +/g, '\n');
const INTER = "font-family:'Inter', Arial, Helvetica, sans-serif";
const solid = (r: number, g: number, b: number, a = 1): SnapPaint => ({ kind: 'solid', color: { r, g, b, a } });
const label = (id: string, characters: string, over: Partial<SnapNode> = {}) =>
  blankNode({ id, kind: 'text', type: 'TEXT', name: characters, sizing: { horizontal: 'hug', vertical: 'hug' }, fills: [solid(0, 0, 0)], text: blankText({ characters, fontSize: 14, lineHeight: { unit: 'px', value: 20 } }), ...over });
const column = (children: SnapNode[], over: Partial<SnapNode> = {}) =>
  blankNode({ id: 'root', name: 'Email', width: 600, height: 400, sizing: { horizontal: 'fixed', vertical: 'hug' }, layout: { ...blankLayout(), mode: 'column' }, fills: [solid(1, 1, 1)], children, ...over });

describe('the sample email', () => {
  const email = buildEmail(sampleEmail().root, opts({ title: 'Weekly digest' }));
  it('centres a container at the frame width inside a full-width table', () => {
    expect(email.width).toBe(600);
    expect(email.html.startsWith('<!doctype html>\n<html lang="en" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">\n<head>\n  <meta charset="utf-8">')).toBe(true);
    expect(email.html).toContain('<title>Weekly digest</title>');
    expect(email.html).toContain('<body style="margin:0; padding:0; background-color:#F1F3F5;">');
    expect(email.html).toContain(`  ${TABLE} width="100%" bgcolor="#F1F3F5" style="background-color:#F1F3F5;">\n    <tr>\n      <td align="center">\n        ${TABLE} align="center" width="600" style="width:100%; max-width:600px;">`);
  });
  it('puts the frame padding and fill on the container cell', () => {
    expect(email.html).toContain('<td valign="top" bgcolor="#FFFFFF" class="edge" style="padding:40px; background-color:#FFFFFF;">');
  });
  it('puts every look inline and leaves only the phone rules to the style block', () => {
    const own = email.html.replace(/<!--\[if mso\]>[\s\S]*?<!\[endif\]-->/g, '');
    const block = (/<style>([\s\S]*?)<\/style>/.exec(own) as RegExpExecArray)[1];
    expect(block.trim().split('\n').map((l) => l.trim())).toEqual(['body { margin: 0; padding: 0; }', '@media (max-width: 480px) {', '.edge { padding-left: 20px !important; padding-right: 20px !important; }', '}']);
    expect(own).not.toContain('<div');
  });
  it('is well formed, also in the part only Outlook reads', () => {
    expect(checkMarkup(email.html).problems).toEqual([]);
    expect(checkMarkup(email.html.replace(/<!--<!\[endif\]-->|<!--\[if !mso\]><!-->|<!--\[if mso\]>|<!\[endif\]-->/g, '')).problems).toEqual([]);
  });
  it('keeps text live, with the design font first in a web-safe stack', () => {
    expect(email.liveText).toBe(3);
    expect(email.html).toContain(`<td style="padding-top:24px;"><p style="margin:0; ${INTER}; font-size:28px; line-height:34px; font-weight:700; letter-spacing:-0.01em; color:#12181F;">Your weekly design digest</p></td>`);
    expect(email.html).toContain('Three need a second look before Friday.<br>Open the digest to see what moved.</p>');
    expect(email.html).toContain(`font-size:12px; line-height:16px; font-weight:400; color:#79818D; text-align:center;">You get this because you follow the Pegboard file.</p>`);
  });
  it('writes the button as a coloured cell with the padding on its link', () => {
    expect(email.buttons).toEqual([{ id: '2:5', label: 'Read the digest' }]);
    expect(email.html).toContain(
      [
        `${TABLE}>`,
        '  <tr>',
        '    <td align="center" bgcolor="#6A4366" style="background-color:#6A4366; border-radius:4px;">',
        `      <a href="#" target="_blank" style="display:inline-block; padding:12px 24px; ${INTER}; font-size:14px; line-height:20px; font-weight:600; color:#FFFFFF; text-decoration:none;">Read the digest</a>`,
        '    </td>',
        '  </tr>',
        '</table>',
      ]
        .map((l) => `                    ${l}`)
        .join('\n'),
    );
  });
  it('draws the same button for Outlook, which ignores padding and round corners', () => {
    const vml = '<v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" xmlns:w="urn:schemas-microsoft-com:office:word" href="#" style="height:44px; v-text-anchor:middle; width:158px;" arcsize="9%" stroke="f" fillcolor="#6A4366">';
    expect(email.html).toContain(vml);
    expect(email.html).toContain('<center style="color:#FFFFFF; font-family:Arial, Helvetica, sans-serif; font-size:14px; font-weight:bold;">Read the digest</center>');
    expect(email.html.indexOf('<!--[if !mso]><!-->')).toBeGreaterThan(email.html.indexOf(vml));
  });
  it('lists the vector for export and references it with the layer name as alt text', () => {
    expect(email.images).toEqual([{ id: '2:2', file: 'images/logo.png', alt: 'Logo', width: 120, height: 28 }]);
    expect(email.html).toContain('<td><img src="images/logo.png" width="120" height="28" alt="Logo" style="display:block; border:0; outline:none; text-decoration:none; width:120px; max-width:100%; height:auto;"></td>');
  });
  it('writes a solid rectangle as a coloured cell, not an image', () => {
    expect(email.html).toContain(`${TABLE} width="100%">`);
    expect(email.html).toContain('<td height="1" bgcolor="#D8DDE3" style="height:1px; font-size:0; line-height:0; background-color:#D8DDE3;">&nbsp;</td>');
  });
  it('writes a line drawn with the line tool the same way', () => {
    const line = blankNode({ id: 'l', name: 'Rule', kind: 'line', type: 'LINE', width: 500, height: 0, sizing: { horizontal: 'fill', vertical: 'fixed' }, line: { upright: false, before: true }, stroke: { paints: [solid(1, 0, 0)], weights: { top: 1, right: 1, bottom: 1, left: 1 }, align: 'center', dashed: false } });
    const out = buildEmail(column([line, label('t', 'After')]), opts());
    expect(out.images).toEqual([]);
    expect(out.html).toContain('<td height="1" bgcolor="#FF0000"');
  });
  it('says nothing was simplified when nothing was', () => {
    expect(email.wholeImage).toBe(false);
    expect(email.notes).toEqual([]);
    expect(email.fonts).toEqual([{ family: 'Inter', fallback: 'Arial' }]);
  });
});

describe('preheader and links', () => {
  it('adds a hidden preheader only when there is one, escaped', () => {
    const root = sampleEmail().root;
    expect(buildEmail(root, opts()).html).not.toContain('display:none');
    const html = buildEmail(root, opts({ preheader: '  Three files <need> you & more ' })).html;
    expect(html).toContain('<div style="display:none; max-height:0; max-width:0; overflow:hidden; opacity:0; mso-hide:all; font-size:1px; line-height:1px; color:#F1F3F5;">Three files &lt;need&gt; you &amp; more</div>');
  });
  it('puts each button link in its href, escaped', () => {
    const html = buildEmail(sampleEmail().root, opts({ links: { '2:5': 'https://example.com/digest?week=12&ref=mail' } })).html;
    expect(html).toContain('<a href="https://example.com/digest?week=12&amp;ref=mail" target="_blank"');
  });
  it('keeps merge tags and refuses script links', () => {
    const tag = buildEmail(sampleEmail().root, opts({ links: { '2:5': '{{ digest_url }}' } }));
    expect(tag.html).toContain('<a href="{{ digest_url }}" target="_blank"');
    const script = buildEmail(sampleEmail().root, opts({ links: { '2:5': 'JavaScript:alert(1)' } }));
    expect(script.html).toContain('<a href="#" target="_blank"');
    expect(script.html).not.toContain('alert(1)');
    expect(script.notes).toEqual(['A link that would run a script was replaced with #.']);
  });
  it('uses the chosen background around the email', () => {
    const html = buildEmail(sampleEmail().root, opts({ background: '#12181F' })).html;
    expect(html).toContain('background-color:#12181F;">');
    expect(html).toContain('bgcolor="#12181F"');
  });
});

describe('layout', () => {
  it('writes a row as cells with widths, vertical alignment and the gap as padding', () => {
    const left = blankNode({ id: 'a', name: 'Thumb', kind: 'rect', type: 'RECTANGLE', x: 0, y: 0, width: 80, height: 80, fills: [solid(0, 0, 1)] });
    const right = label('b', 'Hello', { x: 96, y: 30, width: 200, height: 20, sizing: { horizontal: 'fill', vertical: 'hug' } });
    const row = blankNode({ id: 'r', name: 'Row', x: 0, y: 0, width: 600, height: 80, sizing: { horizontal: 'fill', vertical: 'hug' }, layout: { ...blankLayout(), mode: 'row', gap: 16, align: 'center' }, children: [left, right] });
    const html = buildEmail(column([row]), opts()).html;
    expect(flat(html)).toContain(`${TABLE} width="100%">\n<tr>\n<td valign="middle" width="80">`);
    expect(html).toContain('<td valign="middle" style="padding-left:16px;"><p style="margin:0;');
  });
  it('stretches a row with auto spacing and pins the ends', () => {
    const a = label('a', 'Left', { x: 0, y: 0, width: 40, height: 20 });
    const b = label('b', 'Right', { x: 540, y: 0, width: 60, height: 20 });
    const row = blankNode({ id: 'r', name: 'Bar', width: 600, height: 20, sizing: { horizontal: 'fill', vertical: 'hug' }, layout: { ...blankLayout(), mode: 'row', justify: 'between' }, children: [a, b] });
    const html = buildEmail(column([row]), opts()).html;
    expect(html).toContain('<td valign="top"><p style="margin:0;');
    expect(html).toContain('<td valign="top" align="right"><p style="margin:0;');
    expect(html).not.toContain('padding-left');
  });
  it('centres children of a centred column', () => {
    const html = buildEmail(column([label('a', 'Hi')], { layout: { ...blankLayout(), mode: 'column', align: 'center' } }), opts()).html;
    expect(html).toContain('<td align="center" valign="top" bgcolor="#FFFFFF" style="background-color:#FFFFFF;">');
    expect(html).toContain('<td align="center"><p style="margin:0;');
  });
  it('writes borders and per-corner radius on a nested box', () => {
    const card = blankNode({
      id: 'c',
      name: 'Card',
      width: 300,
      height: 60,
      sizing: { horizontal: 'fixed', vertical: 'hug' },
      layout: { ...blankLayout(), mode: 'column', padding: { top: 8, right: 16, bottom: 8, left: 16 } },
      fills: [solid(1, 1, 1)],
      stroke: { paints: [solid(0, 0, 0)], weights: { top: 1, right: 1, bottom: 1, left: 1 }, align: 'inside', dashed: false },
      radius: { tl: 8, tr: 8, br: 0, bl: 0 },
      children: [label('a', 'Hi')],
    });
    const html = buildEmail(column([card]), opts()).html;
    expect(html).toContain(`${TABLE} width="300" style="width:100%; max-width:300px;">`);
    expect(html).toContain('<td valign="top" bgcolor="#FFFFFF" style="padding:8px 16px; background-color:#FFFFFF; border:1px solid #000000; border-radius:8px 8px 0px 0px;">');
  });
});

describe('what becomes an image', () => {
  it('exports a frame without auto-layout as one picture and says so', () => {
    const plain = blankNode({ id: 'p', name: 'Poster', width: 500, height: 300, children: [label('a', 'Hi')] });
    const email = buildEmail(plain, opts());
    expect(email.wholeImage).toBe(true);
    expect(email.liveText).toBe(0);
    expect(email.images).toEqual([{ id: 'p', file: 'images/poster.png', alt: 'Hi', width: 500, height: 300, reason: 'It has no auto-layout' }]);
    expect(email.html).toContain('<td><img src="images/poster.png" width="500" alt="Hi" class="fluid" style="display:block; border:0; outline:none; text-decoration:none; width:100%; max-width:500px; height:auto;"></td>');
  });
  it('caps the container at 640 px and explains it', () => {
    const wide = column([label('a', 'Hi')], { width: 800 });
    const email = buildEmail(wide, opts());
    expect(email.width).toBe(640);
    expect(email.html).toContain('width="640" style="width:100%; max-width:640px;"');
    expect(email.notes).toEqual(['The frame is 800 px wide. The email is capped at 640 px, so wide layers inside it shrink to fit.']);
  });
  it('exports image fills, gradients, groups, rotated and translucent layers', () => {
    const kids = [
      blankNode({ id: '1', name: 'Photo', kind: 'rect', type: 'RECTANGLE', width: 100, height: 50, fills: [{ kind: 'image', scaleMode: 'fill', opacity: 1 }] }),
      blankNode({ id: '2', name: 'Glow', width: 100, height: 50, layout: { ...blankLayout(), mode: 'row' }, fills: [{ kind: 'gradient', type: 'linear', angle: 90, opacity: 1, stops: [] }], children: [label('x', 'In glow')] }),
      blankNode({ id: '3', name: 'Cluster', kind: 'group', type: 'GROUP', width: 100, height: 50, children: [label('y', 'In group')] }),
      label('4', 'Tilted', { rotation: 10, width: 40, height: 20 }),
      blankNode({ id: '5', name: 'Faded', width: 100, height: 50, opacity: 0.5, layout: { ...blankLayout(), mode: 'row' }, children: [label('z', 'In faded')] }),
    ];
    const email = buildEmail(column(kids), opts());
    expect(email.images.map((i) => i.file)).toEqual(['images/photo.png', 'images/glow.png', 'images/cluster.png', 'images/tilted.png', 'images/faded.png']);
    expect(email.liveText).toBe(0);
  });
  it('numbers images that share a layer name', () => {
    const icon = (id: string) => blankNode({ id, name: 'Icon', kind: 'vector', type: 'VECTOR', width: 16, height: 16 });
    const email = buildEmail(column([icon('1'), icon('2'), icon('3')]), opts());
    expect(email.images.map((i) => i.file)).toEqual(['images/icon.png', 'images/icon-2.png', 'images/icon-3.png']);
  });
  it('stretches an image that fills the width', () => {
    const banner = blankNode({ id: 'b', name: 'Banner', kind: 'vector', type: 'VECTOR', width: 600, height: 200, sizing: { horizontal: 'fill', vertical: 'fixed' } });
    expect(buildEmail(column([banner]), opts()).html).toContain('style="display:block; border:0; outline:none; text-decoration:none; width:100%; max-width:600px; height:auto;"');
  });
  it('notes dropped shadows and flattened colours once each', () => {
    const shadow = { kind: 'drop-shadow' as const, color: { r: 0, g: 0, b: 0, a: 0.2 }, x: 0, y: 2, blur: 4, spread: 0 };
    const card = (id: string) => blankNode({ id, name: 'Card', width: 100, height: 40, layout: { ...blankLayout(), mode: 'row' }, fills: [solid(1, 0, 0, 0.5)], effects: [shadow], children: [label(`${id}t`, 'Hi')] });
    const email = buildEmail(column([card('1'), card('2')]), opts());
    expect(email.notes).toEqual(['Translucent colours are written as solid: mail clients do not blend reliably.', 'Shadows and blurs are left out: most mail clients do not draw them.']);
    expect(email.html).toContain('bgcolor="#FF0000"');
  });
});

describe('buttons', () => {
  it('recognises layers named button or btn', () => {
    expect(isButtonName('Button / Primary')).toBe(true);
    expect(isButtonName('btn-buy')).toBe(true);
    expect(isButtonName('SubmitButton')).toBe(true);
    expect(isButtonName('Buttons')).toBe(false);
    expect(isButtonName('Subtn')).toBe(false);
  });
  it('reads padding off the label position when the button has no auto-layout', () => {
    const text = label('t', 'Buy', { x: 20, y: 10, width: 40, height: 20 });
    const button = blankNode({ id: 'b', name: 'btn', width: 80, height: 40, fills: [solid(0, 0, 0)], children: [text] });
    const email = buildEmail(column([button]), opts({ links: { b: 'https://example.com' } }));
    expect(email.html).toContain(`${TABLE} width="80" style="width:100%; max-width:80px;">`);
    expect(email.html).toContain('<td align="center" bgcolor="#000000" style="background-color:#000000;">');
    expect(email.html).toContain('<a href="https://example.com" target="_blank" style="display:block; padding:10px 20px;');
  });
  it('turns a text layer named button into a link', () => {
    const link = label('t', 'Unsubscribe', { name: 'Button link', text: blankText({ characters: 'Unsubscribe', fontSize: 12, decoration: 'underline' }) });
    const email = buildEmail(column([link]), opts({ links: { t: 'https://example.com/out' } }));
    expect(email.buttons).toEqual([{ id: 't', label: 'Unsubscribe' }]);
    expect(email.html).toContain(`<p style="margin:0;"><a href="https://example.com/out" target="_blank" style="${INTER}; font-size:12px; font-weight:400; color:#000000; text-decoration:underline;">Unsubscribe</a></p>`);
  });
  it('links a button that has to be a picture', () => {
    const art = blankNode({ id: 'v', name: 'Play button', kind: 'vector', type: 'VECTOR', width: 48, height: 48 });
    const email = buildEmail(column([art]), opts({ links: { v: 'https://example.com/play' } }));
    expect(email.buttons).toEqual([{ id: 'v', label: 'Play button' }]);
    expect(email.html).toContain('<a href="https://example.com/play" target="_blank" style="text-decoration:none;"><img src="images/play-button.png"');
  });
  it('treats a group of buttons as a container and each button inside as a button', () => {
    const make = (id: string, text: string, x: number) =>
      blankNode({ id, name: 'Button', x, width: 80, height: 40, sizing: { horizontal: 'hug', vertical: 'hug' }, layout: { ...blankLayout(), mode: 'row', padding: { top: 10, right: 20, bottom: 10, left: 20 } }, fills: [solid(0, 0, 0)], children: [label(`${id}t`, text)] });
    const group = blankNode({ id: 'g', name: 'Button group', width: 172, height: 40, sizing: { horizontal: 'hug', vertical: 'hug' }, layout: { ...blankLayout(), mode: 'row', gap: 12 }, children: [make('1', 'Yes', 0), make('2', 'No', 92)] });
    const email = buildEmail(column([group]), opts());
    expect(email.buttons).toEqual([
      { id: '1', label: 'Yes' },
      { id: '2', label: 'No' },
    ]);
    expect(email.html).toContain('<td valign="top" style="padding-left:12px;">');
  });
  it('says when a button holds more than its label', () => {
    const icon = blankNode({ id: 'i', name: 'Icon', kind: 'vector', type: 'VECTOR', width: 16, height: 16 });
    const button = blankNode({ id: 'b', name: 'Button', width: 100, height: 40, layout: { ...blankLayout(), mode: 'row', gap: 8 }, fills: [solid(0, 0, 0)], children: [icon, label('t', 'Go')] });
    const email = buildEmail(column([button]), opts());
    expect(email.notes).toEqual(['Only the label of a button is written. Icons and other layers inside it are left out.']);
    expect(email.images).toEqual([]);
  });
});

describe('columns', () => {
  const side = (id: string, x: number, width: number, over: Partial<SnapNode> = {}) => blankNode({ id, name: id, x, width, height: 60, sizing: { horizontal: 'fill', vertical: 'hug' }, layout: { ...blankLayout(), mode: 'column' }, children: [label(`${id}t`, id)], ...over });
  const row = (children: SnapNode[], over: Partial<SnapNode> = {}) => blankNode({ id: 'row', name: 'Two up', width: 600, height: 60, sizing: { horizontal: 'fill', vertical: 'hug' }, layout: { ...blankLayout(), mode: 'row', gap: 24 }, children, ...over });
  it('stacks wide columns: inline blocks for everyone, a table for Outlook, a media query for phones', () => {
    const email = buildEmail(column([row([side('Left', 0, 288), side('Right', 312, 288)])]), opts());
    expect(email.rows).toEqual([{ id: 'row', name: 'Two up', columns: 2, stacks: true }]);
    expect(email.html).toContain('<div class="stack" style="display:inline-block; width:100%; max-width:312px; vertical-align:top;">');
    expect(email.html).toContain('<div class="stack" style="display:inline-block; width:100%; max-width:288px; vertical-align:top;">');
    expect(email.html).toContain('<td class="stack-gap" style="padding-right:24px;">');
    expect(email.html).toContain('<td width="312" valign="top">');
    expect(email.html).toContain('.stack { display: block !important; width: 100% !important; max-width: 100% !important; }');
    expect(checkMarkup(email.html).problems).toEqual([]);
    expect(checkMarkup(email.html.replace(/<!--\[if mso\]>|<!\[endif\]-->/g, '')).problems).toEqual([]);
  });
  it('keeps the columns within the container, or the last one would drop on a wide screen', () => {
    const email = buildEmail(column([row([side('A', 0, 253.33), side('B', 273.33, 253.33), side('C', 546.66, 253.34)], { width: 800 })], { width: 800 }), opts());
    const widths = (email.html.match(/display:inline-block; width:100%; max-width:([\d.]+)px/g) || []).map((m) => Number(/([\d.]+)px/.exec(m.split('max-width:')[1])?.[1]));
    expect(widths).toHaveLength(3);
    expect(widths.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(640);
  });
  it('leaves an icon beside its text, and does what the person asked for a row', () => {
    const icon = blankNode({ id: 'i', name: 'Icon', kind: 'rect', type: 'RECTANGLE', width: 40, height: 40, fills: [solid(0, 0, 1)] });
    expect(buildEmail(column([row([icon, side('Text', 64, 536)])]), opts()).rows).toEqual([]);
    const kept = buildEmail(column([row([side('Left', 0, 288), side('Right', 312, 288)])]), opts({ stack: { row: false } }));
    expect(kept.rows[0].stacks).toBe(false);
    expect(kept.html).not.toContain('class="stack"');
  });
  it('writes a wrapping row line by line', () => {
    const wrap = row([side('A', 0, 288), side('B', 312, 288), side('C', 0, 288, { y: 84 })], { height: 144, layout: { ...blankLayout(), mode: 'row', wrap: true, gap: 24, crossGap: 24 } });
    const email = buildEmail(column([wrap]), opts());
    expect(email.images).toEqual([]);
    expect(email.rows).toEqual([{ id: 'row/1', name: 'Two up, line 1', columns: 2, stacks: true }]);
    expect(email.html).toContain('<td style="padding-top:24px;">');
  });
});

describe('mixed text and links', () => {
  const run = (characters: string, over: Partial<SnapRun> = {}): SnapRun => ({ ...blankText({ fontSize: 14, lineHeight: { unit: 'px', value: 20 } }), characters, ...over });
  it('writes each stretch of a mixed layer with only what differs', () => {
    const runs = [run('Hello '), run('bold & big', { fontWeight: 700, fontSize: 18 }), run(' and '), run('a link', { link: 'https://example.com/a?b=1&c=2', decoration: 'underline', fill: solid(0, 0, 1) })];
    const text = label('m', 'Hello bold & big and a link', { mixed: ['fontSize'], text: { ...blankText({ characters: 'Hello bold & big and a link', fontSize: 14, lineHeight: { unit: 'px', value: 20 } }), runs } });
    const email = buildEmail(column([text]), opts());
    expect(email.html).toContain('>Hello <span style="font-size:18px; font-weight:700;">bold &amp; big</span> and <a href="https://example.com/a?b=1&amp;c=2" target="_blank" style="color:#0000FF; text-decoration:underline;">a link</a></p>');
    expect(email.notes).toEqual([]);
  });
  it('underlines only the first words when only they are underlined', () => {
    // An underline on the paragraph would run on under every word after it.
    const runs = [run('Terms', { decoration: 'underline' }), run(' and more')];
    const text = label('m', 'Terms and more', { text: { ...blankText({ characters: 'Terms and more', fontSize: 14, lineHeight: { unit: 'px', value: 20 }, decoration: 'underline' }), runs } });
    const html = buildEmail(column([text]), opts()).html;
    expect(html).toContain('><span style="text-decoration:underline;">Terms</span> and more</p>');
    expect(html.split('text-decoration:underline').length).toBe(2);
  });
  it('turns list lines into a list', () => {
    const list = label('l', 'One\nTwo', { text: blankText({ characters: 'One\nTwo', list: 'ordered' }) });
    expect(flat(buildEmail(column([list]), opts()).html)).toMatch(/<ol style="margin:0 0 0 24px; padding:0; [^"]*">\n<li>One<\/li>\n<li>Two<\/li>\n<\/ol>/);
  });
  it('takes links from the layer name, the prototype and the frame around it, and what is typed wins', () => {
    const logo = blankNode({ id: 'logo', name: 'Logo https://example.com/home', kind: 'vector', type: 'VECTOR', width: 100, height: 20 });
    const card = blankNode({ id: 'card', name: 'Card', width: 300, height: 40, link: 'https://example.com/card', layout: { ...blankLayout(), mode: 'column' }, children: [label('t', 'Read')] });
    const email = buildEmail(column([logo, card]), opts());
    expect(email.images[0]).toEqual({ id: 'logo', file: 'images/logo.png', alt: 'Logo', width: 100, height: 20, link: 'https://example.com/home' });
    expect(email.html).toContain('<a href="https://example.com/home" target="_blank" style="text-decoration:none;"><img');
    expect(email.buttons).toEqual([{ id: 't', label: 'Read', link: 'https://example.com/card' }]);
    expect(buildEmail(column([logo]), opts({ links: { logo: 'https://example.com/other' } })).html).toContain('href="https://example.com/other"');
    expect(linkInName('Button mailto:hello@example.com')).toBe('mailto:hello@example.com');
    expect(linkInName('Button')).toBe('');
  });
  it('describes a picture of words with those words', () => {
    const gradient: SnapPaint = { kind: 'gradient', type: 'linear', angle: 90, opacity: 1, stops: [{ position: 0, color: { r: 1, g: 0, b: 0, a: 1 } }] };
    const button = blankNode({ id: 'b', name: 'Button / gradient', width: 150, height: 40, layout: { ...blankLayout(), mode: 'row' }, fills: [gradient], children: [label('t', 'See the\nnew roast')] });
    const out = buildEmail(column([button]), opts());
    expect(out.images[0].alt).toBe('See the new roast');
    expect(out.buttons[0].label).toBe('See the new roast');
    expect(buildEmail(column([{ ...button, alt: 'Shop' }]), opts()).images[0].alt).toBe('Shop');
  });
  it('gives rows of the same name a number', () => {
    const pair = (id: string) => blankNode({ id, name: 'Columns', width: 500, height: 80, sizing: { horizontal: 'fill', vertical: 'hug' }, layout: { ...blankLayout(), mode: 'row', gap: 20 }, children: ['a', 'b'].map((c, i) => blankNode({ id: id + c, name: c, x: i * 260, width: 240, height: 80, sizing: { horizontal: 'fill', vertical: 'hug' }, layout: { ...blankLayout(), mode: 'column' }, children: [label(id + c + 't', 'Words')] })) });
    expect(buildEmail(column([pair('x'), pair('y')]), opts()).rows.map((r) => r.name)).toEqual(['Columns', 'Columns 2']);
  });
  it('writes the description that was typed, and none for a name that says nothing', () => {
    const photo = (name: string) => blankNode({ id: 'p', name, kind: 'rect', type: 'RECTANGLE', width: 200, height: 100, fills: [{ kind: 'image', scaleMode: 'fill', opacity: 1 }] });
    expect(buildEmail(column([photo('image 12')]), opts()).images[0].alt).toBe('');
    expect(buildEmail(column([photo('image 12')]), opts({ alts: { p: 'Two people & a "map"' } })).html).toContain('alt="Two people &amp; a &quot;map&quot;"');
  });
});

describe('dark mode and size', () => {
  it('gives light surfaces and dark text a night colour, and leaves a strong button alone', () => {
    const email = buildEmail(sampleEmail().root, opts({ dark: true }));
    expect(email.html).toContain('<meta name="color-scheme" content="light dark">');
    expect(email.html).toContain('@media (prefers-color-scheme: dark) {');
    expect(email.html).toMatch(/\.bg-2 \{ background-color: #1C1C1C !important; \}/);
    expect(email.html).toMatch(/\[data-ogsc\] \.tx-1 \{ color: #[0-9A-F]{6} !important; \}/);
    expect(email.html).toContain('<td align="center" bgcolor="#6A4366" style=');
    expect(email.darkColours).toBeGreaterThan(3);
  });
  it('uses the dark mode of a variable before working one out', () => {
    const night = { ...(hexToRgb('#123456') as { r: number; g: number; b: number }), a: 1 };
    const root = column([label('a', 'Hi')], { fills: [{ kind: 'solid', color: { r: 1, g: 1, b: 1, a: 1 }, variable: 'surface' }] });
    const variables = [{ name: 'surface', type: 'color' as const, collection: 'Theme', collectionId: 'c', modes: [{ id: '1', name: 'Light', value: { r: 1, g: 1, b: 1, a: 1 } }, { id: '2', name: 'Dark', value: night }] }];
    expect(buildEmail(root, opts({ dark: true, variables })).html).toContain('background-color: #123456 !important;');
  });
  it('holds the preview in one scheme', () => {
    const html = buildEmail(sampleEmail().root, opts({ dark: true })).html;
    expect(emailPreview(html, {}, true)).toContain('@media all {');
    expect(emailPreview(html, {}, false)).toContain('@media not all {');
  });
  it('counts bytes and warns before Gmail cuts the end off', () => {
    expect(byteLength('aé€😀')).toBe(10);
    const many = Array.from({ length: 400 }, (_v, i) => label(`t${i}`, 'A line of text that takes up some room in the email, again and again.', { y: i * 20, height: 20 }));
    const email = buildEmail(column(many), opts());
    expect(email.bytes).toBeGreaterThan(GMAIL_LIMIT);
    expect(email.notes.filter((n) => /Gmail cuts/.test(n))).toHaveLength(1);
  });
});

describe('helpers', () => {
  it('builds web-safe font stacks', () => {
    expect(emailFontStack('Inter')).toBe("'Inter', Arial, Helvetica, sans-serif");
    expect(emailFontStack('Playfair Display')).toBe("'Playfair Display', Georgia, 'Times New Roman', Times, serif");
    expect(emailFontStack('IBM Plex Sans')).toBe("'IBM Plex Sans', Arial, Helvetica, sans-serif");
    expect(emailFontStack('JetBrains Mono')).toBe("'JetBrains Mono', 'Courier New', Courier, monospace");
  });
  it('encodes base64 with the right padding', () => {
    expect(bytesToBase64(new Uint8Array([77, 97, 110]))).toBe('TWFu');
    expect(bytesToBase64(new Uint8Array([77, 97]))).toBe('TWE=');
    expect(bytesToBase64(new Uint8Array([77]))).toBe('TQ==');
    expect(bytesToBase64(new Uint8Array([]))).toBe('');
    expect(bytesToBase64(new Uint8Array([255, 254, 253, 252]))).toBe('//79/A==');
    expect(pngDataUrl(new Uint8Array([137, 80, 78, 71]))).toBe('data:image/png;base64,iVBORw==');
  });
  it('swaps image paths for data URLs in the preview', () => {
    const html = '<img src="images/a.png"><img src="images/b.png"><img src="images/a.png">';
    expect(inlineImages(html, { 'images/a.png': 'data:x' })).toBe('<img src="data:x"><img src="images/b.png"><img src="data:x">');
  });
  it('accepts links a mail client can open', () => {
    expect(isEmailLink('https://example.com/a?b=1')).toBe(true);
    expect(isEmailLink(' mailto:hello@example.com ')).toBe(true);
    expect(isEmailLink('tel:+15550100')).toBe(true);
    expect(isEmailLink('example.com')).toBe(false);
    expect(isEmailLink('javascript:alert(1)')).toBe(false);
    expect(isEmailLink('')).toBe(false);
  });
  it('exports at 2x unless a side would pass 4096 px', () => {
    expect(exportScale(600, 400)).toBe(2);
    expect(exportScale(4096, 100)).toBe(1);
    expect(exportScale(8192, 10)).toBe(0.5);
    expect(exportScale(100, 3000)).toBeCloseTo(1.3653, 3);
  });
});

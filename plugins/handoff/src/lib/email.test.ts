import { describe, expect, it } from 'vitest';
import { DEFAULT_EMAIL_OPTIONS, buildEmail, bytesToBase64, emailFontStack, exportScale, inlineImages, isButtonName, isEmailLink, pngDataUrl, type EmailOptions } from './email';
import { sampleEmail } from './sample';
import { blankLayout, blankNode, blankText, type SnapNode, type SnapPaint } from './snapshot';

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
    expect(email.html.startsWith('<!doctype html>\n<html lang="en">\n<head>\n  <meta charset="utf-8">')).toBe(true);
    expect(email.html).toContain('<title>Weekly digest</title>');
    expect(email.html).toContain('<body style="margin:0; padding:0; background-color:#F1F3F5;">');
    expect(email.html).toContain(`  ${TABLE} width="100%" bgcolor="#F1F3F5" style="background-color:#F1F3F5;">\n    <tr>\n      <td align="center">\n        ${TABLE} align="center" width="600" style="width:100%; max-width:600px;">`);
  });
  it('puts the frame padding and fill on the container cell', () => {
    expect(email.html).toContain('<td valign="top" bgcolor="#FFFFFF" style="padding:40px; background-color:#FFFFFF;">');
  });
  it('uses inline styles only', () => {
    expect(email.html).not.toContain('<style');
    expect(email.html).not.toContain('class=');
    expect(email.html).not.toContain('<div');
  });
  it('keeps text live, with the design font first in a web-safe stack', () => {
    expect(email.liveText).toBe(3);
    expect(email.html).toContain(`<td style="padding-top:24px;"><p style="margin:0; ${INTER}; font-size:28px; line-height:34px; font-weight:700; letter-spacing:-0.01em; color:#12181F;">Your weekly design digest</p></td>`);
    expect(email.html).toContain('Three need a second look before Friday.<br>Open the digest to see what moved.</p>');
    expect(email.html).toContain(`font-size:12px; line-height:16px; font-weight:400; color:#79818D; text-align:center;">You get this because you follow the Pegboard file.</p>`);
  });
  it('writes the button as a padded cell with a link', () => {
    expect(email.buttons).toEqual([{ id: '2:5', label: 'Read the digest' }]);
    expect(email.html).toContain(
      [
        `${TABLE}>`,
        '  <tr>',
        '    <td align="center" bgcolor="#6A4366" style="padding:12px 24px; background-color:#6A4366; border-radius:4px;">',
        `      <a href="#" target="_blank" style="display:inline-block; ${INTER}; font-size:14px; line-height:20px; font-weight:600; color:#FFFFFF; text-decoration:none;">Read the digest</a>`,
        '    </td>',
        '  </tr>',
        '</table>',
      ]
        .map((l) => `                    ${l}`)
        .join('\n'),
    );
  });
  it('lists the vector for export and references it with the layer name as alt text', () => {
    expect(email.images).toEqual([{ id: '2:2', file: 'images/logo.png', alt: 'Logo', width: 120, height: 28 }]);
    expect(email.html).toContain('<td><img src="images/logo.png" width="120" height="28" alt="Logo" style="display:block; border:0; outline:none; text-decoration:none; width:120px; max-width:100%; height:auto;"></td>');
  });
  it('writes a solid rectangle as a coloured cell, not an image', () => {
    expect(email.html).toContain(`${TABLE} width="100%">`);
    expect(email.html).toContain('<td height="1" bgcolor="#D8DDE3" style="height:1px; font-size:0; line-height:0; background-color:#D8DDE3;">&nbsp;</td>');
  });
  it('says nothing was simplified when nothing was', () => {
    expect(email.wholeImage).toBe(false);
    expect(email.notes).toEqual([]);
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
    expect(email.images).toEqual([{ id: 'p', file: 'images/poster.png', alt: 'Poster', width: 500, height: 300 }]);
    expect(email.html).toContain('<td><img src="images/poster.png" width="500" alt="Poster" style="display:block; border:0; outline:none; text-decoration:none; width:100%; max-width:500px; height:auto;"></td>');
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
    expect(email.html).toContain('<td align="center" bgcolor="#000000" style="padding:10px 20px; background-color:#000000;">');
    expect(email.html).toContain('<a href="https://example.com" target="_blank" style="display:inline-block;');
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

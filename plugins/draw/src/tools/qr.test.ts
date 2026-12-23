// QR codes on the canvas: the logo, and a sheet filled from a list in several calls.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Api } from '../handlers';
import { encodeQr, qrParts, qrSvg, type QrStyle } from '../lib/qr';
import { installFakeFigma, type Fake } from '../testing/fakeFigma';

let fake: Fake;
let handlers: Api;
beforeEach(async () => {
  fake = installFakeFigma();
  vi.resetModules();
  handlers = (await import('../handlers')).handlers;
});

const style: QrStyle = { size: 240, quiet: 4, shape: 'dot', fg: '#000000', bg: '#FFFFFF', eyeFrame: 'circle', eyeBall: 'circle', eyeColor: '#B3261E' };
const qr = encodeQr('https://example.com', 'H');
const svg = qrSvg(qr, style, false);
const parts = qrParts(qr, style).map((p) => p.name);
const place = { x: 90, y: 90, w: 60, h: 60 };
const insert = (logo: Parameters<Api['qr.insert']>[0]['logo']) => handlers['qr.insert']({ svg, name: 'QR code', size: 240, background: '#FFFFFF', parts, logo });

describe('qr.insert', () => {
  it('names the parts and copies the logo layer into the middle, in proportion', async () => {
    const mark = fake.add('VECTOR', 'Mark', 500, 500, 200, 100);
    await insert({ id: mark.id, bytes: new Uint8Array(4), ...place });
    const code = fake.page.children.filter((n) => n.name === 'QR code')[0];
    expect(code.children.map((n) => `${n.type} ${n.name}`)).toEqual(['VECTOR Modules', 'VECTOR Eye frames', 'VECTOR Eye centres', 'VECTOR Logo']);
    const logo = code.children[3];
    expect([logo.x, logo.y, logo.width, logo.height]).toEqual([90, 105, 60, 30]);
    // The layer itself stays where it was.
    expect([mark.parent, mark.x, mark.width]).toEqual([fake.page, 500, 200]);
    expect(fake.undoSteps).toBe(1);
  });

  it('keeps a turned or mirrored logo that way, inside its room', async () => {
    const mark = fake.add('VECTOR', 'Mark', 500, 500, 200, 100);
    // A quarter turn: 100 wide and 200 tall as seen.
    mark.relativeTransform = [
      [0, 1, 500],
      [-1, 0, 700],
    ];
    await insert({ id: mark.id, bytes: new Uint8Array(4), ...place });
    // Upside down, which leaves the angle at 0.
    mark.relativeTransform = [
      [1, 0, 500],
      [0, -1, 600],
    ];
    await insert({ id: mark.id, bytes: new Uint8Array(4), ...place });
    const [turned, flipped] = fake.page.children.filter((n) => n.name === 'QR code').map((code) => code.children[3]);
    expect([turned.type, turned.width, turned.height]).toEqual(['VECTOR', 60, 30]);
    // From (105, 150) up to (135, 90): in the middle of its 60 by 60 place.
    expect(turned.relativeTransform).toEqual([
      [0, 1, 105],
      [-1, 0, 150],
    ]);
    expect(flipped.relativeTransform).toEqual([
      [1, 0, 90],
      [0, -1, 135],
    ]);
  });

  it('places the picture when the layer is gone, or when the logo was a file', async () => {
    await insert({ id: '9:404', bytes: new Uint8Array(7), ...place });
    await insert({ id: '', bytes: new Uint8Array(8), ...place });
    const logos = fake.page.children.map((code) => code.children[3]);
    expect(logos.map((n) => n.type)).toEqual(['RECTANGLE', 'RECTANGLE']);
    expect(logos[0].fills).toEqual([{ type: 'IMAGE', imageHash: 'image-7', scaleMode: 'FIT' }]);
  });
});

describe('qr.logo', () => {
  it('reads the selected layer, and asks for one when nothing is selected', async () => {
    await expect(handlers['qr.logo']()).rejects.toThrow('Select the layer to use as the logo first.');
    const mark = fake.add('FRAME', 'Mark', 0, 0, 80, 200);
    fake.select([mark]);
    expect(await handlers['qr.logo']()).toMatchObject({ id: mark.id, name: 'Mark', w: 80, h: 200 });
    expect(mark.exported).toMatchObject({ constraint: { type: 'HEIGHT', value: 256 } });
    // Its picture shows a turned layer as it looks, so the size is that of the box around it.
    mark.relativeTransform = [
      [0, 1, 0],
      [-1, 0, 80],
    ];
    expect(await handlers['qr.logo']()).toMatchObject({ w: 200, h: 80 });
  });
});

describe('qr.sheet', () => {
  const item = (name: string) => ({ name, svg, parts, logo: null });
  const base = { columns: 2, size: 240, background: null, names: true, logo: null };

  it('fills one sheet over several calls and makes one undo step', async () => {
    const first = await handlers['qr.sheet']({ ...base, sheet: '', items: [item('Table 1'), item('Table 2')], from: 0, last: false });
    expect(fake.undoSteps).toBe(0);
    const second = await handlers['qr.sheet']({ ...base, sheet: first.sheet, items: [item('Table 3')], from: 2, last: true });
    expect(second.sheet).toBe(first.sheet);
    expect(fake.undoSteps).toBe(1);
    expect(fake.page.children.map((n) => n.name)).toEqual(['QR codes']);
    const [sheet] = fake.page.children;
    const codes = sheet.children.filter((n) => n.type === 'FRAME');
    expect(codes.map((n) => [n.name, n.x, n.y])).toEqual([['Table 1', 0, 0], ['Table 2', 280, 0], ['Table 3', 0, 310]]);
    const labels = sheet.children.filter((n) => n.type === 'TEXT');
    expect(labels.map((n) => n.characters)).toEqual(['Table 1', 'Table 2', 'Table 3']);
    expect(labels[2].y).toBeGreaterThanOrEqual(310 + 240);
    expect([sheet.width, sheet.height]).toEqual([520, 580]);
    expect(fake.page.selection).toEqual([sheet]);
  });

  it('leaves the page as it was when a code cannot be drawn', async () => {
    const bad = { ...item('Broken'), svg: 'not an svg' };
    await expect(handlers['qr.sheet']({ ...base, sheet: '', items: [item('Fine'), bad], from: 0, last: true })).rejects.toThrow('Figma could not read the generated shape.');
    expect(fake.page.children).toEqual([]);
    expect(fake.undoSteps).toBe(0);
  });

  it('stops when the sheet was deleted between two calls', async () => {
    const first = await handlers['qr.sheet']({ ...base, sheet: '', items: [item('A')], from: 0, last: false });
    fake.page.children[0].remove();
    await expect(handlers['qr.sheet']({ ...base, sheet: first.sheet, items: [item('B')], from: 1, last: true })).rejects.toThrow('The sheet was removed while it was being filled.');
  });
});

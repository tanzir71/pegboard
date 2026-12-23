// Isometric on the canvas: the pictures for the preview, the box made of three layers, side colours and the grid.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Api } from '../handlers';
import { boxFrom, gridSvg, planeMatrix } from '../lib/iso';
import { installFakeFigma, type Fake, type FakeNode } from '../testing/fakeFigma';

let fake: Fake;
let handlers: Api;
beforeEach(async () => {
  fake = installFakeFigma();
  vi.resetModules();
  handlers = (await import('../handlers')).handlers;
});

const colour = (n: FakeNode) => (n.fills as Array<{ color: { r: number; g: number; b: number } }>)[0].color;

describe('isometric.layers', () => {
  it('gives pictures of flat layers and none of sheared ones', async () => {
    const flat = fake.add('FRAME', 'Cover', 0, 0, 200, 100);
    flat.fills = [{ type: 'SOLID', color: { r: 1, g: 0, b: 0 } }];
    const tall = fake.add('FRAME', 'Spine', 300, 0, 50, 100);
    fake.select([flat, tall]);
    const found = await handlers['isometric.layers']({ most: 6 });
    expect(found.map((l) => [l.name, l.w, l.h, l.bytes !== null])).toEqual([['Cover', 200, 100, true], ['Spine', 50, 100, true]]);
    expect(found[0].fill!.toUpperCase()).toBe('#FF0000');
    expect(tall.exported).toMatchObject({ constraint: { type: 'HEIGHT', value: 320 } });
    expect(await handlers['isometric.layers']({ most: 1 })).toHaveLength(1);
    fake.select([flat]);
    handlers['isometric.apply']({ plane: 'top', angle: 30, extrude: false, depth: 24, keepCopy: false });
    expect((await handlers['isometric.layers']({ most: 6 }))[0].bytes).toBeNull();
  });
});

describe('layers that are not plain boxes', () => {
  const params = { plane: 'top', angle: 30, extrude: true, depth: 24, keepCopy: false } as const;
  it('gives round corners and circles sides along their outline', () => {
    const card = fake.add('FRAME', 'Card', 100, 200, 200, 120);
    for (const c of ['topLeft', 'topRight', 'bottomRight', 'bottomLeft']) card[`${c}Radius`] = 16;
    const dot = fake.add('ELLIPSE', 'Dot', 500, 200, 80, 80);
    fake.select([card, dot]);
    expect(handlers['isometric.inspect']()).toMatchObject({ count: 2, loose: 0 });
    expect(handlers['isometric.apply'](params)).toMatchObject({ applied: 2, extruded: 2, failed: 0 });
    for (const group of fake.page.children) {
      expect(group.children.map((n) => n.type)).toEqual(['VECTOR', 'VECTOR', group.children[2].type]);
      expect(group.children.slice(0, 2).map((n) => n.name)).toEqual(['Left face', 'Right face']);
      expect(String(group.children[0].source)).toMatch(/ d="M[^"]*C/);
    }
    // No drawing is left behind, and Reset takes the sides away.
    expect(fake.page.children).toHaveLength(2);
    handlers['isometric.reset']();
    expect(fake.page.children.map((n) => n.type).sort()).toEqual(['ELLIPSE', 'FRAME']);
  });

  it('says which layers have no outline to follow', () => {
    const word = fake.add('TEXT', 'Word', 0, 0, 100, 40);
    const pie = fake.add('ELLIPSE', 'Pie', 0, 100, 80, 80);
    pie.arcData = { startingAngle: 0, endingAngle: 2, innerRadius: 0 };
    fake.select([word, pie]);
    expect(handlers['isometric.inspect']()).toMatchObject({ count: 2, loose: 2 });
    handlers['isometric.apply'](params);
    expect(fake.page.children[0].children.map((n) => n.type)).toEqual(['RECTANGLE', 'RECTANGLE', 'TEXT']);
  });

  it('tells the preview how a layer is turned and rounded', async () => {
    const card = fake.add('FRAME', 'Card', 0, 0, 200, 50);
    card.topLeftRadius = 10;
    card.relativeTransform = [
      [0, 1, 0],
      [-1, 0, 200],
    ];
    fake.select([card]);
    const [seen] = await handlers['isometric.layers']({ most: 1 });
    expect(seen).toMatchObject({ w: 200, h: 50, lean: [[0, 1], [-1, 0]], round: [[10, 10], [0, 0], [0, 0], [0, 0]] });
    // It is taller than wide as it stands.
    expect(card.exported).toMatchObject({ constraint: { type: 'HEIGHT', value: 320 } });
  });
});

describe('side colours', () => {
  it('paints the first side in the chosen colour and the second a step darker', () => {
    const card = fake.add('RECTANGLE', 'Card', 100, 200, 200, 120);
    card.fills = [{ type: 'SOLID', color: { r: 0, g: 0, b: 1 } }];
    fake.select([card]);
    handlers['isometric.apply']({ plane: 'top', angle: 30, extrude: true, depth: 24, keepCopy: false, sides: '#FF0000' });
    const [left, right] = fake.page.children[0].children;
    expect(colour(left)).toEqual({ r: 1, g: 0, b: 0 });
    expect(colour(right).r).toBeCloseTo(0.64 / 0.82, 6);
  });
});

describe('isometric.box', () => {
  it('joins copies of three layers at their edges and leaves the layers alone', async () => {
    const top = fake.add('FRAME', 'Lid', 0, 0, 200, 50);
    const left = fake.add('FRAME', 'Front', 0, 100, 200, 120);
    const right = fake.add('FRAME', 'Side', 0, 300, 100, 240);
    const box = boxFrom({ w: 200, h: 120 }, { w: 100, h: 240 }, false);
    expect(box).toEqual({ w: 200, d: 50, h: 120 });
    expect(await handlers['isometric.box']({ faces: [top.id, left.id, right.id], box, angle: 30, shadow: false })).toEqual({ faces: 3 });
    expect(fake.undoSteps).toBe(1);
    const group = fake.page.children[3];
    expect([group.type, group.name]).toEqual(['GROUP', 'Isometric box']);
    // All three have the proportions of their face, so no frames are needed.
    expect(group.children.map((n) => [n.name, n.type, Math.round(n.width), Math.round(n.height)])).toEqual([
      ['Top', 'FRAME', 200, 50],
      ['Left', 'FRAME', 200, 120],
      ['Right', 'FRAME', 50, 120],
    ]);
    const corner = (n: FakeNode, x: number, y: number) => n.relativeTransform.map((row) => Math.round((row[0] * x + row[1] * y + row[2]) * 100) / 100);
    const [lid, front, side] = group.children;
    // The front hangs from the lid's front-left edge, the side from its front-right edge.
    expect(corner(front, 0, 0)).toEqual(corner(lid, 0, 50));
    expect(corner(front, 200, 0)).toEqual(corner(lid, 200, 50));
    expect(corner(side, 0, 0)).toEqual(corner(lid, 200, 50));
    expect(corner(side, 50, 0)).toEqual(corner(lid, 200, 0));
    expect([top.x, top.width, right.width, right.parent]).toEqual([0, 200, 100, fake.page]);
  });

  it('crops and shades a face in a frame of its own', async () => {
    const photo = fake.add('RECTANGLE', 'Photo', 0, 0, 300, 100);
    await handlers['isometric.box']({ faces: [photo.id, photo.id, photo.id], box: { w: 100, d: 100, h: 100 }, angle: 30, shadow: true });
    const [top, left, right] = fake.page.children[1].children;
    expect([top, left, right].map((n) => [n.type, n.width, n.height, n.clipsContent, n.children.length])).toEqual([
      ['FRAME', 100, 100, true, 1],
      ['FRAME', 100, 100, true, 2],
      ['FRAME', 100, 100, true, 2],
    ]);
    expect([left.children[0].x, left.children[0].y, left.children[0].width]).toEqual([-100, 0, 300]);
    expect(top.relativeTransform[0][0]).toBeCloseTo(planeMatrix('top', 30)[0][0], 10);
  });

  it('squares round corners off, on the copies only', async () => {
    const card = fake.add('FRAME', 'Card', 0, 0, 100, 100);
    card.topLeftRadius = 12;
    await handlers['isometric.box']({ faces: [card.id, card.id, card.id], box: { w: 100, d: 100, h: 100 }, angle: 30, shadow: false });
    const copies = fake.page.children[1].children;
    expect(copies.map((n) => n.cornerRadius)).toEqual([0, 0, 0]);
    expect([card.cornerRadius, card.topLeftRadius]).toEqual([undefined, 12]);
  });

  it('puts a sheared layer on a face flat, and cleans up when a layer is gone', async () => {
    const card = fake.add('FRAME', 'Card', 0, 0, 100, 100);
    fake.select([card]);
    handlers['isometric.apply']({ plane: 'left', angle: 30, extrude: false, depth: 24, keepCopy: false });
    await handlers['isometric.box']({ faces: [card.id, card.id, card.id], box: { w: 100, d: 100, h: 100 }, angle: 30, shadow: false });
    const top = fake.page.children[1].children[0];
    expect(top.getPluginData('iso')).toBe('');
    expect(card.getPluginData('iso')).not.toBe('');
    const before = fake.page.children.length;
    await expect(handlers['isometric.box']({ faces: [card.id, card.id, '9:404'], box: { w: 100, d: 100, h: 100 }, angle: 30, shadow: true })).rejects.toThrow('One of the layers is gone.');
    expect(fake.page.children).toHaveLength(before);
  });
});

describe('isometric.grid', () => {
  it('inserts one vector in a clipped, locked frame', () => {
    const svg = gridSvg({ width: 600, height: 400, spacing: 40, angle: 30, upright: true }, '#9AA7B5', 1);
    expect(handlers['isometric.grid']({ svg, locked: true })).toEqual({ locked: true });
    const [frame] = fake.page.children;
    expect([frame.name, frame.width, frame.height, frame.clipsContent]).toEqual(['Isometric grid', 600, 400, true]);
    expect(frame.children.map((n) => n.name)).toEqual(['Lines']);
    expect((frame as unknown as { locked: boolean }).locked).toBe(true);
    expect(fake.undoSteps).toBe(1);
  });
});

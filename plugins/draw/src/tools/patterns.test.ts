import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Api } from '../handlers';
import { defaultsFor, fillSvg, tileSvg } from '../lib/patterns';
import { installFakeFigma, type Fake } from '../testing/fakeFigma';

let fake: Fake;
let handlers: Api;
beforeEach(async () => {
  fake = installFakeFigma();
  vi.resetModules();
  handlers = (await import('../handlers')).handlers;
});

const DOTS = defaultsFor('dots');
const DUO = defaultsFor('dots-duo');

describe('patterns as layers', () => {
  it('inserts a clipped frame with one named layer per colour over its background', () => {
    const out = fillSvg(DUO, 240, 240);
    expect(handlers['patterns.insert']({ svg: out.inks, name: 'Dots', width: 240, height: 240, background: out.ground, names: out.names })).toEqual({ marks: 2 });
    const [frame] = fake.page.children;
    expect([frame.type, frame.name, frame.width, frame.height, frame.clipsContent]).toEqual(['FRAME', 'Dots', 240, 240, true]);
    expect(frame.children.map((c) => c.name)).toEqual(['Colour 1', 'Colour 2']);
    expect(frame.fills).toHaveLength(1);
    expect(fake.page.selection).toEqual([frame]);
    expect(fake.undoSteps).toBe(1);
  });

  it('leaves the frame clear without a background, and still takes a call without names', () => {
    const out = fillSvg({ ...DOTS, clear: true }, 48, 48);
    handlers['patterns.insert']({ svg: out.inks, name: 'Clear', width: 48, height: 48, background: out.ground });
    expect(fake.page.children[0].fills).toEqual([]);
  });

  it('makes a component when asked', () => {
    const out = fillSvg(DOTS, 48, 48);
    handlers['patterns.insert']({ svg: out.inks, name: 'Dots', width: 48, height: 48, background: out.ground, names: out.names, component: true });
    expect(fake.page.children.map((n) => n.type)).toEqual(['COMPONENT']);
    expect(fake.undoSteps).toBe(1);
  });
});

describe('patterns as pattern fills', () => {
  const tileOf = (kind: string) => {
    const t = tileSvg(defaultsFor(kind));
    return { svg: t.inks, width: t.w, height: t.h, background: t.ground, names: t.names };
  };

  it('fills the selected layers from a tile kept to the left of the page', async () => {
    const card = fake.add('FRAME', 'Card', 300, 40, 100, 100);
    const group = fake.add('GROUP', 'Group', 500, 0, 100, 100);
    fake.select([card, group]);
    const res = await handlers['patterns.fill']({ tile: tileOf('polka'), name: 'Polka dots pattern', width: 800, height: 600 });
    expect(res).toEqual({ applied: 1, skipped: 1, created: false });
    const holder = fake.page.children.filter((n) => n.name === 'Pattern tiles')[0];
    const [tile] = holder.children;
    expect([tile.name, tile.width, tile.height]).toEqual(['Polka dots pattern', 40, 40]);
    expect(holder.x + holder.width).toBeLessThan(300);
    expect(card.fills).toEqual([{ type: 'PATTERN', sourceNodeId: tile.id, tileType: 'RECTANGULAR', scalingFactor: 1, spacing: { x: 0, y: 0 }, horizontalAlignment: 'START' }]);
    expect(fake.undoSteps).toBe(1);
    // What was selected stays selected.
    expect(fake.page.selection).toEqual([card, group]);
  });

  it('uses the same tile again for the same pattern and adds another for a new one', async () => {
    const card = fake.add('FRAME', 'Card', 0, 0, 100, 100);
    fake.select([card]);
    const fill = (kind: string) => handlers['patterns.fill']({ tile: tileOf(kind), name: kind, width: 8, height: 8 });
    await fill('polka');
    await fill('polka');
    const holder = fake.page.children.filter((n) => n.name === 'Pattern tiles')[0];
    expect(holder.children).toHaveLength(1);
    await fill('grid');
    expect(holder.children).toHaveLength(2);
    expect(fake.page.children.filter((n) => n.name === 'Pattern tiles')).toHaveLength(1);
    // Tidied away into a section and renamed, it is still the one.
    const section = fake.add('SECTION', 'Assets', 900, 0, 400, 400);
    section.appendChild(holder);
    holder.name = 'Tiles';
    await fill('polka');
    expect(holder.children).toHaveLength(2);
    expect((card.fills as Array<{ sourceNodeId: string }>)[0].sourceNodeId).toBe(holder.children[0].id);
    expect(fake.page.children.filter((n) => n.name === 'Pattern tiles')).toHaveLength(0);
  });

  it('makes a rectangle when nothing is selected', async () => {
    const res = await handlers['patterns.fill']({ tile: tileOf('grid'), name: 'Grid pattern', width: 320, height: 200 });
    expect(res).toEqual({ applied: 1, skipped: 0, created: true });
    const [rect] = fake.page.selection;
    expect([rect.type, rect.name, rect.width, rect.height]).toEqual(['RECTANGLE', 'Grid pattern', 320, 200]);
  });

  it('never fills a tile with itself', async () => {
    fake.select([fake.add('FRAME', 'Card', 0, 0, 100, 100)]);
    await handlers['patterns.fill']({ tile: tileOf('grid'), name: 'Grid pattern', width: 8, height: 8 });
    const holder = fake.page.children.filter((n) => n.name === 'Pattern tiles')[0];
    fake.select([holder.children[0]]);
    expect(await handlers['patterns.fill']({ tile: tileOf('grid'), name: 'Grid pattern', width: 8, height: 8 })).toEqual({ applied: 0, skipped: 1, created: false });
    expect(holder.removed).toBe(false);
  });

  it('leaves no tile behind when no layer takes the fill', async () => {
    fake.select([fake.add('GROUP', 'Group', 0, 0, 100, 100)]);
    await expect(handlers['patterns.fill']({ tile: tileOf('grid'), name: 'Grid pattern', width: 8, height: 8 })).rejects.toThrow('Try an image fill instead');
    expect(fake.page.children.map((n) => n.name)).toEqual(['Group']);
    expect(fake.undoSteps).toBe(0);
  });
});

describe('patterns as image fills', () => {
  it('fills the selection with a repeating image tile, or makes a rectangle for it', () => {
    const bytes = new Uint8Array([137, 80, 78, 71]);
    const made = handlers['patterns.applyTile']({ bytes, scale: 2, name: 'Dots pattern', width: 800, height: 600 });
    expect(made).toEqual({ applied: 1, skipped: 0, created: true });
    const rect = fake.page.children[0];
    expect([rect.type, rect.name, rect.width, rect.height]).toEqual(['RECTANGLE', 'Dots pattern', 800, 600]);
    expect(rect.fills).toEqual([{ type: 'IMAGE', imageHash: 'image-4', scaleMode: 'TILE', scalingFactor: 0.5 }]);

    const card = fake.add('FRAME', 'Card', 0, 0, 100, 100);
    const group = fake.add('GROUP', 'Group', 0, 0, 100, 100);
    delete (group as Record<string, unknown>).fills;
    fake.select([card, group]);
    expect(handlers['patterns.applyTile']({ bytes, scale: 1, name: 'x', width: 1, height: 1 })).toEqual({ applied: 1, skipped: 1, created: false });
    expect(card.fills).toEqual([{ type: 'IMAGE', imageHash: 'image-4', scaleMode: 'TILE', scalingFactor: 1 }]);
    expect(() => handlers['patterns.applyTile']({ bytes: new Uint8Array(0), scale: 1, name: 'x', width: 1, height: 1 })).toThrow('Figma could not read the tile image.');
  });
});

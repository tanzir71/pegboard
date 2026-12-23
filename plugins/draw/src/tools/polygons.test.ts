import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Api } from '../handlers';
import { DEFAULT_POLYGONS, drawPolygons, polygonSvg } from '../lib/polygons';
import { installFakeFigma, type Fake } from '../testing/fakeFigma';

let fake: Fake;
let handlers: Api;
beforeEach(async () => {
  fake = installFakeFigma();
  vi.resetModules();
  handlers = (await import('../handlers')).handlers;
});

describe('polygon backgrounds', () => {
  it('inserts a clipped frame with one vector per shape, and the lines on top', () => {
    const options = { ...DEFAULT_POLYGONS, lines: true };
    const art = drawPolygons(options, 640, 360);
    const res = handlers['polygons.insert']({ svg: polygonSvg(art, options), name: 'Lagoon background', width: 640, height: 360, lines: true });
    expect(res).toEqual({ shapes: art.shapes.length });
    const [frame] = fake.page.children;
    expect([frame.type, frame.name, frame.width, frame.height, frame.clipsContent]).toEqual(['FRAME', 'Lagoon background', 640, 360, true]);
    expect(frame.children).toHaveLength(art.shapes.length + 1);
    expect(frame.children[art.shapes.length].name).toBe('Lines');
    expect(fake.page.selection).toEqual([frame]);
    expect(fake.undoSteps).toBe(1);
  });

  it('inserts one image, or fills the selected layers with it', () => {
    const bytes = new Uint8Array(9);
    expect(handlers['polygons.image']({ bytes, name: 'Slate background', width: 800, height: 600, fill: false })).toEqual({ applied: 1, skipped: 0, created: true });
    const [rect] = fake.page.children;
    const paint = { type: 'IMAGE', imageHash: 'image-9', scaleMode: 'FILL' };
    expect([rect.type, rect.name, rect.width, rect.height, rect.fills]).toEqual(['RECTANGLE', 'Slate background', 800, 600, [paint]]);

    const card = fake.add('FRAME', 'Card', 0, 0, 100, 100);
    const group = fake.add('GROUP', 'Group', 0, 0, 100, 100);
    delete (group as Record<string, unknown>).fills;
    fake.select([card, group]);
    expect(handlers['polygons.image']({ bytes, name: 'x', width: 1, height: 1, fill: true })).toEqual({ applied: 1, skipped: 1, created: false });
    expect(card.fills).toEqual([paint]);
    expect(fake.undoSteps).toBe(2);
    fake.select([]);
    expect(() => handlers['polygons.image']({ bytes, name: 'x', width: 1, height: 1, fill: true })).toThrow('Select the layers to fill first.');
    expect(() => handlers['polygons.image']({ bytes: new Uint8Array(0), name: 'x', width: 1, height: 1, fill: false })).toThrow('could not read the image');
  });

  it('reads the selected layer as a small picture with its size', async () => {
    await expect(handlers['polygons.picture']()).rejects.toThrow('Select a layer first.');
    const photo = fake.add('RECTANGLE', 'Photo', 0, 0, 2048, 1024);
    fake.select([photo]);
    const res = await handlers['polygons.picture']();
    expect([res.name, res.w, res.h, res.bytes.length]).toEqual(['Photo', 2048, 1024, 5]);
    expect(photo.exported).toEqual({ format: 'PNG', constraint: { type: 'SCALE', value: 0.25 }, useAbsoluteBounds: true });
    expect(handlers['polygons.size']()).toEqual({ w: 2048, h: 1024 });
    photo.visible = false;
    await expect(handlers['polygons.picture']()).rejects.toThrow('Photo is hidden.');
    // Reading changes nothing in the file.
    expect(fake.undoSteps).toBe(0);
  });

  it('reads a turned layer as if it were not, from a copy that it removes again', async () => {
    const photo = fake.add('RECTANGLE', 'Photo', 40, 40, 300, 100);
    photo.relativeTransform = [
      [0, 1, 40],
      [-1, 0, 340],
    ];
    fake.select([photo]);
    const res = await handlers['polygons.picture']();
    expect([res.w, res.h, res.bytes.length]).toEqual([300, 100, 5]);
    // The turned layer itself was not exported, and nothing is left behind.
    expect(photo.exported).toBeUndefined();
    expect(fake.page.children).toEqual([photo]);
    expect(photo.relativeTransform[0][1]).toBe(1);
  });
});

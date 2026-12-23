// Blobs on the canvas: pictures as fills, and scenes that need a frame.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Api } from '../handlers';
import { blobPath, scatterPaths, shapeSvg } from '../lib/blobs';
import { installFakeFigma, type Fake } from '../testing/fakeFigma';

let fake: Fake;
let handlers: Api;
beforeEach(async () => {
  fake = installFakeFigma();
  vi.resetModules();
  handlers = (await import('../handlers')).handlers;
});

const svg = shapeSvg(200, 200, [{ d: blobPath({ seed: 7, complexity: 6, contrast: 0.5, size: 200 }), opacity: 1 }], { fill: '#6A4366' });

describe('blobs.insert', () => {
  it('fills the blob with a picture from the file or a dropped one', () => {
    handlers['blobs.insert']({ svg, name: 'Blob', picture: { hash: 'image-9', bytes: null } });
    handlers['blobs.insert']({ svg, name: 'Blob', picture: { hash: '', bytes: new Uint8Array(12) } });
    expect(fake.page.children.map((n) => n.fills)).toEqual([[{ type: 'IMAGE', imageHash: 'image-9', scaleMode: 'FILL' }], [{ type: 'IMAGE', imageHash: 'image-12', scaleMode: 'FILL' }]]);
    expect(fake.undoSteps).toBe(2);
  });

  it('keeps a scene in a clipped frame of its size, with or without a background', () => {
    const scene = shapeSvg(1200, 600, scatterPaths({ seed: 7, width: 1200, height: 600, count: 5, largest: 0.4, complexity: 6, contrast: 0.5 }), { fill: '#6A4366' });
    expect(handlers['blobs.insert']({ svg: scene, name: 'Blobs', frame: { background: null } })).toEqual({ layers: 5 });
    handlers['blobs.insert']({ svg: scene, name: 'Blobs', frame: { background: '#FFFFFF' } });
    const [clear, white] = fake.page.children;
    expect([clear.type, clear.clipsContent, clear.width, clear.height, clear.fills]).toEqual(['FRAME', true, 1200, 600, []]);
    expect(white.fills).toEqual([{ type: 'SOLID', color: { r: 1, g: 1, b: 1 }, opacity: 1 }]);
  });
});

describe('blobs.picture', () => {
  const photo = (hash: string, visible = true) => ({ type: 'IMAGE', imageHash: hash, scaleMode: 'FILL', visible });

  it('takes the top visible picture of the layer, or the first one inside it', async () => {
    const card = fake.add('FRAME', 'Card', 0, 0, 200, 200);
    const cover = fake.add('RECTANGLE', 'Cover', 0, 0, 200, 100, card);
    cover.fills = [photo('image-3'), photo('image-5'), photo('image-7', false)];
    fake.select([card]);
    expect(await handlers['blobs.picture']()).toMatchObject({ hash: 'image-5', name: 'Cover', w: 640, h: 480 });
    card.fills = [photo('image-8')];
    expect(await handlers['blobs.picture']()).toMatchObject({ hash: 'image-8', name: 'Card' });
  });

  it('says so when there is none', async () => {
    await expect(handlers['blobs.picture']()).rejects.toThrow('Select a layer with an image fill first.');
    const label = fake.add('TEXT', 'Label', 0, 0, 80, 20);
    label.fills = (globalThis as unknown as { figma: { mixed: unknown } }).figma.mixed;
    fake.select([label]);
    await expect(handlers['blobs.picture']()).rejects.toThrow('There is no image fill in Label.');
  });
});

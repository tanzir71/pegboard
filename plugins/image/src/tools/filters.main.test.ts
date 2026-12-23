// The sandbox half of Filters against a small fake of the Figma API: what it reads, what it leaves on a layer, and undo.
import { beforeEach, describe, expect, it } from 'vitest';
import { FakeNode, installFigma, type FakeFigma } from '../testing/fakeFigma';
import { filtersHandlers as handlers } from './filters.main';

let fake: FakeFigma;
beforeEach(() => {
  fake = installFigma();
  fake.addImage('photo');
});

type Paint = { type: string; imageHash?: string; visible?: boolean; scaleMode?: string; opacity?: number };
const image = (hash = 'photo', extra: Partial<Paint> = {}): Paint => ({ type: 'IMAGE', imageHash: hash, scaleMode: 'FILL', visible: true, ...extra });
const photo = (props: Record<string, unknown> = {}) => fake.add('RECTANGLE', { name: 'Photo', fills: [image()], ...props });
const fills = (node: FakeNode) => node.fills as Paint[];
const shown = (node: FakeNode) => fills(node).filter((p) => p.visible !== false).map((p) => p.imageHash);
const hidden = (node: FakeNode) => fills(node).filter((p) => p.visible === false).map((p) => p.imageHash);
const bytes = (...n: number[]) => new Uint8Array(n);
const select = (...nodes: FakeNode[]) => (fake.currentPage.selection = nodes);
const recipe = { stack: [{ kind: 'invert' }], side: 1200 };

describe('filters.list', () => {
  it('lists the selected layers with an image and counts the others', async () => {
    const a = photo();
    const b = photo({ name: 'Second' });
    select(a, fake.add('TEXT', { fills: fake.mixed }), fake.add('GROUP'), fake.add('RECTANGLE', { fills: [image('photo', { visible: false })] }), b);
    expect(await handlers['filters.list']()).toEqual({ images: [{ nodeId: a.id, name: 'Photo', filtered: false }, { nodeId: b.id, name: 'Second', filtered: false }], others: 3 });
  });
  it('is empty when nothing is selected', async () => {
    expect(await handlers['filters.list']()).toEqual({ images: [], others: 0 });
  });
});

describe('filters.read', () => {
  it('reads the first selected image, or the one asked for', async () => {
    const a = photo();
    const b = photo({ name: 'Second' });
    select(a, b);
    expect(await handlers['filters.read']()).toMatchObject({ nodeId: a.id, kind: 'fill', selected: 2, fromOriginal: false });
    expect(await handlers['filters.read']({ nodeId: b.id })).toMatchObject({ nodeId: b.id, name: 'Second' });
  });
  it('says what is wrong when there is nothing to read', async () => {
    await expect(handlers['filters.read']()).rejects.toThrow('Select an image or a layer first.');
    const gone = photo();
    gone.remove();
    await expect(handlers['filters.read']({ nodeId: gone.id })).rejects.toThrow('That layer is gone.');
  });
});

describe('filters.apply', () => {
  it('replaces the image, keeps the original hidden below it and remembers the effects', async () => {
    const node = photo({ fills: [{ type: 'SOLID' }, image('photo', { opacity: 0.5, scaleMode: 'FIT' })] });
    select(node);
    const done = await handlers['filters.apply']({ nodeId: node.id, bytes: bytes(1), mode: 'replace', recipe });
    expect(done).toEqual({ mode: 'replace', layerId: node.id, name: 'Photo', place: 'above', covers: false });
    expect(fills(node).map((p) => p.type)).toEqual(['SOLID', 'IMAGE', 'IMAGE']);
    expect(fills(node)[1]).toMatchObject({ imageHash: 'photo', visible: false });
    expect(fills(node)[2]).toMatchObject({ imageHash: 'made-1', visible: true, opacity: 0.5, scaleMode: 'FIT' });
    expect(fake.undoSteps).toBe(1);
    expect(await handlers['filters.list']()).toMatchObject({ images: [{ filtered: true }] });
    // Opened again, it hands out the untouched image and the effects.
    const again = await handlers['filters.read']();
    expect(again).toMatchObject({ fromOriginal: true, recipe });
    expect(Array.from(again.bytes)).toEqual(Array.from(fake.images.get('photo') as Uint8Array));
  });
  it('keeps one original however often it is applied', async () => {
    const node = photo();
    for (const n of [1, 2, 3]) await handlers['filters.apply']({ nodeId: node.id, bytes: bytes(n), mode: 'replace', recipe });
    expect(hidden(node)).toEqual(['photo']);
    expect(shown(node)).toEqual(['made-3']);
  });
  it('starts afresh when somebody put another image in the layer', async () => {
    const node = photo();
    await handlers['filters.apply']({ nodeId: node.id, bytes: bytes(1), mode: 'replace', recipe });
    fake.addImage('other');
    node.fills = [image('other')];
    select(node);
    expect(await handlers['filters.read']()).toMatchObject({ fromOriginal: false });
    await handlers['filters.apply']({ nodeId: node.id, bytes: bytes(2), mode: 'replace', recipe });
    expect(hidden(node)).toEqual(['other']);
  });
  it('drops effects that are too long to store, never the way back', async () => {
    const node = photo();
    await handlers['filters.apply']({ nodeId: node.id, bytes: bytes(1), mode: 'replace', recipe: 'x'.repeat(100000) });
    expect(node.data['pegboard-image-original'].length).toBeLessThan(200);
    expect(await handlers['filters.restore']({ nodeIds: [node.id] })).toEqual({ restored: 1, skipped: 0 });
  });
  it('adds a copy above a shape and leaves the shape alone', async () => {
    const node = photo({ x: 40, y: 30 });
    const above = photo({ name: 'Above' });
    const done = await handlers['filters.apply']({ nodeId: node.id, bytes: bytes(1), mode: 'layer', recipe });
    const list = fake.currentPage.children as FakeNode[];
    expect(list.map((n) => n.name)).toEqual(['Photo', 'Photo filtered', 'Above']);
    expect(list.indexOf(above)).toBe(2);
    expect([list[1].x, list[1].y]).toEqual([40, 30]);
    expect(done.layerId).toBe(list[1].id);
    expect(shown(node)).toEqual(['photo']);
    expect(hidden(list[1])).toEqual(['photo']);
    select(list[1]);
    expect(await handlers['filters.read']()).toMatchObject({ fromOriginal: true, recipe });
  });
  it('copies only the picture of a frame, and a layer without an image as it looks', async () => {
    const frame = fake.add('FRAME', { name: 'Card', layoutMode: 'NONE', clipsContent: true, fills: [image()], width: 300, height: 200 });
    fake.add('TEXT', {}, frame);
    const first = await handlers['filters.apply']({ nodeId: frame.id, bytes: bytes(1), mode: 'layer', recipe });
    const copy = fake.nodes.get(first.layerId) as FakeNode;
    expect([copy.type, copy.width, copy.height, copy.children]).toEqual(['RECTANGLE', 300, 200, undefined]);
    const text = fake.add('TEXT', { name: 'Title', width: 80, height: 20 });
    const second = await handlers['filters.apply']({ nodeId: text.id, bytes: bytes(2), mode: 'layer', recipe });
    expect(shown(fake.nodes.get(second.layerId) as FakeNode)).toEqual(['made-2']);
    await expect(handlers['filters.apply']({ nodeId: text.id, bytes: bytes(3), mode: 'replace' })).rejects.toThrow('no image fill to replace');
  });
  it('takes one undo step for several images', async () => {
    const nodes = [photo(), photo(), photo()];
    for (const node of nodes) await handlers['filters.apply']({ nodeId: node.id, bytes: bytes(1), mode: 'replace', recipe, commit: false });
    expect(fake.undoSteps).toBe(0);
    handlers['filters.commit']();
    expect(fake.undoSteps).toBe(1);
  });
});

describe('new layers in frames and instances', () => {
  const layer = (node: FakeNode, n = 1) => handlers['filters.apply']({ nodeId: node.id, bytes: bytes(n), mode: 'layer', recipe });
  const names = (node: FakeNode) => (node.children as FakeNode[]).map((c) => c.name);

  it('goes under the contents of a frame, and follows its size', async () => {
    const frame = fake.add('FRAME', { name: 'Card', layoutMode: 'VERTICAL', clipsContent: true, fills: [image()], width: 300, height: 200 });
    fake.add('TEXT', { name: 'Title' }, frame);
    expect(await layer(frame)).toMatchObject({ place: 'inside', covers: false });
    expect(names(frame)).toEqual(['Card filtered', 'Title']);
    expect((frame.children as FakeNode[])[0]).toMatchObject({ width: 300, height: 200, layoutPositioning: 'ABSOLUTE', constraints: { horizontal: 'STRETCH', vertical: 'STRETCH' } });
    // With the first layer on top, the bottom is at the end of the list.
    const other = fake.add('FRAME', { name: 'Stack', layoutMode: 'VERTICAL', itemReverseZIndex: true, clipsContent: true, fills: [image()] });
    fake.add('TEXT', { name: 'Title' }, other);
    await layer(other);
    expect(names(other)).toEqual(['Title', 'Stack filtered']);
  });
  it('keeps the corners of a frame that does not clip', async () => {
    const frame = fake.add('FRAME', { layoutMode: 'NONE', clipsContent: false, cornerRadius: 24, fills: [image()] });
    await layer(frame);
    expect((frame.children as FakeNode[])[0].cornerRadius).toBe(24);
  });
  it('says so when it hides what an instance holds', async () => {
    const main = fake.add('COMPONENT', { name: 'Cover', layoutMode: 'NONE', clipsContent: true, cornerRadius: 12, fills: [image()] });
    fake.add('TEXT', { name: 'Title' }, main);
    const copy = fake.instance(main, { name: 'Cover copy' });
    const done = await layer(copy);
    expect(done).toMatchObject({ place: 'above', covers: true });
    expect((fake.nodes.get(done.layerId) as FakeNode).cornerRadius).toBe(12);
  });
  it('adds nothing to an instance that already shows the layer through its component', async () => {
    const main = fake.add('COMPONENT', { name: 'Cover', layoutMode: 'NONE', clipsContent: true, fills: [image()] });
    const dot = fake.add('ELLIPSE', { name: 'Dot', width: 20, height: 20, fills: [image()] }, main);
    const copy = fake.instance(main, { name: 'Renamed', x: 300 });
    const before = names(fake.currentPage).length;
    await layer(main);
    expect(await layer(copy)).toMatchObject({ place: 'inside', covers: false });
    await layer(dot);
    await layer((copy.children as FakeNode[]).find((c) => c.name === 'Dot') as FakeNode);
    expect(names(fake.currentPage)).toHaveLength(before);
    expect(names(main)).toEqual(['Cover filtered', 'Dot', 'Dot filtered']);
  });
  it('does not make a second mask out of a masking layer', async () => {
    const done = await layer(photo({ isMask: true }));
    expect((fake.nodes.get(done.layerId) as FakeNode).isMask).not.toBe(true);
  });
});

describe('components and paint styles', () => {
  const apply = (node: { nodeId: string }, n = 1) => handlers['filters.apply']({ nodeId: node.nodeId, bytes: bytes(n), mode: 'replace', recipe, commit: false });
  const changed = (node: FakeNode) => Object.prototype.hasOwnProperty.call(node, 'ownFills');

  it('does the component first, so its instance keeps following it', async () => {
    const main = fake.add('COMPONENT', { name: 'Cover', fills: [image()] });
    fake.add('RECTANGLE', { name: 'Inner', fills: [image()] }, main);
    const copy = fake.instance(main, { name: 'Copy' });
    const inner = (copy.children as FakeNode[])[0];
    select(inner, copy, (main.children as FakeNode[])[0], main);
    const { images } = await handlers['filters.list']();
    expect(images.map((i) => i.name)).toEqual(['Inner', 'Cover', 'Inner', 'Copy']);
    expect(images[0].nodeId).toBe((main.children as FakeNode[])[0].id);
    for (const i of images) await apply(i);
    expect([copy, inner].map(changed)).toEqual([false, false]);
    expect([copy, inner].map(shown)).toEqual([['made-1'], ['made-1']]);
    await apply({ nodeId: main.id }, 2);
    expect(shown(copy)).toEqual(['made-2']);
    // Reset counts the instances that came back with their component.
    expect(await handlers['filters.restore']({ nodeIds: images.map((i) => i.nodeId).reverse() })).toEqual({ restored: 4, skipped: 0 });
    expect([copy, inner].map(changed)).toEqual([false, false]);
  });
  it('links the paint style again on Reset, unless the fills changed since', async () => {
    fake.styles.set('S:photo', { id: 'S:photo', type: 'PAINT', paints: [image()] });
    const linked = async () => {
      const node = photo();
      await node.setFillStyleIdAsync('S:photo');
      await apply({ nodeId: node.id }, 1);
      await apply({ nodeId: node.id }, 2);
      expect(node.fillStyleId).toBe('');
      return node;
    };
    const node = await linked();
    await handlers['filters.restore']({ nodeIds: [node.id] });
    expect(node.fillStyleId).toBe('S:photo');
    const tinted = await linked();
    tinted.fills = fills(tinted).concat({ type: 'SOLID' });
    await handlers['filters.restore']({ nodeIds: [tinted.id] });
    expect(tinted.fillStyleId).toBe('');
    expect(fills(tinted).map((p) => p.type)).toEqual(['IMAGE', 'SOLID']);
  });
});

describe('filters.restore', () => {
  it('puts the original back with everything else as it was', async () => {
    const before = [{ type: 'SOLID' }, image('photo', { opacity: 0.4 })];
    const node = photo({ fills: before });
    await handlers['filters.apply']({ nodeId: node.id, bytes: bytes(1), mode: 'replace', recipe });
    fake.undoSteps = 0;
    expect(await handlers['filters.restore']({ nodeIds: [node.id] })).toEqual({ restored: 1, skipped: 0 });
    expect(node.fills).toEqual(before);
    expect(node.data['pegboard-image-original']).toBe('');
    expect(fake.undoSteps).toBe(1);
  });
  it('counts what it cannot restore, and makes no undo step for nothing', async () => {
    const plain = photo();
    const gone = photo();
    gone.remove();
    expect(await handlers['filters.restore']({ nodeIds: [plain.id, gone.id, '9:9'] })).toEqual({ restored: 0, skipped: 3 });
    expect(fake.undoSteps).toBe(0);
    expect(shown(plain)).toEqual(['photo']);
  });
  it('works for layers of an earlier version, which kept no hidden fill, while the file still has the image', async () => {
    const node = photo({ fills: [image('made-1')], data: { 'pegboard-image-original': JSON.stringify({ result: 'made-1', original: 'photo' }) } });
    expect((await handlers['filters.restore']({ nodeIds: [node.id] })).restored).toBe(1);
    expect(shown(node)).toEqual(['photo']);
    const lost = photo({ fills: [image('made-1')], data: { 'pegboard-image-original': JSON.stringify({ result: 'made-1', original: 'missing' }) } });
    expect((await handlers['filters.restore']({ nodeIds: [lost.id] })).skipped).toBe(1);
    expect(shown(lost)).toEqual(['made-1']);
  });
});

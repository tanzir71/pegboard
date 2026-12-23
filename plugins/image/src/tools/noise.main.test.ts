// The sandbox half of Noise and Mesh: where the texture goes, what it replaces, and components with their instances.
import { beforeEach, describe, expect, it } from 'vitest';
import { FakeNode, installFigma, type FakeFigma } from '../testing/fakeFigma';
import { meshHandlers } from './mesh.main';
import { noiseHandlers } from './noise.main';

let fake: FakeFigma;
beforeEach(() => {
  fake = installFigma();
});

const SOLID = { type: 'SOLID', color: { r: 1, g: 1, b: 1 } };
const select = (...nodes: FakeNode[]) => (fake.currentPage.selection = nodes);
const names = (parent: FakeNode = fake.currentPage) => (parent.children as FakeNode[]).map((n) => n.name);
const covers = (parent: FakeNode = fake.currentPage) => (parent.children as FakeNode[]).filter((n) => n.name === 'Noise' && n.visible);
const card = (props: Record<string, unknown> = {}) => fake.add('RECTANGLE', { name: 'Card', cornerRadius: 8, fills: [SOLID], ...props });
const frame = (type = 'FRAME', props: Record<string, unknown> = {}) => {
  const node = fake.add(type, { name: 'Frame', layoutMode: 'VERTICAL', clipsContent: true, fills: [SOLID], ...props });
  fake.add('TEXT', { name: 'Title' }, node);
  return node;
};
const noise = (mode: 'layer' | 'fill', n = 1) => noiseHandlers['noise.apply']({ bytes: new Uint8Array([n]), blend: 'MULTIPLY', opacity: 0.5, mode, density: 2 });

describe('noise as a layer', () => {
  it('covers shapes from above and frames from inside, and replaces itself', async () => {
    const shape = card({ x: 30 });
    const box = frame();
    select(shape, box);
    expect(await noise('layer')).toEqual({ applied: 2, replaced: 0, skipped: 0 });
    expect(names()).toEqual(['Card', 'Noise', 'Frame']);
    expect(names(box)).toEqual(['Title', 'Noise']);
    expect(covers()[0]).toMatchObject({ x: 30, cornerRadius: 8, blendMode: 'MULTIPLY', opacity: 0.5, fills: [{ scaleMode: 'TILE', scalingFactor: 0.5 }] });
    expect(await noise('layer')).toEqual({ applied: 2, replaced: 2, skipped: 0 });
    expect(covers().concat(covers(box))).toHaveLength(2);
    expect(fake.undoSteps).toBe(2);
  });
  it('works with the cover selected as well, or on its own', async () => {
    const shape = card();
    select(shape);
    await noise('layer');
    select(shape, covers()[0]);
    expect(await noise('layer')).toEqual({ applied: 1, replaced: 1, skipped: 0 });
    select(covers()[0]);
    expect(await noise('layer')).toEqual({ applied: 1, replaced: 1, skipped: 0 });
    expect(names()).toEqual(['Card', 'Noise']);
  });
  it('treats copies as layers of their own', async () => {
    const box = frame();
    const shape = card();
    select(box, shape);
    await noise('layer');
    // Copy the frame with everything in it, and the shape along with its cover.
    const boxCopy = box.clone();
    for (const child of box.children as FakeNode[]) boxCopy.appendChild(child.clone());
    const pair = [shape, covers()[0]].map((n) => n.clone());
    select(boxCopy, pair[0]);
    expect(await noise('layer', 2)).toEqual({ applied: 2, replaced: 2, skipped: 0 });
    expect(covers(boxCopy)).toHaveLength(1);
    expect(covers()).toHaveLength(2);
    // The first ones are as they were.
    expect([covers(box)[0], covers()[0]].map((n) => (n.fills as Array<{ imageHash: string }>)[0].imageHash)).toEqual(['made-1', 'made-1']);
  });
  it('stays on top in auto layout that stacks the first on top', async () => {
    const box = frame('FRAME', { itemReverseZIndex: true });
    select(box);
    await noise('layer');
    expect(names(box)).toEqual(['Noise', 'Title']);
  });
  it('covers a component and its instance once', async () => {
    const main = frame('COMPONENT');
    const copy = fake.instance(main, { name: 'Copy' });
    select(copy, main);
    for (const replaced of [0, 1]) {
      expect(await noise('layer')).toEqual({ applied: 2, replaced, skipped: 0 });
      expect([covers(main), covers(copy), covers()].map((l) => l.length)).toEqual([1, 1, 0]);
    }
    // On the instance alone, the texture it has from its component gives way to its own.
    select(copy);
    expect(await noise('layer', 2)).toEqual({ applied: 1, replaced: 1, skipped: 0 });
    expect([covers(main), covers(copy), covers()].map((l) => l.length)).toEqual([1, 0, 1]);
  });
  it('replaces the covers of an earlier version', async () => {
    const shape = card();
    fake.add('RECTANGLE', { name: 'Noise', data: { 'pegboard-noise-for': shape.id } });
    select(shape);
    expect(await noise('layer')).toMatchObject({ replaced: 1 });
    expect(covers()).toHaveLength(1);
  });
});

describe('noise as a fill', () => {
  it('keeps one texture on a layer, a component and its instance', async () => {
    const main = frame('COMPONENT');
    const copy = fake.instance(main);
    const shape = card();
    select(copy, shape, main, fake.add('GROUP'));
    expect(await noise('fill')).toEqual({ applied: 3, replaced: 0, skipped: 1 });
    expect(await noise('fill', 2)).toEqual({ applied: 3, replaced: 2, skipped: 1 });
    for (const node of [shape, main, copy]) expect((node.fills as Array<{ imageHash?: string }>).map((f) => f.imageHash)).toEqual([undefined, 'made-2']);
    expect(Object.prototype.hasOwnProperty.call(copy, 'ownFills')).toBe(false);
  });
});

describe('mesh.apply', () => {
  const mesh = (mode: 'fill' | 'rect') => meshHandlers['mesh.apply']({ bytes: new Uint8Array([7]), mode, width: 400, height: 300 });
  it('fills what has an area, and leaves instances tied to their component', async () => {
    const main = frame('COMPONENT');
    const copy = fake.instance(main);
    select(copy, main, card(), fake.add('LINE', { height: 0 }), fake.add('GROUP'));
    expect(await mesh('fill')).toMatchObject({ applied: 3, skipped: 2 });
    expect(copy.fills).toEqual([{ type: 'IMAGE', imageHash: 'made-7', scaleMode: 'FILL' }]);
    expect(Object.prototype.hasOwnProperty.call(copy, 'ownFills')).toBe(false);
  });
  it('refuses a selection of lines', async () => {
    select(fake.add('LINE', { height: 0 }));
    await expect(mesh('fill')).rejects.toThrow('None of the selected layers can take a fill.');
  });
});

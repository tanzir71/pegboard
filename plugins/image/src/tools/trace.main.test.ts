// The sandbox half of Trace: what it reads, and that the vectors land as large, as cropped and as turned as the picture.
import { beforeEach, describe, expect, it } from 'vitest';
import type { Matrix } from '../lib/geometry';
import { FakeNode, installFigma, type FakeFigma } from '../testing/fakeFigma';
import { filtersHandlers } from './filters.main';
import { traceHandlers as handlers } from './trace.main';

let fake: FakeFigma;
beforeEach(() => {
  fake = installFigma();
  fake.addImage('logo');
});

const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="80" viewBox="0 0 120 80"><path d="M 0 0 L 9 9" /><path d="M 5 5 L 9 9" /></svg>';
const logo = (props: Record<string, unknown> = {}, paint: Record<string, unknown> = {}, parent?: FakeNode) => fake.add('RECTANGLE', { name: 'Logo', width: 240, height: 160, fills: [{ type: 'IMAGE', imageHash: 'logo', scaleMode: 'FILL', visible: true, ...paint }], ...props }, parent);
const insert = async (node: FakeNode) => {
  const done = await handlers['trace.insert']({ nodeId: node.id, svg });
  const frame = fake.nodes.get(done.id) as FakeNode;
  return { done, frame, size: [frame.width, frame.height].map((n) => Math.round(n * 100) / 100), drawn: /transform="matrix\(([^)]*)\)/.exec(String(frame.svg)) };
};

describe('trace.read', () => {
  it('reads the image that shows, not the original behind a filter', async () => {
    const node = logo();
    await filtersHandlers['filters.apply']({ nodeId: node.id, bytes: new Uint8Array([5]), mode: 'replace' });
    fake.currentPage.selection = [node];
    const read = await handlers['trace.read']();
    expect(Array.from(read.bytes)).toEqual([5]);
    expect(read.fromOriginal).toBe(false);
  });
});

describe('trace.insert', () => {
  it('scales the shapes to the picture and leaves no group behind', async () => {
    const { done, frame, size, drawn } = await insert(logo({ x: 10, y: 20 }));
    expect(size).toEqual([240, 160]);
    expect(drawn && drawn[1]).toBe('2 0 0 2 0 0');
    expect((frame.children as FakeNode[]).map((n) => n.type)).toEqual(['VECTOR', 'VECTOR']);
    expect(done).toMatchObject({ name: 'Logo traced', vectors: 2 });
    expect([frame.x, frame.y]).toEqual([290, 20]);
  });
  it('cuts off what a square layer cuts off, and lines up with a fitted picture', async () => {
    const square = await insert(logo({ width: 160 }));
    expect(square.size).toEqual([160, 160]);
    expect(square.drawn && square.drawn[1]).toBe('2 0 0 2 -40 0');
    const fitted = await insert(logo({ width: 120, height: 160, y: 1000 }, { scaleMode: 'FIT' }));
    expect(fitted.size).toEqual([120, 80]);
    expect(fitted.frame.y).toBe(1040);
  });
  it('follows a crop, a stretch and a tile', async () => {
    const half: Matrix = [
      [0.5, 0, 0.1],
      [0, 0.5, 0.2],
    ];
    const crop = await insert(logo({}, { scaleMode: 'CROP', imageTransform: half }));
    expect(crop.size).toEqual([240, 160]);
    expect(crop.drawn && crop.drawn[1]).toBe('4 0 0 4 -48 -64');
    const all: Matrix = [
      [1, 0, 0],
      [0, 1, 0],
    ];
    const stretched = await insert(logo({ height: 40, y: 1000 }, { scaleMode: 'CROP', imageTransform: all }));
    expect(stretched.drawn && stretched.drawn[1]).toBe('2 0 0 0.5 0 0');
    const tile = await insert(logo({ y: 2000 }, { scaleMode: 'TILE', scalingFactor: 0.25 }));
    expect(tile.size).toEqual([60, 40]);
  });
  it('is turned like the layer, clear of it, at the same height', async () => {
    const turn: Matrix = [
      [0, -1, 500],
      [1, 0, 100],
    ];
    const { frame } = await insert(logo({ relativeTransform: turn }));
    expect(frame.relativeTransform.map((row) => row.slice(0, 2))).toEqual([
      [0, -1],
      [1, 0],
    ]);
    expect(frame.y).toBe(100);
  });
  it('lines later traces up to the right, and past what is in the way', async () => {
    const node = logo();
    await insert(node);
    expect((await insert(node)).frame.x).toBe(560);
    fake.add('FRAME', { name: 'Next screen', x: 850, width: 300, height: 300 });
    expect((await insert(node)).frame.x).toBe(1190);
  });
  it('matches the drawn size of a layer without an image', async () => {
    const { size, frame } = await insert(logo({ x: 5, y: 6, width: 60, height: 40, fills: [] }));
    expect(size).toEqual([60, 40]);
    expect([frame.x, frame.y]).toEqual([105, 6]);
  });
});

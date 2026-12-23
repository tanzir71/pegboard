// Clean and the layer order, run against the small fake document in src/testing.
import { beforeEach, describe, expect, it } from 'vitest';
import { handlers } from '../handlers';
import { skipKey } from '../lib/clean';
import { FakeNode, installFakeFigma, solid, type Fake } from '../testing/fakeFigma';

let f: Fake;
beforeEach(() => {
  f = installFakeFigma();
});

const kids = (node: FakeNode) => node.kids.map((k) => k.name);
const drawn = { fills: [solid('#0D99FF')] };
const rect = (name: string, x: number, y: number, parent?: FakeNode, patch: Record<string, unknown> = drawn, w = 20, h = 20) => Object.assign(f.add('RECTANGLE', name, x, y, w, h, parent), patch) as FakeNode;

describe('clean.scan and clean.apply', () => {
  it('finds each kind of clutter, and cleans it in one undo step', async () => {
    rect('Fine', 0, 0);
    rect('Hidden', 0, 0).visible = false;
    rect('Point', 5, 5, undefined, {}, 0, 0);
    f.addText('Empty text', '', 0, 0);
    rect('Twice', 0, 40, undefined, { fills: [solid('#0D99FF'), solid('#0D99FF')] });
    rect('Glass', 0, 40, undefined, { fills: [solid('#0D99FF', 0.5), solid('#0D99FF', 0.5)] });
    rect('Lost', 0, 80, undefined, { fills: [{ type: 'IMAGE', imageHash: 'gone', scaleMode: 'FILL' }, solid('#FFFFFF')] });
    rect('Photo', 0, 80, undefined, { fills: [{ type: 'IMAGE', imageHash: 'here', scaleMode: 'FILL' }] });
    f.brokenImages.push('gone');
    f.page.guides = [{ axis: 'X', offset: 10 }, { axis: 'Y', offset: 20 }];
    const scan = await handlers['clean.scan']({ scope: 'page' });
    expect(scan.counts).toMatchObject({ hidden: 1, stray: 2, twins: 1, images: 1, guides: 2, fraction: 0 });
    expect(scan.kept.stackedPaints).toBe(1);
    expect(f.undoSteps).toBe(0);
    const done = await handlers['clean.apply']({ scope: 'page', kinds: ['hidden', 'stray', 'twins', 'images', 'guides'] });
    expect(done.failed).toBe(0);
    expect(kids(f.page)).toEqual(['Fine', 'Twice', 'Glass', 'Lost', 'Photo']);
    expect(f.page.kids[1].fills).toHaveLength(1);
    expect(f.page.kids[2].fills).toHaveLength(2);
    expect(f.page.kids[3].fills).toEqual([solid('#FFFFFF')]);
    expect(f.page.guides).toEqual([]);
    expect(f.undoSteps).toBe(1);
  });

  it('lists findings and leaves out the unticked ones', async () => {
    const card = f.add('FRAME', 'Card', 0, 0, 100, 100);
    const a = rect('Off grid', 10.4, 20, card);
    rect('Also off', 30.5, 20, card);
    const list = await handlers['clean.list']({ scope: 'page', kind: 'fraction' });
    expect(list.map((r) => [r.name, r.path, r.detail])).toEqual([
      ['Off grid', 'Card', 'X 10.4 → 10'],
      ['Also off', 'Card', 'X 30.5 → 31'],
    ]);
    const done = await handlers['clean.apply']({ scope: 'page', kinds: ['fraction'], skip: [skipKey('fraction', a.id)] });
    expect(done.done.fraction).toBe(1);
    expect(card.kids.map((k) => k.x)).toEqual([10.4, 31]);
  });

  it('says where a layer ends up when its group is rounded too', async () => {
    const pair = f.add('GROUP', 'Pair', 260.4, 20, 70, 20);
    rect('A', 260.4, 20, pair);
    rect('B', 310.7, 20, pair);
    const list = await handlers['clean.list']({ scope: 'page', kind: 'fraction' });
    expect(list.map((r) => `${r.name} ${r.detail}`)).toEqual(['A X 260.4 → 260', 'B X 310.7 → 310', 'Pair X 260.4 → 260']);
  });

  it('keeps layers that end the reach of a mask, because the layers above would be cut off', async () => {
    const card = f.add('FRAME', 'Card', 0, 0, 300, 100);
    rect('Mask', 0, 0, card, { ...drawn, isMask: true });
    rect('Photo', 0, 0, card);
    f.add('FRAME', 'Hidden end', 40, 0, 20, 20, card).visible = false;
    rect('Label', 80, 0, card);
    f.add('FRAME', 'Hidden later', 40, 0, 20, 20, card).visible = false;
    const other = f.add('FRAME', 'Other', 0, 200, 300, 100);
    rect('Mask', 0, 0, other, { ...drawn, isMask: true });
    f.add('FRAME', 'Box', 40, 0, 20, 20, f.add('GROUP', 'Holds a clipping box', 40, 0, 20, 20, other));
    const done = await handlers['clean.apply']({ scope: 'page', kinds: ['hidden', 'single'] });
    expect([done.done.hidden, done.done.single, done.kept.maskEnds, done.kept.groups]).toEqual([1, 0, 1, 1]);
    expect(kids(card)).toEqual(['Mask', 'Photo', 'Hidden end', 'Label']);
  });

  it('reads ten thousand layers quickly', async () => {
    big(100, 100);
    const start = Date.now();
    const scan = await handlers['clean.scan']({ scope: 'page' });
    expect(scan.scanned).toBe(10100);
    expect(Date.now() - start).toBeLessThan(15000);
  });
});

/** A page of frames, each with shuffled boxes that do not touch. */
function big(frames: number, each: number): void {
  const roots: FakeNode[] = [];
  for (let i = 0; i < frames; i++) {
    const frame = new FakeNode('FRAME', `Frame ${i}`);
    frame.t = [[1, 0, i * 3000], [0, 1, 0]];
    frame.parent = f.page;
    frame.children = Array.from({ length: each }, (_v, k) => {
      const at = (k * 37) % each;
      const r = new FakeNode('RECTANGLE', `Box ${at}`);
      r.t = [[1, 0, (at % 10) * 30], [0, 1, Math.floor(at / 10) * 30]];
      r.w = 20;
      r.h = 20;
      r.parent = frame;
      return r;
    });
    roots.push(frame);
  }
  f.page.children = roots;
}

describe('the layer order', () => {
  it('sorts pages and frames without auto layout, and keeps overlaps', async () => {
    const card = f.add('FRAME', 'Card', 0, 0, 100, 100);
    rect('Background', 0, 0, card, drawn, 100, 100);
    rect('Title', 10, 10, card);
    rect('Price', 10, 40, card);
    const row = f.add('FRAME', 'Row', 0, 200, 100, 20);
    row.layoutMode = 'HORIZONTAL';
    rect('Last', 0, 0, row);
    rect('First', 40, 0, row);
    const scan = await handlers['clean.order']({ scope: 'page', by: 'position' });
    expect(scan.autoLayout).toBe(1);
    expect(scan.rows.map((r) => [r.name, r.moved, r.held, r.after.map((e) => e.name)])).toEqual([
      ['Page 1', 1, 0, ['Card', 'Row']],
      ['Card', 1, 1, ['Title', 'Price', 'Background']],
    ]);
    const done = await handlers['clean.sort']({ parents: scan.rows.map((r) => r.id), by: 'position' });
    expect(done).toEqual({ lists: 2, moved: 2, failed: 0 });
    expect(kids(card)).toEqual(['Background', 'Price', 'Title']);
    expect(kids(f.page)).toEqual(['Row', 'Card']);
    expect(kids(row)).toEqual(['Last', 'First']);
    expect(card.kids.map((k) => k.y)).toEqual([0, 40, 10]);
    expect(f.undoSteps).toBe(1);
    expect((await handlers['clean.order']({ scope: 'page', by: 'position' })).rows).toEqual([]);
  });

  it('keeps a layer that ends a mask between the ones it cuts out and the rest', async () => {
    const card = f.add('FRAME', 'Card', 0, 0, 300, 300);
    rect('Mask', 200, 200, card, { ...drawn, isMask: true });
    rect('Photo', 200, 200, card);
    f.add('FRAME', 'Row', 0, 100, 100, 20, card);
    rect('Badge', 0, 250, card);
    rect('Label', 0, 0, card);
    rect('Lowest', 0, 280, card);
    // By position the row would go above the badge. The badge would then be cut off.
    const { rows } = await handlers['clean.order']({ scope: 'page', by: 'position' });
    expect(rows.map((r) => r.after.map((e) => e.name))).toEqual([['Label', 'Badge', 'Lowest', 'Row', 'Photo', 'Mask']]);
  });

  it('handles ten thousand layers quickly', async () => {
    big(100, 100);
    const start = Date.now();
    const scan = await handlers['clean.order']({ scope: 'page', by: 'position' });
    expect(scan.rows).toHaveLength(101);
    expect(Date.now() - start).toBeLessThan(15000);
  });
});

// Right to left, against the fake document in src/sandbox/fake-figma.ts.
import { beforeEach, describe, expect, it } from 'vitest';
import { handlers } from '../handlers';
import { FakeParent, FakeText, installFakeFigma, type FakeFigma, type FakeNode } from '../sandbox/fake-figma';

let f: FakeFigma;
beforeEach(() => {
  f = installFakeFigma();
});

const set = <T extends FakeNode>(node: T, props: Record<string, unknown>): T => Object.assign(node, props);
const icon = (name: string, parent?: FakeParent, x = 0) => set(f.shape(name, parent), { type: 'VECTOR', width: 24, height: 24, x });
const kids = (node: FakeNode) => (node as FakeParent).children.map((c) => c.name);
const get = (node: FakeNode, key: string) => (node as unknown as Record<string, unknown>)[key];

/** A grid that behaves as Figma's does: leaving auto flow takes the cells away, and a taken or missing cell is refused. */
function fakeGrid(figma: FakeFigma, columns: number, rows: number) {
  const node = figma.frame('Grid', undefined, { width: 320, height: 90 });
  const sizes: Array<{ type: string; value: number }> = [];
  for (let i = 0; i < columns; i++) sizes.push({ type: 'FLEX', value: 1 });
  const cells = new Map<FakeNode, [number, number]>();
  let flow = 'MANUAL';
  let tracks = 'NONE';
  const span = (n: FakeNode) => Number(get(n, 'gridColumnSpan') || 1);
  const props: Record<string, PropertyDescriptor> = {
    layoutMode: { value: 'GRID' },
    gridColumnSizes: { get: () => sizes },
    gridRowCount: { get: () => rows, set: (n: number) => {
      if (tracks !== 'NONE') throw new Error('in set_gridRowCount: the row count is managed automatically');
      rows = n;
    } },
    gridAutoTracks: { get: () => tracks, set: (v: string) => (tracks = v) },
    gridItemsPositioning: { get: () => flow, set: (v: string) => {
      if (flow !== 'MANUAL' && v === 'MANUAL') {
        cells.clear();
        if (tracks === 'ROWS') rows = 1;
      }
      flow = v;
    } },
    gridColumnCount: { get: () => sizes.length, set: (n: number) => {
      cells.forEach(([, c], child) => {
        if (c + span(child) > n) throw new Error('in set_gridColumnCount: a column is occupied');
      });
      while (sizes.length < n) sizes.push({ type: 'FLEX', value: 1 });
      sizes.length = n;
    } },
  };
  for (const key of Object.keys(props)) Object.defineProperty(node, key, { configurable: true, enumerable: false, ...props[key] });
  const place = (list: Array<[FakeNode, number, number]>) =>
    list.forEach(([child, row, column]) => {
      cells.set(child, [row, column]);
      Object.defineProperty(child, 'gridRowAnchorIndex', { get: () => (cells.get(child) || [-1, -1])[0] });
      Object.defineProperty(child, 'gridColumnAnchorIndex', { get: () => (cells.get(child) || [-1, -1])[1] });
      set(child, {
        setGridChildPosition: (r: number, c: number) => {
          if (flow !== 'MANUAL' || r >= rows || c < 0 || c + span(child) > sizes.length) throw new Error('in setGridChildPosition: out of bounds of the grid');
          cells.forEach(([row2, c2], other) => {
            if (other !== child && row2 === r && c < c2 + span(other) && c2 < c + span(child)) throw new Error('in setGridChildPosition: the cell is taken');
          });
          cells.set(child, [r, c]);
        },
      });
    });
  return { node, sizes, place, cell: (n: FakeNode) => cells.get(n) };
}

describe('right to left', () => {
  it('works on a copy beside the original: order, alignment, padding, corners, strokes and text', async () => {
    const row = set(f.frame('Row', undefined, { x: 0, y: 0, width: 320, height: 56 }), { layoutMode: 'HORIZONTAL', layoutWrap: 'NO_WRAP', primaryAxisAlignItems: 'MIN', itemSpacing: 8, itemReverseZIndex: false, paddingLeft: 16, paddingRight: 8, topLeftRadius: 12, topRightRadius: 0, bottomLeftRadius: 4, bottomRightRadius: 4, strokeLeftWeight: 2, strokeRightWeight: 0 });
    icon('chevron-left', row);
    f.text('Title', 'Team plan', row);
    icon('Logo', row);
    f.select(row);
    const done = await handlers['mirror.apply']({ ids: [row.id], skip: [], inPlace: false });
    const copy = f.page.children[1] as FakeParent;
    expect([copy.name, copy.x]).toEqual(['Row · RTL', 400]);
    expect(kids(copy)).toEqual(['Logo', 'Title', 'chevron-left']);
    expect(['primaryAxisAlignItems', 'paddingLeft', 'paddingRight', 'topLeftRadius', 'topRightRadius', 'bottomLeftRadius', 'strokeLeftWeight', 'strokeRightWeight', 'itemReverseZIndex'].map((k) => get(copy, k))).toEqual(['MAX', 8, 16, 0, 12, 4, 0, 2, false]);
    expect((copy.children[1] as FakeText).textAlignHorizontal).toBe('RIGHT');
    // The chevron is turned in place, the logo is not.
    expect(copy.children[2].relativeTransform[0]).toEqual([-1, 0, 24]);
    expect(copy.children[0].turn).toEqual([1, 0, 0, 1]);
    expect([done.icons, done.lockedCount, done.missingFont]).toEqual([1, 0, 0]);
    // The original is untouched.
    expect(kids(row)).toEqual(['chevron-left', 'Title', 'Logo']);
    expect((row.children[1] as FakeText).textAlignHorizontal).toBe('LEFT');
    expect(f.page.selection).toEqual([copy]);
    expect(f.undoSteps()).toBe(1);
  });

  it('is its own opposite', async () => {
    const card = f.frame('Card', undefined, { x: 0, y: 0, width: 300, height: 200 });
    set(card, { paddingLeft: 24, paddingRight: 0 });
    const back = icon('back', card, 10);
    const photo = set(f.shape('Photo', card), { x: 40, width: 80, height: 80, constraints: { horizontal: 'MIN', vertical: 'MAX' } });
    const once = async () => handlers['mirror.apply']({ ids: [card.id], skip: [], inPlace: true });
    await once();
    expect([photo.x, get(photo, 'constraints')]).toEqual([180, { horizontal: 'MAX', vertical: 'MAX' }]);
    // 10 from the left becomes 10 from the right: the layer covers 266 to 290 and is drawn from its right edge.
    expect(back.relativeTransform[0]).toEqual([-1, 0, 290]);
    await once();
    expect([photo.x, get(photo, 'constraints'), back.relativeTransform[0]]).toEqual([40, { horizontal: 'MIN', vertical: 'MAX' }, [1, 0, 10]]);
  });

  it('reverses a wrapping row line by line, and keeps floating children on top', async () => {
    const tags = set(f.frame('Tags', undefined, { width: 200, height: 80 }), { layoutMode: 'HORIZONTAL', layoutWrap: 'WRAP', itemSpacing: -4, itemReverseZIndex: false, primaryAxisAlignItems: 'CENTER' });
    ['a', 'b', 'c', 'd'].forEach((name, i) => set(f.text(name, name, tags), { x: (i % 3) * 60 }));
    set(f.shape('Badge', tags), { layoutPositioning: 'ABSOLUTE', x: 180, width: 20, height: 20 });
    await handlers['mirror.apply']({ ids: [tags.id], skip: [], inPlace: true });
    expect(kids(tags)).toEqual(['c', 'b', 'a', 'd', 'Badge']);
    expect(tags.children[4].x).toBe(0);
    expect(get(tags, 'itemReverseZIndex')).toBe(true);
    expect(get(tags, 'primaryAxisAlignItems')).toBe('CENTER');
  });

  it('mirrors a group inside itself, and moves a drawing as one piece', async () => {
    const page = f.frame('Screen', undefined, { width: 400, height: 100 });
    const group = set(f.frame('Pair', page), { type: 'GROUP', x: 20, y: 0, width: 100, height: 40 });
    const label = set(f.text('A', 'A', group), { x: 20, width: 20 });
    const other = set(f.text('B', 'B', group), { x: 90, width: 30 });
    const art = set(f.frame('Illustration', page), { x: 300, width: 100, height: 100 });
    const path = icon('Leaf', art, 5);
    await handlers['mirror.apply']({ ids: [page.id], skip: [], inPlace: true });
    // Inside the group first: A was at its left edge and is now at its right.
    expect([label.x, other.x]).toEqual([100, 20]);
    expect(group.x).toBe(280);
    expect([art.x, path.x]).toEqual([0, 5]);
  });

  it('keeps the crop of a masked photo and of one that covers the frame', async () => {
    const card = f.frame('Card', undefined, { width: 300, height: 100 });
    const cover = set(f.shape('Cover', card), { x: -100, width: 500, height: 100 });
    const portrait = set(f.frame('Portrait', card), { type: 'GROUP', x: 16, width: 80, height: 80 });
    const mask = set(f.shape('Circle', portrait), { x: 16, width: 80, isMask: true });
    const photo = set(f.shape('Photo', portrait), { x: 10, width: 200 });
    // Text under a mask is part of the layout, so it goes to the other side of the masked area.
    const name = set(f.text('Name', 'Maya', portrait), { x: 20, width: 28 });
    await handlers['mirror.apply']({ ids: [card.id], skip: [], inPlace: true });
    expect([cover.x, portrait.x]).toEqual([-100, 204]);
    expect([mask.x, photo.x, name.x]).toEqual([16, 10, 64]);
  });

  it('turns the cells and columns of a grid, also when it flows and when items span columns', async () => {
    const grid = fakeGrid(f, 3, 2);
    const [wide, one, two] = ['Wide', 'One', 'Two'].map((name) => set(f.frame(name, grid.node, { width: 40, height: 20 }), { gridColumnSpan: name === 'Wide' ? 2 : 1 }));
    grid.sizes[0] = { type: 'FIXED', value: 50 };
    grid.place([[wide, 0, 0], [one, 0, 2], [two, 1, 0]]);
    set(grid.node, { gridItemsPositioning: 'ROW_AUTO_FLOW', gridAutoTracks: 'ROWS' });
    const once = async () => handlers['mirror.apply']({ ids: [grid.node.id], skip: [], inPlace: true });
    expect((await once()).lockedCount).toBe(0);
    expect([wide, one, two].map(grid.cell)).toEqual([[0, 1], [0, 0], [1, 2]]);
    expect([get(grid.node, 'gridItemsPositioning'), get(grid.node, 'gridRowCount'), get(grid.node, 'gridColumnCount')]).toEqual(['MANUAL', 2, 3]);
    expect(grid.sizes.map((s) => s.value)).toEqual([1, 1, 50]);
    await once();
    expect([wide, one, two].map(grid.cell)).toEqual([[0, 0], [0, 2], [1, 0]]);
  });

  it('changes what an instance allows and reports what it does not', async () => {
    const button = f.instance('Button');
    set(button, { width: 160, height: 40, layoutMode: 'HORIZONTAL', layoutWrap: 'NO_WRAP', primaryAxisAlignItems: 'MIN', itemSpacing: 8, paddingLeft: 12, paddingRight: 16 });
    const label = f.text('Label', 'Continue', button);
    const arrow = icon('arrow-right', button);
    button.sealed = true;
    const done = await handlers['mirror.apply']({ ids: [button.id], skip: [], inPlace: true });
    expect(label.textAlignHorizontal).toBe('RIGHT');
    expect(get(button, 'primaryAxisAlignItems')).toBe('MAX');
    // The order cannot be turned, so the padding stays on the side it was made for.
    expect([get(button, 'paddingLeft'), kids(button), arrow.turn[0]]).toEqual([12, ['Label', 'arrow-right'], 1]);
    expect(done.locked.map((l) => [l.name, l.why])).toEqual([
      ['arrow-right', 'icon'],
      ['Button', 'order'],
    ]);
    expect(done.lockedCount).toBe(2);
  });

  it('turns a component and its instance once each, and leaves the right-to-left variants of a set alone', async () => {
    const screen = f.frame('Screen', undefined, { width: 400, height: 200 });
    const make = (node: FakeNode) => set(node, { layoutMode: 'HORIZONTAL', layoutWrap: 'NO_WRAP', primaryAxisAlignItems: 'CENTER', itemSpacing: 8, width: 120, height: 40 }) as FakeParent;
    const main = set(make(f.frame('Row', screen)), { type: 'COMPONENT' });
    const label = f.text('Label', 'Your cart', main);
    icon('chevron-right', main);
    const row = f.instance('Row', screen);
    make(row);
    label.followers = [f.text('Label', 'Your cart', row)];
    icon('chevron-right', row);
    row.main = main;
    row.sealed = true;
    const field = set(f.frame('Field', screen), { type: 'COMPONENT_SET', componentPropertyDefinitions: { Direction: { type: 'VARIANT', variantOptions: ['LTR', 'RTL'] } } });
    const ltr = f.text('Email', 'Email', set(f.frame('Direction=LTR', field), { type: 'COMPONENT' }));
    const done = await handlers['mirror.apply']({ ids: [screen.id], skip: [], inPlace: true });
    expect([label, ...label.followers, ltr].map((t) => t.textAlignHorizontal)).toEqual(['RIGHT', 'RIGHT', 'LEFT']);
    expect(kids(main)).toEqual(['chevron-right', 'Label']);
    // What the instance refuses follows from its component, so there is nothing to report.
    expect(done.lockedCount).toBe(0);
  });

  it('uses the right-to-left version of a component when there is one', async () => {
    const field = f.instance('Field');
    field.componentProperties = { Direction: { type: 'VARIANT', value: 'LTR' } };
    field.variants = { Direction: ['LTR', 'RTL'] };
    f.text('Label', 'Email', field);
    field.sealed = true;
    const done = await handlers['mirror.apply']({ ids: [field.id], skip: [], inPlace: true });
    expect(field.componentProperties.Direction.value).toBe('RTL');
    expect([done.switched, done.lockedCount]).toEqual([1, 0]);
  });

  it('skips text with a missing font, keeps centred text, and moves variables with the padding', async () => {
    const box = set(f.frame('Box', undefined, { width: 200, height: 100 }), { layoutMode: 'VERTICAL', counterAxisAlignItems: 'MIN', paddingLeft: 16, paddingRight: 8, boundVariables: { paddingLeft: { type: 'VARIABLE_ALIAS', id: 'space-4' } } });
    const bound: string[] = [];
    set(box, { setBoundVariable: (field: string, variable: { id: string }) => bound.push(`${field}=${variable.id}`) });
    const broken = f.text('Broken', 'No font', box);
    broken.hasMissingFont = true;
    const centred = f.text('Centred', 'Middle', box);
    centred.textAlignHorizontal = 'CENTER';
    const done = await handlers['mirror.apply']({ ids: [box.id], skip: [], inPlace: true });
    expect([done.missingFont, broken.textAlignHorizontal, centred.textAlignHorizontal]).toEqual([1, 'LEFT', 'CENTER']);
    expect(get(box, 'counterAxisAlignItems')).toBe('MAX');
    expect([get(box, 'paddingLeft'), get(box, 'paddingRight'), bound]).toEqual([8, 16, ['paddingRight=space-4']]);
  });

  it('lists the icons that point, and leaves the ones that were unticked, in the copy too', async () => {
    const bar = f.frame('Bar', undefined, { width: 320, height: 48 });
    const back = icon('back', bar, 0);
    icon('play', bar, 40);
    icon('search', bar, 80);
    const next = icon('next', bar, 296);
    f.select(bar);
    const scan = await handlers['mirror.scan']();
    expect(scan.frames).toEqual([{ id: bar.id, name: 'Bar', width: 320, height: 48, layers: 5 }]);
    expect(scan.icons.map((i) => [i.name, i.locked])).toEqual([
      ['back', false],
      ['next', false],
    ]);
    const done = await handlers['mirror.apply']({ ids: [bar.id], skip: [next.id], inPlace: false });
    expect(done.icons).toBe(1);
    const copy = f.page.children[1] as FakeParent;
    expect(copy.children.map((c) => [c.name, c.turn[0]])).toEqual([
      ['back', -1],
      ['play', 1],
      ['search', 1],
      ['next', 1],
    ]);
    // The one left as it is still moves to the other side.
    expect(copy.children[3].x).toBe(0);
    expect(back.turn[0]).toBe(1);
  });

  it('draws a preview without leaving anything behind', async () => {
    const card = f.frame('Card', undefined, { width: 100, height: 100 });
    f.text('Title', 'Team plan', card);
    const made = await handlers['mirror.preview']({ id: card.id, skip: [] });
    expect(made && made.after !== null).toBe(true);
    expect(f.page.children).toEqual([card]);
    expect(f.undoSteps()).toBe(0);
    await expect(handlers['mirror.apply']({ ids: ['404:1'], skip: [], inPlace: false })).rejects.toThrow('Select the frames to turn around first.');
  });
});

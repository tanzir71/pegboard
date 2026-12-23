// Placeholders and avatars, sandbox side: new boxes, labels, groups and what is left alone.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeNode, installFakeFigma, type Fake } from '../testing/fakeFigma';

type Handlers = (typeof import('../handlers'))['handlers'];
let fake: Fake;
let h: Handlers;
const LOOK = { tint: '#E3E6EB', cross: true, label: true };
const labelOf = (n: FakeNode) => (n.findOne((c) => c.type === 'TEXT') || { characters: '' }).characters;
const person = (name: string) => ({ kind: 'initials' as const, name, text: name.slice(0, 2), color: '#FFFFFF', background: '#336699' });

beforeEach(async () => {
  fake = installFakeFigma();
  vi.resetModules();
  h = (await import('../handlers')).handlers;
});

describe('placeholders.add', () => {
  it('makes a selected row in the middle of the view, and leaves the undo step to what fills it', async () => {
    const made = h['placeholders.add']({ boxes: [{ width: 480, height: 270 }, { width: 480, height: 270 }] });
    expect(made).toHaveLength(2);
    expect(fake.page.selection.map((n) => [n.x, n.y, n.width])).toEqual([[260, 265, 480], [764, 265, 480]]);
    expect(fake.undoSteps).toBe(0);
    expect(await h['placeholders.wireframe'](LOOK)).toEqual({ drawn: 2, tintOnly: 0, skipped: 0 });
    expect(fake.undoSteps).toBe(1);
    expect(fake.page.kids.map((k) => [k.type, k.name])).toEqual([['GROUP', 'Placeholder 480 × 270'], ['GROUP', 'Placeholder 480 × 270']]);
  });
});

describe('placeholders.wireframe', () => {
  it('writes the size, the proportions or own words', async () => {
    for (const [words, text, label] of [[undefined, undefined, '640 × 360'], ['ratio', '', '16:9'], ['text', 'Hero', 'Hero']] as const) {
      const frame = fake.add('FRAME', 'F', 0, 0, 640, 360);
      fake.select(frame);
      await h['placeholders.wireframe']({ ...LOOK, words, text });
      expect(labelOf(frame)).toBe(label);
      // Drawing again replaces the old cross and label.
      await h['placeholders.wireframe']({ ...LOOK, words, text });
      expect(frame.kids.map((k) => k.name)).toEqual(['Cross', 'Label']);
    }
  });
  it('keeps a shape filling its column, and a floating one where it was', async () => {
    const column = fake.add('FRAME', 'Column', 0, 0, 400, 400);
    column.layoutMode = 'VERTICAL';
    const wide = fake.add('RECTANGLE', 'A', 0, 0, 400, 200, column);
    wide.layoutSizingHorizontal = 'FILL';
    wide.layoutSizingVertical = 'FIXED';
    const loose = fake.add('RECTANGLE', 'B', 30, 60, 100, 80, column);
    loose.layoutSizingHorizontal = 'FIXED';
    loose.layoutPositioning = 'ABSOLUTE';
    fake.select(wide, loose);
    await h['placeholders.wireframe'](LOOK);
    const [a, b] = column.kids;
    expect([a.type, a.layoutSizingHorizontal, a.layoutSizingVertical, a.layoutPositioning]).toEqual(['GROUP', 'FILL', undefined, 'AUTO']);
    expect([b.type, b.layoutPositioning, b.x, b.y]).toEqual(['GROUP', 'ABSOLUTE', 30, 60]);
  });
  it('reads the list of a full page once, and keeps every shape in its place', async () => {
    const shapes = [0, 1, 2, 3, 4, 5].map((i) => fake.add('RECTANGLE', `S${i}`, i * 200, 0, 100, 80));
    fake.select(shapes[1], shapes[2], shapes[4]);
    let reads = 0;
    Object.defineProperty(fake.page, 'children', { configurable: true, get: () => (reads++, fake.page.kids.slice()) });
    await h['placeholders.wireframe'](LOOK);
    expect(reads).toBe(1);
    expect(fake.page.kids.map((k) => (k.type === 'GROUP' ? k.kids[0].name : k.name))).toEqual(['S0', 'S1', 'S2', 'S3', 'S4', 'S5']);
  });
  it('ends the cross on the outline of a round shape', async () => {
    const dot = fake.add('ELLIPSE', 'Dot', 0, 0, 100, 100);
    fake.select(dot);
    await h['placeholders.wireframe'](LOOK);
    const cross = fake.page.descendants().filter((n) => n.name === 'Cross')[0];
    expect([cross.x, cross.y]).toEqual([14.64, 14.64]);
  });
  it('tints a layer in an instance and counts what takes no fill', async () => {
    const inst = fake.add('INSTANCE', 'Card', 0, 0, 200, 200);
    const inner = fake.add('RECTANGLE', 'Photo', 0, 0, 200, 100, inst);
    fake.select(inner, fake.add('TEXT', 'T', 0, 300, 10, 10));
    expect(await h['placeholders.wireframe'](LOOK)).toEqual({ drawn: 0, tintOnly: 1, skipped: 1 });
    expect(inst.kids).toEqual([inner]);
  });
});

describe('avatars.insert', () => {
  it('overlaps a group, gives each a white edge and counts the rest', async () => {
    const res = await h['avatars.insert']({ items: [person('Ann'), person('Bo'), person('Cy')], size: 40, round: true, title: 'Initials', stack: { more: 8 } });
    const row = fake.page.selection[0];
    expect([res.placed, row.name, row.itemSpacing, row.layoutWrap]).toEqual([3, 'Avatar group / Initials', -7, undefined]);
    expect(row.kids.map((k) => [k.name, k.strokeWeight, k.strokeAlign, k.cornerRadius])).toEqual(['Ann', 'Bo', 'Cy', 'More'].map((n) => [n, 2, 'OUTSIDE', 20]));
    expect(labelOf(row.kids[3])).toBe('+8');
    expect(row.kids.map((k) => k.kids[0].fontSize)).toEqual([12, 12, 12, 14]);
    expect(fake.undoSteps).toBe(1);
  });
  it('puts a ground behind an avatar that has none, so the next face does not show through', async () => {
    const clear = { ...person('Ann'), background: '' };
    await h['avatars.insert']({ items: [clear], size: 40, round: true, title: 'Initials', stack: { more: 0 } });
    expect(fake.page.selection[0].kids[0].fills).toMatchObject([{ type: 'SOLID' }]);
    await h['avatars.insert']({ items: [clear], size: 40, round: true, title: 'Initials' });
    expect(fake.page.selection[0].kids[0].fills).toEqual([]);
    expect(fake.undoSteps).toBe(2);
  });
  it('adds no counter when everyone is shown, and still makes a wrapping grid without a group', async () => {
    await h['avatars.insert']({ items: [person('Ann'), person('Bo')], size: 40, round: false, title: 'Initials', stack: { more: 0 } });
    expect(fake.page.selection[0].kids).toHaveLength(2);
    await h['avatars.insert']({ items: [person('Ann'), person('Bo')], size: 40, round: false, title: 'Initials' });
    const grid = fake.page.selection[0];
    expect([grid.name, grid.layoutWrap, grid.itemSpacing, grid.kids[0].strokeWeight]).toEqual(['Avatars / Initials', 'WRAP', 10, undefined]);
  });
});

describe('avatars.fill', () => {
  it('gives every selected layer its own picture and rounds what can be rounded', async () => {
    const a = fake.add('RECTANGLE', 'A', 0, 0, 40, 40);
    const b = fake.add('ELLIPSE', 'B', 50, 0, 40, 40);
    await h['avatars.fill']({ id: a.id, bytes: new Uint8Array([1]), round: true });
    await h['avatars.fill']({ id: b.id, bytes: new Uint8Array([2]), round: true });
    const hash = (n: FakeNode) => (n.fills as Array<{ imageHash: string }>)[0].imageHash;
    expect(hash(a)).not.toBe(hash(b));
    expect([a.cornerRadius, b.cornerRadius]).toEqual([20, undefined]);
    expect((await h['avatars.fill']({ id: '0:0', bytes: new Uint8Array([1]), round: true })).ok).toBe(false);
  });
});

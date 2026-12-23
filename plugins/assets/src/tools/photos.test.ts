import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeNode, installFakeFigma, type Fake } from '../testing/fakeFigma';

type Handlers = (typeof import('./photos.main'))['photosHandlers'];
let fake: Fake;
let h: Handlers;
const BYTES = new Uint8Array([1]);
const lake = { id: 'a', source: 'openverse' as const, title: 'Mountain Lake', creator: 'Nadia Berg', site: 'StockSnap', license: 'CC0', page: '' };
const tea = { ...lake, id: 'b', title: 'Tea', creator: 'Ann' };
const node = (id: string) => fake.page.descendants().filter((n) => n.id === id)[0];
const texts = (parent: FakeNode) => parent.descendants().filter((n) => n.type === 'TEXT');

beforeEach(async () => {
  fake = installFakeFigma();
  vi.resetModules();
  h = (await import('./photos.main')).photosHandlers;
});

describe('photos.fill', () => {
  it('fills in reading order, counts what cannot be filled and leaves the undo step to the end', async () => {
    const b = fake.add('RECTANGLE', 'B', 300, 0, 200, 100);
    const a = fake.add('RECTANGLE', 'A', 0, 0, 200, 100);
    fake.select(b, fake.add('TEXT', 'Title', 0, 200, 50, 10), a);
    const t = h['photos.targets']();
    expect([t.layers.map((l) => l.name), t.skipped, t.holding]).toEqual([['A', 'B'], 1, []]);
    expect(await h['photos.fill']({ id: a.id, bytes: BYTES, photo: lake, credit: 'none' })).toEqual({ ok: true, reason: '', credited: true });
    expect(a.name).toBe('A');
    expect(a.fills).toMatchObject([{ type: 'IMAGE', scaleMode: 'FILL' }]);
    expect(h['photos.targets']().holding).toMatchObject([{ id: a.id, title: 'Mountain Lake', creator: 'Nadia Berg' }]);
    expect(fake.undoSteps).toBe(0);
    await h['photos.commit']([]);
    expect([fake.undoSteps, fake.page.selection.length]).toEqual([1, 3]);
  });

  it('gives a reason for a layer that is gone, locked by its component or not fillable', async () => {
    const stuck = fake.add('RECTANGLE', 'S', 0, 0, 10, 10);
    stuck.stuck = true;
    const text = fake.add('TEXT', 'T', 0, 0, 10, 10);
    for (const id of ['0:9', stuck.id, text.id]) {
      const res = await h['photos.fill']({ id, bytes: BYTES, photo: lake, credit: 'text' });
      expect(res.ok).toBe(false);
      expect(res.reason).toMatch(/\.$/);
    }
    expect(texts(fake.page)).toEqual([text]);
  });
});

describe('credits', () => {
  it('goes into the name and follows the photo when it is replaced', async () => {
    const a = fake.add('RECTANGLE', 'A', 0, 0, 200, 100);
    await h['photos.fill']({ id: a.id, bytes: BYTES, photo: lake, credit: 'name' });
    expect(a.name).toBe('Mountain Lake by Nadia Berg (StockSnap, CC0)');
    await h['photos.fill']({ id: a.id, bytes: BYTES, photo: tea, credit: 'none' });
    expect(a.name).toBe('Tea by Ann (StockSnap, CC0)');
    a.name = 'Hero';
    await h['photos.fill']({ id: a.id, bytes: BYTES, photo: lake, credit: 'none' });
    expect(a.name).toBe('Hero');
  });

  it('is one text layer under the photo, rewritten when the photo is replaced', async () => {
    const card = fake.add('FRAME', 'Card', 500, 500, 400, 400);
    const a = fake.add('RECTANGLE', 'A', 20, 30, 200, 100, card);
    await h['photos.fill']({ id: a.id, bytes: BYTES, photo: lake, credit: 'text' });
    const [line] = texts(card);
    expect([line.characters, line.x, line.y]).toEqual(['Photo: Nadia Berg, StockSnap, CC0', 20, 136]);
    await h['photos.fill']({ id: a.id, bytes: BYTES, photo: tea, credit: 'none' });
    expect(texts(card)).toEqual([line]);
    expect(line.characters).toBe('Photo: Ann, StockSnap, CC0');
  });

  it('joins a vertical auto layout, no wider than the photo, and fills it when the photo does', async () => {
    const stack = fake.add('FRAME', 'Column', 0, 0, 400, 400);
    stack.layoutMode = 'VERTICAL';
    const a = fake.add('RECTANGLE', 'A', 0, 0, 120, 100, stack);
    const b = fake.add('RECTANGLE', 'B', 0, 120, 400, 100, stack);
    b.layoutSizingHorizontal = 'FILL';
    for (const n of [a, b]) await h['photos.fill']({ id: n.id, bytes: BYTES, photo: lake, credit: 'text' });
    expect(stack.kids.map((k) => k.type)).toEqual(['RECTANGLE', 'TEXT', 'RECTANGLE', 'TEXT']);
    expect(texts(stack).map((t) => [t.layoutPositioning, t.textAutoResize])).toEqual([['AUTO', 'HEIGHT'], ['AUTO', 'HEIGHT']]);
    expect([texts(stack)[0].width, texts(stack)[1].layoutSizingHorizontal]).toEqual([120, 'FILL']);
  });

  it('rewrites the credit of the copy, never that of the photo it was copied from', async () => {
    const card = fake.add('FRAME', 'Card', 0, 0, 1000, 400);
    const a = fake.add('RECTANGLE', 'A', 0, 0, 300, 200, card);
    await h['photos.fill']({ id: a.id, bytes: BYTES, photo: lake, credit: 'text' });
    const first = texts(card)[0].characters;
    // Photo and credit duplicated together, twice.
    const copies = [400, 700].map((x) => {
      const [photo, line] = card.kids.slice(0, 2).map((n) => {
        const c = n.clone();
        c.x = n.x + x;
        card.appendChild(c);
        return c;
      });
      return { photo, line };
    });
    const other = copies[0];
    await h['photos.fill']({ id: other.photo.id, bytes: BYTES, photo: tea, credit: 'none' });
    expect(texts(card).map((t) => t.characters === first)).toEqual([true, false, true]);
    expect(other.line.characters).not.toBe(first);
    // From here on it is a photo like any other.
    await h['photos.fill']({ id: other.photo.id, bytes: BYTES, photo: lake, credit: 'none' });
    expect(other.line.characters).toBe(first);
    // A photo duplicated without its credit gets none, and leaves the others alone.
    const alone = a.clone();
    alone.y = 1000;
    card.appendChild(alone);
    await h['photos.fill']({ id: alone.id, bytes: BYTES, photo: tea, credit: 'none' });
    expect(texts(card).map((t) => t.characters)).toEqual([first, first, first]);
  });

  it('does not bring back a credit that was deleted', async () => {
    const a = fake.add('RECTANGLE', 'A', 0, 0, 300, 200);
    await h['photos.fill']({ id: a.id, bytes: BYTES, photo: lake, credit: 'text' });
    texts(fake.page)[0].remove();
    await h['photos.fill']({ id: a.id, bytes: BYTES, photo: tea, credit: 'none' });
    expect(texts(fake.page)).toEqual([]);
  });

  /** The credit lies on the photo: a light frame inside its lower left corner. */
  const onPhoto = (photo: FakeNode) => {
    const chip = photo.parent!.kids[photo.parent!.kids.indexOf(photo) + 1];
    expect([chip.type, chip.name, chip.x, chip.y + chip.height]).toEqual(['FRAME', 'Photo credit', photo.x + 8, photo.y + photo.height - 8]);
    expect(chip.width).toBeLessThanOrEqual(photo.width - 16);
    return chip;
  };

  it('lies on the photo in a row, where the next row or the edge would hide it', async () => {
    const row = fake.add('FRAME', 'Row', 0, 0, 400, 100);
    row.layoutMode = 'HORIZONTAL';
    const a = fake.add('RECTANGLE', 'A', 0, 0, 200, 100, row);
    expect((await h['photos.fill']({ id: a.id, bytes: BYTES, photo: lake, credit: 'text' })).credited).toBe(true);
    const chip = onPhoto(a);
    expect([chip.layoutPositioning, row.kids.length, texts(chip)[0].layoutPositioning]).toEqual(['ABSOLUTE', 2, 'AUTO']);
    // A new photo rewrites it in place.
    await h['photos.fill']({ id: a.id, bytes: BYTES, photo: { ...lake, creator: 'A name so long that it takes another line' }, credit: 'none' });
    expect([onPhoto(a), row.kids.length]).toEqual([chip, 2]);
    expect(texts(chip)[0].characters).toContain('another line');
  });

  it('lies on the photo where a frame would cut it off or another layer is in the way', async () => {
    const hero = fake.add('FRAME', 'Hero', 0, 0, 300, 200);
    hero.clipsContent = true;
    const cut = fake.add('RECTANGLE', 'A', 0, 0, 300, 200, hero);
    const card = fake.add('FRAME', 'Card', 500, 0, 300, 400);
    fake.add('RECTANGLE', 'Ground', 0, 0, 300, 400, card);
    const crowded = fake.add('RECTANGLE', 'B', 0, 0, 300, 200, card);
    const title = fake.add('TEXT', 'Title', 0, 205, 100, 20, card);
    for (const n of [cut, crowded]) {
      await h['photos.fill']({ id: n.id, bytes: BYTES, photo: lake, credit: 'text' });
      onPhoto(n);
    }
    // With the title gone there is only the ground of the card, and the credit goes under the photo.
    title.remove();
    const free = fake.add('RECTANGLE', 'C', 0, 0, 300, 180, card);
    crowded.remove();
    texts(card)[0].parent!.remove();
    await h['photos.fill']({ id: free.id, bytes: BYTES, photo: lake, credit: 'text' });
    expect(texts(card).map((t) => [t.parent, t.y])).toEqual([[card, 186]]);
  });

  it('says so when the photo has no room for it either', async () => {
    const row = fake.add('FRAME', 'Row', 0, 0, 400, 40);
    row.layoutMode = 'HORIZONTAL';
    const thumb = fake.add('RECTANGLE', 'A', 0, 0, 40, 40, row);
    const flat = fake.add('RECTANGLE', 'B', 40, 0, 200, 24, row);
    for (const n of [thumb, flat]) expect((await h['photos.fill']({ id: n.id, bytes: BYTES, photo: lake, credit: 'text' })).credited).toBe(false);
    expect(row.kids).toEqual([thumb, flat]);
  });

  it('says so when nothing can be added inside an instance, and still fills the layer', async () => {
    const inst = fake.add('INSTANCE', 'Card', 0, 0, 400, 400);
    const a = fake.add('RECTANGLE', 'A', 0, 0, 200, 100, inst);
    expect(await h['photos.fill']({ id: a.id, bytes: BYTES, photo: lake, credit: 'text' })).toEqual({ ok: true, reason: '', credited: false });
    expect(texts(fake.page)).toEqual([]);
  });
});

describe('photos.place', () => {
  it('makes a row from the middle of the view and selects it', async () => {
    const one = await h['photos.place']({ bytes: BYTES, width: 600, height: 400, photo: lake, credit: 'none', after: '' });
    const two = await h['photos.place']({ bytes: BYTES, width: 200, height: 400, photo: tea, credit: 'text', after: one.id });
    await h['photos.commit']([one.id, two.id]);
    expect([node(one.id).name, node(one.id).x, node(one.id).y]).toEqual(['Mountain Lake', 200, 200]);
    expect([node(two.id).x, node(two.id).y]).toEqual([824, 200]);
    expect(texts(fake.page)[0]).toMatchObject({ characters: 'Photo: Ann, StockSnap, CC0', x: 824, y: 606 });
    expect(fake.page.selection.map((n) => n.id)).toEqual([one.id, two.id]);
    expect(fake.undoSteps).toBe(1);
  });
});

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeNode, imageFill, installFakeFigma, type Fake } from '../testing/fakeFigma';

type Handlers = (typeof import('./mockups.main'))['mockupsHandlers'];
let fake: Fake;
let h: Handlers;

const SOLID = JSON.stringify({ v: 1, mode: 'solid', body: { device: 'phone', shell: 'dark', custom: '#112233', fit: 'frame' }, solid: {} });
const FLAT = JSON.stringify({ v: 1, mode: 'flat', body: { device: 'phone', shell: 'dark', custom: '#112233', fit: 'frame' } });
const PNG = new Uint8Array([1, 2, 3]);
const fills = (n: FakeNode) => n.fills as Array<{ type: string; imageHash?: string; blendMode?: string; opacity?: number }>;
const node = (id: string) => fake.page.descendants().filter((n) => n.id === id)[0];

beforeEach(async () => {
  fake = installFakeFigma();
  vi.resetModules();
  h = (await import('./mockups.main')).mockupsHandlers;
});

describe('mockups.source', () => {
  it('sorts the selection into frames in reading order, a photo and mockups', async () => {
    const right = fake.add('FRAME', 'Second', 500, 0, 390, 844);
    const left = fake.add('FRAME', 'First', 0, 0, 390, 844);
    const photo = fake.add('RECTANGLE', 'Desk', 0, 1000, 600, 400);
    photo.fills = [imageFill()];
    fake.select(right, photo, left);
    const s = await h['mockups.source']();
    expect((s.frames || []).map((f) => f.name)).toEqual(['First', 'Second']);
    expect(s.photo).toMatchObject({ name: 'Desk', key: 'image-8/150', pixels: { width: 3000, height: 2000 } });
    expect(s.placed).toEqual([]);
  });

  it('takes an empty frame with a picture as a photo, and a frame with layers in it as a frame', async () => {
    const photo = fake.add('FRAME', 'Photo', 0, 0, 600, 400);
    photo.fills = [imageFill()];
    fake.select(photo);
    expect((await h['mockups.source']()).photo).toMatchObject({ name: 'Photo' });
    fake.add('TEXT', 'Title', 0, 0, 100, 20, photo);
    const s = await h['mockups.source']();
    expect(s.photo).toBeNull();
    expect((s.frames || [])[0].name).toBe('Photo');
  });

  it('never offers a mockup as the frame for another one', async () => {
    const frame = fake.add('FRAME', 'Home', 0, 0, 390, 844);
    const made = await h['mockups.place']({ image: PNG, width: 800, height: 600, name: 'Mockup', recipe: SOLID, sources: [frame.id] });
    fake.select(node(made.id));
    const s = await h['mockups.source']();
    expect(s.ok).toBe(false);
    expect(s.frames).toEqual([]);
    expect(s.placed).toMatchObject([{ id: made.id, mode: 'solid', missing: 0, sources: [{ name: 'Home', width: 390 }] }]);
    frame.remove();
    expect((await h['mockups.source']()).placed).toMatchObject([{ missing: 1, sources: [] }]);
  });
});

describe('mockups.thumb', () => {
  it('exports the frame asked for, at most four times its size', async () => {
    const frame = fake.add('FRAME', 'Home', 0, 0, 390, 844);
    await h['mockups.thumb']({ id: frame.id, width: 780 });
    await h['mockups.thumb']({ id: frame.id, width: 8000 });
    expect(frame.exports.map((e) => (e as { constraint: { value: number } }).constraint.value)).toEqual([2, 4]);
  });
  it('keeps a very long page within what the panel can hold', async () => {
    const page = fake.add('FRAME', 'Long', 0, 0, 1440, 30000);
    await h['mockups.thumb']({ id: page.id, width: 4096 });
    const { value } = (page.exports[0] as { constraint: { value: number } }).constraint;
    expect(30000 * value).toBeLessThanOrEqual(8192);
  });
  it('answers with nothing for a layer that cannot be exported or is gone', async () => {
    const frame = fake.add('FRAME', 'Empty', 0, 0, 100, 100);
    frame.look = 'empty';
    expect(await h['mockups.thumb']({ id: frame.id, width: 100 })).toBeNull();
    expect(await h['mockups.thumb']({ id: '0:404', width: 100 })).toBeNull();
  });
});

describe('placing and updating a picture', () => {
  it('places one selected layer beside the page content, as one undo step', async () => {
    const frame = fake.add('FRAME', 'Home', 0, 40, 390, 844);
    const res = await h['mockups.place']({ image: PNG, width: 1024, height: 768, name: 'Mockup / Phone / Home', recipe: SOLID, sources: [frame.id] });
    const made = node(res.id);
    expect([made.x, made.y, made.width, made.height]).toEqual([510, 40, 1024, 768]);
    expect(fake.page.selection).toEqual([made]);
    expect(fake.undoSteps).toBe(1);
  });

  it('says a mockup changed only after its frame looks different', async () => {
    const frame = fake.add('FRAME', 'Home', 0, 0, 390, 844);
    const { id } = await h['mockups.place']({ image: PNG, width: 1024, height: 768, name: 'M', recipe: SOLID, sources: [frame.id] });
    expect(await h['mockups.check']([id])).toEqual([{ id, changed: false }]);
    frame.look = 'edited';
    expect(await h['mockups.check']([id])).toEqual([{ id, changed: true }]);
    expect(await h['mockups.swap']({ id, image: PNG, width: 1024, height: 768, recipe: SOLID })).toEqual({ ok: true, reason: '' });
    expect(await h['mockups.check']([id])).toEqual([{ id, changed: false }]);
  });

  it('keeps the place and the width when it swaps the picture, and leaves the undo step to the caller', async () => {
    const { id } = await h['mockups.place']({ image: PNG, width: 1000, height: 500, name: 'M', recipe: SOLID, sources: [] });
    const made = node(id);
    made.x = 77;
    made.resize(400, 200);
    const before = fills(made)[0].imageHash;
    await h['mockups.swap']({ id, image: PNG, width: 1000, height: 1000, recipe: SOLID });
    expect([made.x, made.width, made.height]).toEqual([77, 400, 400]);
    expect(fills(made)[0].imageHash).not.toBe(before);
    expect(fake.undoSteps).toBe(1);
    h['mockups.commit']();
    expect(fake.undoSteps).toBe(2);
  });

  it('gives a reason when the mockup is gone or cannot be changed', async () => {
    expect((await h['mockups.swap']({ id: '0:1', image: PNG, width: 1, height: 1, recipe: SOLID })).ok).toBe(false);
    const { id } = await h['mockups.place']({ image: PNG, width: 10, height: 10, name: 'M', recipe: SOLID, sources: [] });
    node(id).stuck = true;
    expect(await h['mockups.swap']({ id, image: PNG, width: 10, height: 10, recipe: SOLID })).toEqual({ ok: false, reason: 'The layer does not allow its fill to be changed.' });
  });
});

describe('on a photo', () => {
  it('puts photo and screen into one layer, and swaps only the screen', async () => {
    const { id } = await h['mockups.place']({ image: PNG, under: new Uint8Array([9, 9, 9, 9]), multiply: true, opacity: 0.8, width: 600, height: 400, name: 'M', recipe: SOLID, sources: [] });
    const made = node(id);
    expect(fills(made).map((f) => [f.blendMode, f.opacity])).toEqual([['NORMAL', undefined], ['MULTIPLY', 0.8]]);
    const under = await h['mockups.photo']({ id, under: true });
    expect(Array.from((under as { bytes: Uint8Array }).bytes)).toEqual([9, 9, 9, 9]);
    const photo = fills(made)[0].imageHash;
    await h['mockups.swap']({ id, image: PNG, width: 600, height: 400, recipe: SOLID, opacity: 0.5 });
    expect(fills(made)[0].imageHash).toBe(photo);
    expect(fills(made)[1].opacity).toBe(0.5);
  });

  it('lays a layer right above the photo, where the corners say, inside its frame', async () => {
    const frame = fake.add('FRAME', 'Page', 100, 200, 1000, 1000);
    const photo = fake.add('RECTANGLE', 'Photo', 50, 60, 600, 400, frame);
    const top = fake.add('TEXT', 'Title', 0, 0, 10, 10, frame);
    const res = await h['mockups.place']({ image: PNG, width: 1, height: 1, name: 'M', recipe: SOLID, sources: [], over: { id: photo.id, x: 0.25, y: 0.5, width: 0.5, height: 0.25 } });
    const made = node(res.id);
    expect(res.beside).toBe(false);
    expect(frame.kids).toEqual([photo, made, top]);
    expect(made.absoluteBoundingBox).toEqual({ x: 300, y: 460, width: 300, height: 100 });
  });

  it('keeps a duplicated screen on its own photo, or where it is when there is none', async () => {
    const hero = fake.add('FRAME', 'Hero', 0, 0, 2000, 400);
    const photo = fake.add('RECTANGLE', 'Desk', 0, 0, 600, 400, hero);
    photo.fills = [imageFill()];
    const box = { x: 0.25, y: 0.25, width: 0.5, height: 0.5 };
    const recipe = JSON.stringify({ v: 1, mode: 'photo', photo: {}, corners: [{ x: 0.3, y: 0.3 }, { x: 0.7, y: 0.3 }, { x: 0.7, y: 0.7 }, { x: 0.3, y: 0.7 }], over: photo.id });
    const { id } = await h['mockups.place']({ image: PNG, width: 1, height: 1, name: 'M', recipe, sources: [], over: { id: photo.id, ...box } });
    const [photo2, screen2, screen3] = [photo, node(id), node(id)].map((n, i) => {
      const c = n.clone();
      c.x = n.x + [800, 800, 1500][i];
      hero.appendChild(c);
      return c;
    });
    fake.select(screen2, screen3);
    const [own, loose] = (await h['mockups.source']()).placed!.map((p) => JSON.parse(p.recipe).over);
    expect([own, loose]).toEqual([photo2.id, photo.id]);
    for (const n of [screen2, screen3, screen3]) {
      const x = n.x;
      expect((await h['mockups.swap']({ id: n.id, image: PNG, width: 1, height: 1, recipe, over: { id: photo.id, ...box } })).ok).toBe(true);
      expect(n.x).toBe(x);
    }
    // The one on its own photo follows it from now on.
    photo2.x += 100;
    await h['mockups.swap']({ id: screen2.id, image: PNG, width: 1, height: 1, recipe, over: { id: photo2.id, ...box } });
    expect([screen2.x, node(id).x]).toEqual([1050, 150]);
  });
  it('does not take part in an auto layout, and stays on the page when the photo is in an instance', async () => {
    const stack = fake.add('FRAME', 'Stack', 0, 0, 600, 800);
    stack.layoutMode = 'VERTICAL';
    const photo = fake.add('RECTANGLE', 'Photo', 0, 0, 600, 400, stack);
    const over = { id: photo.id, x: 0, y: 0, width: 1, height: 1 };
    const one = await h['mockups.place']({ image: PNG, width: 1, height: 1, name: 'M', recipe: SOLID, sources: [], over });
    expect(node(one.id).layoutPositioning).toBe('ABSOLUTE');
    const inst = fake.add('INSTANCE', 'Card', 1000, 0, 600, 400);
    const inner = fake.add('RECTANGLE', 'Photo', 10, 20, 100, 100, inst);
    const two = await h['mockups.place']({ image: PNG, width: 1, height: 1, name: 'M', recipe: SOLID, sources: [], over: { ...over, id: inner.id } });
    expect(two.beside).toBe(true);
    expect(node(two.id).parent).toBe(fake.page);
    expect(node(two.id).absoluteBoundingBox).toMatchObject({ x: 1010, y: 20 });
  });

  it('exports a photo with all the pixels it has, and nothing for a layer without one', async () => {
    const photo = fake.add('RECTANGLE', 'Photo', 0, 0, 600, 400);
    expect(await h['mockups.photo']({ id: photo.id })).toBeNull();
    photo.fills = [imageFill()];
    await h['mockups.photo']({ id: photo.id });
    expect((photo.exports[0] as { constraint: { value: number } }).constraint.value).toBe(5);
  });
});

describe('flat mockups', () => {
  const build = (live: boolean, device: 'phone' | 'phone-pill' | 'fold-open' = 'phone-pill') =>
    h['mockups.build']({ device, shell: '#111111', fit: 'frame', live, backdrop: null, tilt: 0, recipe: FLAT });

  it('draws the cut-out above the screen', async () => {
    fake.select(fake.add('FRAME', 'Home', 0, 0, 390, 844));
    const res = await build(false);
    const names = node(res.id).descendants().map((n) => n.name);
    const screen = names.indexOf('Screen');
    expect(names[screen + 1]).toBe('Snapshot');
    expect(names.length).toBeGreaterThan(screen + 2);
    expect(fake.undoSteps).toBe(1);
  });

  it('puts the colour of the frame behind it, so its rounded corners leave no white', async () => {
    const solid = (r: number, more = {}) => ({ type: 'SOLID', color: { r, g: 0.2, b: 0.2 }, ...more });
    const cases: Array<[Array<ReturnType<typeof solid>>, number, string]> = [
      [[solid(0.1)], 0.1, '#1A3333'],
      [[solid(0.1), solid(0.6, { visible: false })], 0.1, '#1A3333'],
      [[solid(0.1), solid(0.6, { opacity: 0.5 })], 1, '#FFFFFF'],
      [[], 1, '#FFFFFF'],
    ];
    for (const [paints, red, hex] of cases) {
      const frame = fake.add('FRAME', 'Home', 0, 0, 390, 844);
      frame.fills = paints;
      fake.select(frame);
      expect((await h['mockups.thumb']())!.ground!.toUpperCase()).toBe(hex);
      const made = await h['mockups.build']({ device: 'phone', shell: '#1F2328', fit: 'frame', live: false, backdrop: null, tilt: 0, recipe: FLAT });
      const screen = node(made.id).findOne((n) => n.name === 'Screen')!;
      expect(screen.fills).toMatchObject([{ type: 'SOLID', color: { r: red } }]);
      // The frame turned dark: the ground follows when the mockup is refreshed.
      frame.fills = [solid(0.05)];
      await h['mockups.refresh'](made.id);
      expect(screen.fills).toMatchObject([{ color: { r: 0.05 } }]);
    }
  });

  it('takes a new snapshot in place, and keeps a live copy live', async () => {
    const frame = fake.add('FRAME', 'Home', 0, 0, 390, 844);
    for (const live of [false, true]) {
      fake.select(frame);
      frame.look = 'first';
      const { id } = await build(live);
      const screen = node(id).findOne((n) => n.name === 'Screen') as FakeNode;
      const old = screen.kids[0];
      frame.look = 'edited';
      expect(await h['mockups.check']([id])).toEqual([{ id, changed: true }]);
      expect(await h['mockups.refresh'](id)).toEqual({ ok: true, reason: '' });
      expect(screen.kids).toHaveLength(1);
      expect(screen.kids[0]).not.toBe(old);
      expect(screen.kids[0].name === 'Snapshot').toBe(!live);
      expect(await h['mockups.check']([id])).toEqual([{ id, changed: false }]);
    }
  });

  it('keeps the old picture when the frame is gone or cannot be exported', async () => {
    const frame = fake.add('FRAME', 'Home', 0, 0, 390, 844);
    fake.select(frame);
    const { id } = await build(false);
    const screen = node(id).findOne((n) => n.name === 'Screen') as FakeNode;
    frame.look = 'empty';
    expect((await h['mockups.refresh'](id)).ok).toBe(false);
    frame.remove();
    expect((await h['mockups.refresh'](id)).reason).toBe('Its frame is no longer in the file.');
    expect(screen.kids).toHaveLength(1);
  });

  it('leaves nothing behind when the frame cannot be exported', async () => {
    const frame = fake.add('FRAME', 'Home', 0, 0, 390, 844);
    frame.look = 'empty';
    fake.select(frame);
    await expect(build(false)).rejects.toThrow();
    expect(fake.page.kids).toEqual([frame]);
    expect(fake.undoSteps).toBe(0);
  });
});

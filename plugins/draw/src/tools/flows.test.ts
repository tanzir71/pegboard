// The sandbox half of Flows beyond the basics in sandbox.test.ts: following layers, going around boxes, restyling, and
// reading connectors that were drawn before these settings existed.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Api } from '../handlers';
import { FakeNode, installFakeFigma, type Fake } from '../testing/fakeFigma';
import type { FlowStyle } from './flows.main';

let fake: Fake;
let handlers: Api;
beforeEach(async () => {
  vi.useFakeTimers();
  fake = installFakeFigma();
  vi.resetModules();
  handlers = (await import('../handlers')).handlers;
  // The panel asks for the selection when it opens. From then on the order of clicks is known.
  handlers['flows.selection']();
});
afterEach(() => vi.useRealTimers());

const STYLE: FlowStyle = { style: 'elbow', start: 'none', end: 'arrow', weight: 2, color: '#6A4366', dash: 'solid', label: '' };
const connectors = () => fake.page.children.filter((n) => n.type === 'VECTOR' && n.getPluginData('flow') !== '');
const points = (n: FakeNode) => (n.vectorNetwork as { vertices: Array<{ x: number; y: number }> }).vertices.map((v) => [v.x, v.y]);
const moved = (n: FakeNode, ...properties: string[]) => ({ type: 'PROPERTY_CHANGE', id: n.id, node: n, properties: properties.length ? properties : ['x', 'y'] });
const settle = () => vi.advanceTimersByTimeAsync(400);

const row = (parent?: FakeNode) => {
  const a = fake.add('FRAME', 'Sign up', 0, 0, 100, 50, parent);
  const b = fake.add('FRAME', 'Verify', 200, 80, 100, 50, parent);
  return { a, b };
};
const join = async (nodes: FakeNode[], style: Partial<FlowStyle> = {}, mode: 'chain' | 'hub' | 'converge' = 'chain') => {
  fake.select([]);
  nodes.forEach((_, i) => fake.select(nodes.slice(0, i + 1)));
  return handlers['flows.connect']({ mode, style: { ...STYLE, ...style } });
};

describe('following', () => {
  it('redraws a connector shortly after its layer moved, without an undo step of its own', async () => {
    const { a, b } = row();
    await join([a, b]);
    expect(fake.undoSteps).toBe(1);
    expect(handlers['flows.follow']({ on: true })).toEqual({ on: true });
    b.x = 300;
    fake.page.tell([moved(b)]);
    // Nothing happens until the layer has been still for a moment.
    await vi.advanceTimersByTimeAsync(60);
    expect(points(connectors()[0])[3]).toEqual([200, 105]);
    b.x = 400;
    fake.page.tell([moved(b)]);
    await settle();
    expect(points(connectors()[0])[3]).toEqual([400, 105]);
    expect(fake.undoSteps).toBe(1);
    expect(fake.events).toContain('flows.changed');
  });

  it('follows when only the frame around a layer is reported as moved', async () => {
    const board = fake.add('FRAME', 'Board', 500, 0, 400, 300);
    const a = fake.add('FRAME', 'Start', 0, 0, 100, 50);
    const b = fake.add('FRAME', 'Inside', 20, 80, 100, 50, board);
    await join([a, b]);
    handlers['flows.follow']({ on: true });
    await settle();
    expect(points(connectors()[0]).slice(-1)[0]).toEqual([520, 105]);
    board.x = 700;
    fake.page.tell([moved(board)]);
    await settle();
    expect(points(connectors()[0]).slice(-1)[0]).toEqual([720, 105]);
  });

  it('ignores its own drawing and layers that have no connector', async () => {
    const { a, b } = row();
    const other = fake.add('FRAME', 'Elsewhere', 5000, 5000, 100, 50);
    await join([a, b], { label: 'next' });
    handlers['flows.follow']({ on: true });
    await settle();
    fake.events.length = 0;
    const vector = connectors()[0];
    const write = vi.spyOn(vector, 'setVectorNetworkAsync');
    const label = fake.page.children.filter((n) => n.getPluginData('flowLabel') !== '')[0];
    fake.page.tell([moved(vector, 'vectorNetwork', 'x'), moved(label, 'x'), moved(other), moved(a, 'fills')]);
    await settle();
    expect(write).not.toHaveBeenCalled();
    expect(fake.events).toEqual([]);
  });

  it('writes nothing when undo has already put layer and connector back', async () => {
    const { a, b } = row();
    await join([a, b]);
    handlers['flows.follow']({ on: true });
    await settle();
    const vector = connectors()[0];
    const before = { network: vector.vectorNetwork, data: vector.getPluginData('flow') };
    b.x = 300;
    fake.page.tell([moved(b)]);
    await settle();
    expect(vector.getPluginData('flow')).not.toBe(before.data);
    // What undo does: the layer, the path and the saved boxes all return together.
    b.x = 200;
    vector.vectorNetwork = before.network;
    vector.setPluginData('flow', before.data);
    const write = vi.spyOn(vector, 'setVectorNetworkAsync');
    fake.page.tell([moved(b), moved(vector, 'vectorNetwork', 'pluginData')]);
    await settle();
    expect(write).not.toHaveBeenCalled();
  });

  it('steps aside when a box lands on a path that goes around things, and only then', async () => {
    const a = fake.add('FRAME', 'A', 0, 0, 100, 50);
    const b = fake.add('FRAME', 'B', 400, 0, 100, 50);
    const box = fake.add('FRAME', 'Note', 200, 600, 100, 100);
    await join([a, b], { avoid: true });
    expect(points(connectors()[0])).toEqual([[100, 25], [400, 25]]);
    handlers['flows.follow']({ on: true });
    await settle();
    box.y = -20;
    fake.page.tell([moved(box)]);
    await settle();
    expect(points(connectors()[0]).length).toBeGreaterThan(2);
    box.y = 600;
    fake.page.tell([moved(box)]);
    await settle();
    expect(points(connectors()[0])).toEqual([[100, 25], [400, 25]]);
  });

  it('stops listening when it is switched off and moves over to a page that is opened', async () => {
    const { a, b } = row();
    await join([a, b]);
    const first = fake.page;
    handlers['flows.follow']({ on: true });
    expect(first.listening).toBe(1);
    const second = fake.openPage('Page 2');
    expect(first.listening).toBe(0);
    expect(second.listening).toBe(1);
    const c = fake.add('FRAME', 'C', 0, 0, 100, 50);
    const d = fake.add('FRAME', 'D', 300, 0, 100, 50);
    await join([c, d]);
    d.x = 500;
    second.tell([moved(d)]);
    await settle();
    expect(points(connectors()[0])).toEqual([[100, 25], [500, 25]]);
    handlers['flows.follow']({ on: false });
    expect(second.listening).toBe(0);
    // A change that was still waiting is dropped with it.
    d.x = 900;
    await settle();
    expect(points(connectors()[0])).toEqual([[100, 25], [500, 25]]);
  });

  it('tells the panel when a connected layer is deleted, and removes nothing by itself', async () => {
    const { a, b } = row();
    await join([a, b]);
    handlers['flows.follow']({ on: true });
    await settle();
    fake.events.length = 0;
    b.remove();
    fake.page.tell([{ type: 'DELETE', id: b.id, node: { removed: true, id: b.id, type: 'FRAME' } }]);
    await settle();
    expect(connectors()).toHaveLength(1);
    expect(fake.events).toContain('flows.changed');
    expect(await handlers['flows.list']()).toMatchObject([{ from: 'Sign up', to: 'Verify', state: 'cut' }]);
  });

  it('does not read the page again for a change on a page of 10,000 layers', async () => {
    for (let i = 0; i < 10000; i++) fake.page.children.push(Object.assign(new FakeNode('RECTANGLE', `r${i}`), { parent: fake.page }));
    const { a, b } = row();
    await join([a, b]);
    handlers['flows.follow']({ on: true });
    await settle();
    const find = vi.spyOn(fake.page, 'findAllWithCriteria');
    b.x = 260;
    fake.page.tell([moved(b)]);
    await settle();
    expect(points(connectors()[0]).slice(-1)[0]).toEqual([260, 105]);
    expect(find).not.toHaveBeenCalled();
  });
});

describe('going around', () => {
  it('minds the layers beside its ends, not what the ends sit in, hidden layers or other connectors', async () => {
    const board = fake.add('FRAME', 'Board', 1000, 1000, 600, 400);
    const a = fake.add('FRAME', 'A', 20, 100, 100, 50, board);
    const b = fake.add('FRAME', 'B', 460, 100, 100, 50, board);
    const hidden = fake.add('FRAME', 'Hidden', 200, 60, 40, 120, board);
    hidden.visible = false;
    await join([a, b], { avoid: true });
    expect(points(connectors()[0])).toEqual([[1120, 1125], [1460, 1125]]);
    fake.add('FRAME', 'Note', 260, 80, 80, 100, board);
    expect((await handlers['flows.reroute']({ all: true })).rerouted).toBe(1);
    const path = points(connectors()[0]);
    expect(path.length).toBeGreaterThan(2);
    // It keeps 24 px from the note, which runs from 1080 to 1180.
    expect(path.some(([, y]) => y === 1056 || y === 1204)).toBe(true);
  });

  it('lists the layers in between for the preview', async () => {
    const a = fake.add('FRAME', 'A', 0, 0, 100, 50);
    const b = fake.add('FRAME', 'B', 400, 0, 100, 50);
    fake.add('FRAME', 'Note', 200, 0, 80, 50);
    fake.add('LINE', 'Rule', 200, 70, 80, 0);
    fake.add('FRAME', 'Far away', 4000, 0, 80, 50);
    fake.select([a, b]);
    expect(await handlers['flows.around']()).toEqual([{ x: 200, y: 0, w: 80, h: 50 }]);
  });
});

describe('what can be seen of a layer', () => {
  it('leaves from the part that a clipping frame shows, and goes around no more than that', async () => {
    const board = fake.add('FRAME', 'Board', 0, 0, 200, 200);
    Object.assign(board, { clipsContent: true });
    const a = fake.add('FRAME', 'Half out', 150, 50, 100, 40, board);
    const b = fake.add('FRAME', 'Next', 400, 50, 100, 40);
    await join([a, b], { style: 'straight' });
    expect(points(connectors()[0])).toEqual([[200, 70], [400, 70]]);
    // The layer grows where nobody can see it.
    a.resize(180, 40);
    expect(await handlers['flows.scan']()).toMatchObject({ moved: 0 });
    a.y = 80;
    expect(await handlers['flows.scan']()).toMatchObject({ moved: 1 });
  });

  it('ends on a round layer, not on the box around it', async () => {
    const dot = fake.add('ELLIPSE', 'Dot', 300, 100, 100, 100);
    const nodes = [0, 1].map((i) => fake.add('FRAME', `S${i}`, 0, i * 250, 100, 50));
    await join([...nodes, dot], { style: 'straight' }, 'converge');
    for (const v of connectors()) {
      const [x, y] = points(v).slice(-1)[0];
      expect(Math.hypot(x - 350, y - 150)).toBeCloseTo(50, 0);
    }
  });

  it('gives a label the colour of the section its layers are on', async () => {
    const section = fake.add('SECTION', 'Checkout', 0, 0, 800, 400);
    section.fills = [{ type: 'SOLID', color: { r: 1, g: 1, b: 1 } }];
    const { a, b } = row(section);
    await join([a, b], { label: 'yes' });
    const label = fake.page.children.filter((n) => n.getPluginData('flowLabel') !== '')[0];
    expect(label.fills).toEqual(section.fills);
  });
});

describe('sharing sides', () => {
  it('makes room for a new connector by moving the ones already on that side', async () => {
    const hub = fake.add('FRAME', 'Hub', 0, 100, 100, 100);
    const top = fake.add('FRAME', 'Top', 300, 0, 100, 50);
    const low = fake.add('FRAME', 'Low', 300, 250, 100, 50);
    await join([hub, top]);
    expect(points(connectors()[0])[0]).toEqual([100, 150]);
    expect(await join([hub, low])).toEqual({ created: 1, updated: 0 });
    expect(connectors().map((n) => points(n)[0])).toEqual([[100, 138], [100, 162]]);
  });

  it('runs all layers into the last one', async () => {
    const nodes = [0, 1, 2].map((i) => fake.add('FRAME', `S${i}`, 0, i * 100, 100, 50));
    const end = fake.add('FRAME', 'End', 400, 100, 100, 50);
    expect(await join([...nodes, end], {}, 'converge')).toEqual({ created: 3, updated: 0 });
    expect(connectors().map((n) => n.name)).toEqual(['Flow: S0 to End', 'Flow: S1 to End', 'Flow: S2 to End']);
    const arrivals = connectors().map((n) => points(n).slice(-1)[0][1]);
    expect(arrivals[0]).toBeLessThan(arrivals[1]);
    expect(arrivals[1]).toBeLessThan(arrivals[2]);
  });
});

describe('styles', () => {
  const caps = (n: FakeNode) => (n.vectorNetwork as { vertices: Array<{ strokeCap: string }> }).vertices.map((v) => v.strokeCap);

  it('uses the heads Figma has, the chosen sides and rounded bends', async () => {
    const { a, b } = row();
    await join([a, b], { start: 'circle', end: 'diamond', fromSide: 'bottom', toSide: 'left', radius: 12 });
    const [v] = connectors();
    expect(points(v)).toEqual([[50, 50], [50, 105], [200, 105]]);
    expect(caps(v)).toEqual(['CIRCLE_FILLED', 'NONE', 'DIAMOND_FILLED']);
    expect((v.vectorNetwork as { vertices: Array<{ cornerRadius: number }> }).vertices.map((x) => x.cornerRadius)).toEqual([0, 12, 0]);
  });

  it('reads the style of the selected connector, also through its label', async () => {
    const { a, b } = row();
    await join([a, b], { label: 'yes', weight: 3 });
    expect(await handlers['flows.picked']()).toBeNull();
    const label = fake.page.children.filter((n) => n.getPluginData('flowLabel') !== '')[0];
    fake.select([label]);
    const picked = await handlers['flows.picked']();
    expect(picked!.ids).toEqual([connectors()[0].id]);
    expect(picked!.style).toMatchObject({ weight: 3, label: 'yes', fromSide: 'auto' });
    expect(picked!.layers.map((l) => l.name)).toEqual(['Sign up', 'Verify']);
    expect(picked!.links).toMatchObject([{ from: 0, to: 1, faint: false }]);
  });

  it('changes one setting on several connectors and keeps what differs between them', async () => {
    const { a, b } = row();
    const c = fake.add('FRAME', 'Plan', 400, 80, 100, 50);
    await join([a, b], { color: '#FF0000' });
    await join([b, c], { color: '#0000FF' });
    fake.select(connectors());
    const picked = await handlers['flows.picked']();
    expect(picked!.mixed).toEqual(['color']);
    const steps = fake.undoSteps;
    expect(await handlers['flows.restyle']({ ids: picked!.ids, patch: { weight: 5 } })).toEqual({ updated: 2 });
    expect(fake.undoSteps).toBe(steps + 1);
    expect(connectors().map((n) => n.strokeWeight)).toEqual([5, 5]);
    expect(connectors().map((n) => (n.strokes as Array<{ color: { r: number } }>)[0].color.r)).toEqual([1, 0]);
    connectors().forEach((n) => n.remove());
    await expect(handlers['flows.restyle']({ ids: picked!.ids, patch: { weight: 2 } })).rejects.toThrow('These connectors are no longer on this page.');
  });

  it('reads a connector drawn by an older version and leaves a copy of a connector alone', async () => {
    const { a, b } = row();
    await join([a, b]);
    const [v] = connectors();
    const { from, to, labelId, a: boxA, b: boxB } = JSON.parse(v.getPluginData('flow'));
    v.setPluginData('flow', JSON.stringify({ ...STYLE, from, to, labelId, a: boxA, b: boxB }));
    const copy = v.clone();
    copy.setPluginData('flow', JSON.stringify({ ...STYLE, from, to, labelId, a: boxA, b: boxB, self: v.id }));
    b.x = 300;
    expect(await handlers['flows.scan']()).toEqual({ total: 1, moved: 1, missing: 0, strayLabels: 0 });
    expect((await handlers['flows.reroute']()).rerouted).toBe(1);
    expect(points(v).slice(-1)[0]).toEqual([300, 105]);
    expect(copy.vectorNetwork).toBeNull();
  });
});

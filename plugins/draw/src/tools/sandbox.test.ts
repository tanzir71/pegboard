// Runs every sandbox handler against a small fake of the Figma API. This checks what the handlers build and
// remember (layer tree, names, transforms, plugin data), not how Figma renders it.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Api } from '../handlers';
import { blobPath, shapeSvg, wavePaths } from '../lib/blobs';
import { parseChartData } from '../lib/chartData';
import { DEFAULT_CHART, countMarks, layoutChart } from '../lib/chartLayout';
import { planeMatrix } from '../lib/iso';
import { DEFAULT_PATTERN, fillSvg } from '../lib/patterns';
import { encodeQr, qrSvg } from '../lib/qr';
import { FakeNode, installFakeFigma, type Fake } from '../testing/fakeFigma';
import type { FlowStyle } from './flows.main';

let fake: Fake;
let handlers: Api;
// A fresh page and freshly loaded handlers for every test, so nothing a tool remembers leaks from one test to the next.
beforeEach(async () => {
  fake = installFakeFigma();
  vi.resetModules();
  handlers = (await import('../handlers')).handlers;
});

const solid = (r: number, g: number, b: number) => [{ type: 'SOLID', color: { r, g, b } }];
const leaves = (node: FakeNode): FakeNode[] => node.descendants().filter((n) => n.type !== 'GROUP');
const DATA = parseChartData('month,revenue,costs\nJul,42,30\nAug,48,31\nSep,45,35').data;

describe('charts', () => {
  it('builds a bar chart as a frame of named groups, one per series', async () => {
    const layout = layoutChart(DATA, DEFAULT_CHART);
    const res = await handlers['charts.draw']({ layout });
    const frame = fake.page.children[0];
    expect(frame.type).toBe('FRAME');
    expect(frame.name).toBe('Bar chart');
    expect([frame.width, frame.height]).toEqual([640, 360]);
    expect(frame.children.map((c) => `${c.type} ${c.name}`)).toEqual(['GROUP Gridlines', 'GROUP revenue', 'GROUP costs', 'GROUP Axis', 'GROUP Axis labels', 'GROUP Legend']);
    const revenue = frame.children[1];
    expect(revenue.children.map((c) => `${c.type} ${c.name}`)).toEqual(['RECTANGLE Jul', 'RECTANGLE Aug', 'RECTANGLE Sep']);
    const bar = layout.series[0].bars[0];
    expect(revenue.children[0].x).toBeCloseTo(bar.x, 6);
    expect(revenue.children[0].y).toBeCloseTo(bar.y, 6);
    expect(revenue.children[0].height).toBeCloseTo(bar.h, 6);
    // Every mark of the model became one layer, and the handler says how many.
    expect(leaves(frame)).toHaveLength(countMarks(layout));
    expect(res.layers).toBe(countMarks(layout));
    expect(fake.page.selection).toEqual([frame]);
    expect(fake.undoSteps).toBe(1);
  });

  it('writes labels as Inter text placed by its anchor', async () => {
    const layout = layoutChart(DATA, DEFAULT_CHART);
    await handlers['charts.draw']({ layout });
    const labels = fake.page.children[0].children[4].children;
    expect(labels.map((t) => t.characters)).toEqual(layout.ticks.concat(layout.categories).map((t) => t.text));
    const first = labels[0];
    expect(first.type).toBe('TEXT');
    expect(first.fontName).toEqual({ family: 'Inter', style: 'Regular' });
    // Tick labels are right-aligned to their point and centred on it top to bottom.
    expect(first.x + first.width).toBeCloseTo(layout.ticks[0].x, 6);
    expect(first.y + first.height / 2).toBeCloseTo(layout.ticks[0].y, 6);
  });

  it('turns gridlines into line layers that run from start to end', async () => {
    const layout = layoutChart(DATA, DEFAULT_CHART);
    await handlers['charts.draw']({ layout });
    const line = fake.page.children[0].children[0].children[0];
    expect(line.type).toBe('LINE');
    expect(line.width).toBeCloseTo(layout.grid[0].x2 - layout.grid[0].x1, 6);
    expect(line.height).toBe(0);
    expect(line.relativeTransform).toEqual([
      [1, -0, layout.grid[0].x1],
      [0, 1, layout.grid[0].y1],
    ]);
  });

  it('draws lines as open vectors and donut slices as ellipse arcs', async () => {
    await handlers['charts.draw']({ layout: layoutChart(DATA, { ...DEFAULT_CHART, type: 'line', legend: false, axis: false, grid: false }) });
    const series = fake.page.children[0].children[0];
    expect(series.children[0].type).toBe('VECTOR');
    const paths = series.children[0].vectorPaths as Array<{ windingRule: string; data: string }>;
    expect(paths[0].windingRule).toBe('NONE');
    expect(/^M [\d.]+ [\d.]+ L [\d.]+ [\d.]+ L [\d.]+ [\d.]+$/.test(paths[0].data)).toBe(true);
    expect(series.children.filter((c) => c.type === 'ELLIPSE')).toHaveLength(3);

    const donut = layoutChart(DATA, { ...DEFAULT_CHART, type: 'donut', legend: false });
    await handlers['charts.draw']({ layout: donut });
    const frame = fake.page.children[1];
    expect(frame.name).toBe('Donut chart');
    const slices = frame.children[0].children;
    expect(slices.map((s) => s.name)).toEqual(['Jul', 'Aug', 'Sep']);
    const arc = slices[0].arcData as { startingAngle: number; endingAngle: number; innerRadius: number };
    expect(arc.startingAngle).toBeCloseTo(-Math.PI / 2, 10);
    expect(arc.endingAngle - arc.startingAngle).toBeCloseTo((42 / 135) * Math.PI * 2, 10);
    expect(arc.innerRadius).toBe(0.6);
    // The second chart lands to the right of the first, not on top of it.
    expect(frame.x).toBeGreaterThan(640);
  });

  it('reads a palette from the fills of the selection', () => {
    const a = fake.add('RECTANGLE', 'a', 0, 0, 10, 10);
    const b = fake.add('RECTANGLE', 'b', 0, 0, 10, 10);
    const c = fake.add('RECTANGLE', 'c', 0, 0, 10, 10);
    a.fills = solid(1, 0, 0);
    b.fills = solid(0, 0, 1);
    c.fills = solid(1, 0, 0);
    fake.select([a, b, c]);
    expect(handlers['charts.palette']()).toEqual(['#FF0000', '#0000FF']);
    fake.select([fake.add('GROUP', 'no fill', 0, 0, 10, 10)]);
    expect(() => handlers['charts.palette']()).toThrow('Select one or more layers with a solid fill to use their colours.');
  });
});

describe('flows', () => {
  const STYLE: FlowStyle = { style: 'elbow', start: 'none', end: 'arrow', weight: 2, color: '#6A4366', dash: 'dashed', label: '' };
  const connectors = () => fake.page.children.filter((n) => n.getPluginData('flow') !== '');
  const network = (n: FakeNode) => n.vectorNetwork as { vertices: Array<{ x: number; y: number; strokeCap: string }>; segments: Array<Record<string, unknown>> };

  const three = () => {
    const a = fake.add('FRAME', 'Sign up', 0, 0, 100, 50);
    const b = fake.add('FRAME', 'Verify', 200, 80, 100, 50);
    const c = fake.add('FRAME', 'Plan', 400, 80, 100, 50);
    return { a, b, c };
  };

  it('keeps the order layers were selected in', () => {
    const { a, b, c } = three();
    expect(handlers['flows.selection']().layers).toEqual([]);
    fake.select([c]);
    fake.select([a, c]);
    fake.select([a, b, c]);
    const found = handlers['flows.selection']();
    expect(found.layers.map((l) => l.name)).toEqual(['Plan', 'Sign up', 'Verify']);
    expect(found.layers[0]).toEqual({ id: c.id, name: 'Plan', x: 400, y: 80, w: 100, h: 50 });
    expect(found.connectors).toBe(0);
  });

  it('counts every selected layer, even when it lists only the first 60 to draw', () => {
    const many = Array.from({ length: 65 }, (_, i) => fake.add('FRAME', `Step ${i}`, i * 200, 0, 100, 50));
    fake.select(many);
    const found = handlers['flows.selection']();
    expect(found.layers).toHaveLength(60);
    expect(found.total).toBe(65);
  });

  it('reads layers picked together top to bottom, then left to right', () => {
    const { a, b, c } = three();
    fake.select([c, b, a]);
    expect(handlers['flows.selection']().layers.map((l) => l.name)).toEqual(['Sign up', 'Verify', 'Plan']);
  });

  it('draws one vector per pair, with its ends and style stored on it', async () => {
    const { a, b, c } = three();
    fake.select([a, b, c]);
    expect(await handlers['flows.connect']({ mode: 'chain', style: STYLE })).toEqual({ created: 2, updated: 0 });
    const made = connectors();
    expect(made.map((n) => n.name)).toEqual(['Flow: Sign up to Verify', 'Flow: Verify to Plan']);
    const first = made[0];
    expect(first.type).toBe('VECTOR');
    expect(network(first).vertices.map((v) => [v.x, v.y])).toEqual([[100, 25], [150, 25], [150, 105], [200, 105]]);
    expect(network(first).vertices.map((v) => v.strokeCap)).toEqual(['NONE', 'NONE', 'NONE', 'ARROW_LINES']);
    expect(network(first).segments).toEqual([{ start: 0, end: 1 }, { start: 1, end: 2 }, { start: 2, end: 3 }]);
    expect(first.strokeWeight).toBe(2);
    expect(first.dashPattern).toEqual([8, 6]);
    expect(first.fills).toEqual([]);
    const data = JSON.parse(first.getPluginData('flow'));
    expect(data.from).toBe(a.id);
    expect(data.to).toBe(b.id);
    expect(data.a).toEqual([0, 0, 100, 50]);
    expect(data.b).toEqual([200, 80, 100, 50]);
    expect(handlers['flows.selection']().connectors).toBe(2);
  });

  it('moves both connectors apart when a second one comes back', async () => {
    const { a, b } = three();
    fake.select([a]);
    fake.select([a, b]);
    await handlers['flows.connect']({ mode: 'chain', style: STYLE });
    fake.select([]);
    fake.select([b]);
    fake.select([b, a]);
    expect(await handlers['flows.connect']({ mode: 'chain', style: STYLE })).toEqual({ created: 1, updated: 0 });
    const [there, back] = connectors();
    expect(network(there).vertices.map((v) => [v.x, v.y])).toEqual([[100, 13], [162, 13], [162, 93], [200, 93]]);
    expect(network(back).vertices.map((v) => [v.x, v.y])).toEqual([[200, 117], [138, 117], [138, 37], [100, 37]]);
    // They stay apart when an end moves.
    b.x = 300;
    expect((await handlers['flows.reroute']()).rerouted).toBe(2);
    expect(network(connectors()[0]).vertices.map((v) => v.y)).toEqual([13, 13, 93, 93]);
  });

  it('connects from the first layer in hub mode and curves with two tangents', async () => {
    const { a, b, c } = three();
    fake.select([a]);
    fake.select([a, b]);
    fake.select([a, b, c]);
    await handlers['flows.connect']({ mode: 'hub', style: { ...STYLE, style: 'curved', start: 'triangle', end: 'triangle' } });
    expect(connectors().map((n) => n.name)).toEqual(['Flow: Sign up to Verify', 'Flow: Sign up to Plan']);
    const net = network(connectors()[0]);
    expect(net.vertices).toHaveLength(2);
    expect(net.vertices.map((v) => v.strokeCap)).toEqual(['ARROW_EQUILATERAL', 'ARROW_EQUILATERAL']);
    const seg = net.segments[0] as { tangentStart: { x: number; y: number }; tangentEnd: { x: number; y: number } };
    // Out of the right side of the first layer, into the left side of the second.
    expect(seg.tangentStart.x).toBeGreaterThan(0);
    expect(seg.tangentStart.y).toBe(0);
    expect(seg.tangentEnd.x).toBeLessThan(0);
    expect(seg.tangentEnd.y).toBe(0);
  });

  it('restyles a pair that is already connected instead of doubling it', async () => {
    const { a, b } = three();
    fake.select([a, b]);
    await handlers['flows.connect']({ mode: 'chain', style: STYLE });
    expect(await handlers['flows.connect']({ mode: 'chain', style: { ...STYLE, style: 'straight', weight: 4 } })).toEqual({ created: 0, updated: 1 });
    expect(connectors()).toHaveLength(1);
    expect(network(connectors()[0]).vertices).toHaveLength(2);
    expect(connectors()[0].strokeWeight).toBe(4);
  });

  it('reroutes connectors whose ends moved, after counting them', async () => {
    const { a, b, c } = three();
    fake.select([a, b, c]);
    await handlers['flows.connect']({ mode: 'chain', style: STYLE });
    expect(await handlers['flows.scan']()).toEqual({ total: 2, moved: 0, missing: 0, strayLabels: 0 });
    b.x = 200;
    b.y = 300;
    // Both connectors touch the layer that moved. Scanning changes nothing yet.
    expect(await handlers['flows.scan']()).toEqual({ total: 2, moved: 2, missing: 0, strayLabels: 0 });
    expect(network(connectors()[0]).vertices[3]).toMatchObject({ x: 200, y: 105 });
    expect(await handlers['flows.reroute']()).toEqual({ rerouted: 2, removed: 0, strayLabels: 0 });
    // The second layer is now below the first, so the route leaves the bottom and enters the top.
    expect(network(connectors()[0]).vertices.map((v) => [v.x, v.y])).toEqual([[50, 50], [50, 175], [250, 175], [250, 300]]);
    expect(JSON.parse(connectors()[0].getPluginData('flow')).b).toEqual([200, 300, 100, 50]);
    expect(await handlers['flows.scan']()).toEqual({ total: 2, moved: 0, missing: 0, strayLabels: 0 });
  });

  it('removes connectors that lost an end, with their labels', async () => {
    const { a, b, c } = three();
    fake.select([a, b, c]);
    await handlers['flows.connect']({ mode: 'chain', style: { ...STYLE, label: 'next' } });
    const labels = () => fake.page.children.filter((n) => n.getPluginData('flowLabel') !== '');
    expect(labels().map((l) => l.name)).toEqual(['Flow label: next', 'Flow label: next']);
    expect(labels()[0].children[0].characters).toBe('next');
    expect(labels()[0].getPluginData('flowLabel')).toBe(connectors()[0].id);
    c.remove();
    expect(await handlers['flows.scan']()).toEqual({ total: 2, moved: 0, missing: 1, strayLabels: 0 });
    expect(await handlers['flows.reroute']()).toEqual({ rerouted: 0, removed: 1, strayLabels: 0 });
    expect(connectors().map((n) => n.name)).toEqual(['Flow: Sign up to Verify']);
    expect(labels()).toHaveLength(1);
  });

  it('clears a label left behind when its connector was deleted by hand', async () => {
    const { a, b } = three();
    fake.select([a, b]);
    await handlers['flows.connect']({ mode: 'chain', style: { ...STYLE, label: 'yes' } });
    connectors()[0].remove();
    expect(await handlers['flows.scan']()).toEqual({ total: 0, moved: 0, missing: 0, strayLabels: 1 });
    await handlers['flows.reroute']();
    expect(fake.page.children.map((n) => n.name)).toEqual(['Sign up', 'Verify', 'Plan']);
  });

  it('drops the label when the text is cleared, and does not connect its own connectors', async () => {
    const { a, b } = three();
    fake.select([a, b]);
    await handlers['flows.connect']({ mode: 'chain', style: { ...STYLE, label: 'yes' } });
    await handlers['flows.connect']({ mode: 'chain', style: STYLE });
    expect(fake.page.children.filter((n) => n.getPluginData('flowLabel') !== '')).toEqual([]);
    fake.select([a, b, connectors()[0]]);
    expect(handlers['flows.selection']().layers.map((l) => l.name)).toEqual(['Sign up', 'Verify']);
    fake.select([a]);
    await expect(handlers['flows.connect']({ mode: 'chain', style: STYLE })).rejects.toThrow('Select two or more layers to connect.');
  });
});

describe('isometric', () => {
  const PARAMS = { plane: 'top' as const, angle: 30, extrude: false, depth: 24, keepCopy: false };
  const linear = (n: FakeNode) => n.relativeTransform.map((row) => [row[0], row[1]]);
  const centre = (n: FakeNode) => {
    const t = n.relativeTransform;
    return { x: t[0][0] * (n.width / 2) + t[0][1] * (n.height / 2) + t[0][2], y: t[1][0] * (n.width / 2) + t[1][1] * (n.height / 2) + t[1][2] };
  };

  it('shears a layer onto the plane about its own middle and remembers where it was', () => {
    const card = fake.add('FRAME', 'Card', 100, 200, 200, 120);
    fake.select([card]);
    expect(handlers['isometric.inspect']()).toEqual({ count: 1, projected: 0, autoLayout: 0, instance: 0 });
    expect(handlers['isometric.apply'](PARAMS)).toEqual({ applied: 1, extruded: 0, autoLayout: 0, instance: 0, failed: 0, reason: '' });
    const m = planeMatrix('top', 30);
    expect(linear(card)[0][0]).toBeCloseTo(m[0][0], 10);
    expect(linear(card)[0][1]).toBeCloseTo(m[0][1], 10);
    expect(linear(card)[1][0]).toBeCloseTo(m[1][0], 10);
    expect(linear(card)[1][1]).toBeCloseTo(m[1][1], 10);
    expect(centre(card).x).toBeCloseTo(200, 8);
    expect(centre(card).y).toBeCloseTo(260, 8);
    expect(JSON.parse(card.getPluginData('iso')).t).toEqual([[1, 0, 100], [0, 1, 200]]);
    expect(handlers['isometric.inspect']().projected).toBe(1);
  });

  it('puts the layer back exactly, even after a second plane', () => {
    const card = fake.add('FRAME', 'Card', 100, 200, 200, 120);
    fake.select([card]);
    handlers['isometric.apply'](PARAMS);
    handlers['isometric.apply']({ ...PARAMS, plane: 'left' });
    expect(linear(card)[1][1]).toBe(1);
    expect(centre(card).x).toBeCloseTo(200, 8);
    expect(handlers['isometric.reset']()).toEqual({ restored: 1, untouched: 0 });
    expect(card.relativeTransform).toEqual([[1, 0, 100], [0, 1, 200]]);
    expect(card.getPluginData('iso')).toBe('');
    expect(handlers['isometric.reset']()).toEqual({ restored: 0, untouched: 1 });
  });

  it('extrudes with two darker faces grouped with the layer, and takes them away on reset', () => {
    const under = fake.add('RECTANGLE', 'Under', 0, 0, 10, 10);
    const card = fake.add('RECTANGLE', 'Card', 100, 200, 200, 120);
    const over = fake.add('RECTANGLE', 'Over', 0, 0, 10, 10);
    card.fills = solid(0.5, 1, 0.25);
    fake.select([card]);
    expect(handlers['isometric.apply']({ ...PARAMS, extrude: true }).extruded).toBe(1);
    const group = fake.page.children[1];
    expect(fake.page.children.map((n) => n.name)).toEqual(['Under', 'Card (extruded)', 'Over']);
    expect(group.children.map((n) => n.name)).toEqual(['Left face', 'Right face', 'Card']);
    expect(fake.page.selection).toEqual([group]);
    const [left, right] = group.children;
    expect([left.width, left.height]).toEqual([200, 24]);
    expect([right.width, right.height]).toEqual([120, 24]);
    expect((left.fills as Array<{ color: { r: number; g: number; b: number } }>)[0].color.g).toBeCloseTo(0.82, 10);
    expect((right.fills as Array<{ color: { r: number; g: number; b: number } }>)[0].color.g).toBeCloseTo(0.64, 10);
    // The left face hangs from the layer's front-left edge: its origin is the layer's bottom-left corner.
    const t = card.relativeTransform;
    expect(left.relativeTransform[0][2]).toBeCloseTo(t[0][2] + t[0][1] * 120, 8);
    expect(left.relativeTransform[1][2]).toBeCloseTo(t[1][2] + t[1][1] * 120, 8);
    // Selecting the group, a face or the layer all mean the same thing.
    fake.select([left]);
    expect(handlers['isometric.inspect']()).toEqual({ count: 1, projected: 1, autoLayout: 0, instance: 0 });
    expect(handlers['isometric.reset']()).toEqual({ restored: 1, untouched: 0 });
    expect(fake.page.children).toEqual([under, card, over]);
    expect(card.relativeTransform).toEqual([[1, 0, 100], [0, 1, 200]]);
    expect(left.removed && right.removed && group.removed).toBe(true);
  });

  it('rebuilds the faces when an extruded layer goes to another plane', () => {
    const card = fake.add('RECTANGLE', 'Card', 100, 200, 200, 120);
    fake.select([card]);
    handlers['isometric.apply']({ ...PARAMS, extrude: true });
    fake.select([fake.page.children[0]]);
    handlers['isometric.apply']({ ...PARAMS, plane: 'right', extrude: true });
    expect(fake.page.children).toHaveLength(1);
    expect(fake.page.children[0].children.map((n) => n.name)).toEqual(['Top face', 'Left face', 'Card']);
    expect(JSON.parse(card.getPluginData('iso')).t).toEqual([[1, 0, 100], [0, 1, 200]]);
  });

  it('keeps a flat copy under the projected layer when asked', () => {
    const card = fake.add('RECTANGLE', 'Card', 100, 200, 200, 120);
    fake.select([card]);
    handlers['isometric.apply']({ ...PARAMS, keepCopy: true });
    expect(fake.page.children.map((n) => n.name)).toEqual(['Card (flat)', 'Card']);
    expect(fake.page.children[0].relativeTransform).toEqual([[1, 0, 100], [0, 1, 200]]);
    expect(fake.page.children[0].getPluginData('iso')).toBe('');
  });

  it('explains auto layout children and instance contents instead of failing', () => {
    const stack = fake.add('FRAME', 'Stack', 0, 0, 300, 300);
    stack.layoutMode = 'VERTICAL';
    const row = fake.add('RECTANGLE', 'Row', 0, 0, 300, 40, stack);
    const pinned = fake.add('RECTANGLE', 'Pinned', 10, 10, 40, 40, stack);
    pinned.layoutPositioning = 'ABSOLUTE';
    const instance = fake.add('INSTANCE', 'Button', 400, 0, 120, 40);
    const label = fake.add('TEXT', 'Label', 8, 8, 60, 20, instance);
    fake.select([row, pinned, label, instance]);
    expect(handlers['isometric.inspect']()).toEqual({ count: 4, projected: 0, autoLayout: 1, instance: 1 });
    expect(handlers['isometric.apply'](PARAMS)).toEqual({ applied: 2, extruded: 0, autoLayout: 1, instance: 1, failed: 0, reason: '' });
    expect(row.relativeTransform).toEqual([[1, 0, 0], [0, 1, 0]]);
    expect(pinned.getPluginData('iso')).not.toBe('');
    expect(instance.getPluginData('iso')).not.toBe('');
    fake.select([]);
    expect(() => handlers['isometric.apply'](PARAMS)).toThrow('Select one or more layers to project.');
  });
});

describe('blobs, patterns and QR codes', () => {
  it('inserts a single shape as one vector', () => {
    const svg = shapeSvg(200, 200, [{ d: blobPath({ seed: 7, complexity: 6, contrast: 0.5, size: 200 }), opacity: 1 }], { fill: '#6A4366' });
    expect(handlers['blobs.insert']({ svg, name: 'Blob' })).toEqual({ layers: 1 });
    expect(fake.page.children.map((n) => `${n.type} ${n.name}`)).toEqual(['VECTOR Blob']);
    expect(fake.page.selection).toEqual(fake.page.children);
  });

  it('inserts layered shapes as a group of vectors', () => {
    const svg = shapeSvg(800, 200, wavePaths({ seed: 7, width: 800, height: 200, layers: 3, amplitude: 30, frequency: 3 }), { fill: '#6A4366' });
    expect(handlers['blobs.insert']({ svg, name: 'Waves' })).toEqual({ layers: 3 });
    expect(fake.page.children.map((n) => `${n.type} ${n.name}`)).toEqual(['GROUP Waves']);
    expect(fake.page.children[0].children).toHaveLength(3);
    expect(() => handlers['blobs.insert']({ svg: 'not svg', name: 'x' })).toThrow('Figma could not read the generated shape.');
  });

  it('inserts a pattern as a clipped frame of marks over its background', () => {
    const out = fillSvg(DEFAULT_PATTERN, 240, 240);
    expect(handlers['patterns.insert']({ svg: out.svg, name: 'Dots pattern', width: 240, height: 240, background: '#FFFFFF' })).toEqual({ marks: 100 });
    const frame = fake.page.children[0];
    expect(frame.name).toBe('Dots pattern');
    expect(frame.clipsContent).toBe(true);
    expect(frame.fills).toEqual([{ type: 'SOLID', color: { r: 1, g: 1, b: 1 }, opacity: 1 }]);
    expect(frame.children).toHaveLength(100);
    handlers['patterns.insert']({ svg: out.svg, name: 'Clear', width: 240, height: 240, background: null });
    expect(fake.page.children[1].fills).toEqual([]);
  });

  it('fills the selection with a repeating image tile, or makes a rectangle for it', () => {
    const bytes = new Uint8Array([137, 80, 78, 71]);
    const made = handlers['patterns.applyTile']({ bytes, scale: 2, name: 'Dots pattern', width: 800, height: 600 });
    expect(made).toEqual({ applied: 1, skipped: 0, created: true });
    const rect = fake.page.children[0];
    expect([rect.type, rect.name, rect.width, rect.height]).toEqual(['RECTANGLE', 'Dots pattern', 800, 600]);
    expect(rect.fills).toEqual([{ type: 'IMAGE', imageHash: 'image-4', scaleMode: 'TILE', scalingFactor: 0.5 }]);

    const card = fake.add('FRAME', 'Card', 0, 0, 100, 100);
    const group = fake.add('GROUP', 'Group', 0, 0, 100, 100);
    delete (group as Record<string, unknown>).fills;
    fake.select([card, group]);
    expect(handlers['patterns.applyTile']({ bytes, scale: 1, name: 'x', width: 1, height: 1 })).toEqual({ applied: 1, skipped: 1, created: false });
    expect(card.fills).toEqual([{ type: 'IMAGE', imageHash: 'image-4', scaleMode: 'TILE', scalingFactor: 1 }]);
    expect(() => handlers['patterns.applyTile']({ bytes: new Uint8Array(0), scale: 1, name: 'x', width: 1, height: 1 })).toThrow('Figma could not read the tile image.');
  });

  it('inserts a QR code as one vector in a frame that carries the background', () => {
    const qr = encodeQr('https://example.com', 'M');
    const style = { size: 256, quiet: 4, shape: 'square' as const, fg: '#000000', bg: '#FFFFFF' };
    expect(handlers['qr.insert']({ svg: qrSvg(qr, style, false), name: 'QR code', size: 256, background: style.bg })).toEqual({ size: 256 });
    const frame = fake.page.children[0];
    expect(frame.name).toBe('QR code');
    expect(frame.children.map((n) => `${n.type} ${n.name}`)).toEqual(['VECTOR Modules']);
    expect(frame.fills).toEqual([{ type: 'SOLID', color: { r: 1, g: 1, b: 1 }, opacity: 1 }]);
  });
});

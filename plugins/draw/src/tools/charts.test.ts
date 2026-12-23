// The chart handlers against the fake Figma: what they build, what they remember on the layer and what an update keeps.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Api } from '../handlers';
import { layoutChart } from '../lib/charts/layout';
import { countMarks, type Scene } from '../lib/charts/scene';
import { optionsOf, readState, replaceTable, setOptions, startState, writeSaved, type ChartState } from '../lib/charts/state';
import { textToTable } from '../lib/charts/table';
import { CHART_TYPES, type ChartId } from '../lib/charts/types';
import { FakeNode, installFakeFigma, type Fake } from '../testing/fakeFigma';

let fake: Fake;
let handlers: Api;
beforeEach(async () => {
  fake = installFakeFigma();
  vi.resetModules();
  handlers = (await import('../handlers')).handlers;
});

const solid = (r: number, g: number, b: number) => [{ type: 'SOLID', color: { r, g, b } }];
const leaves = (node: FakeNode): FakeNode[] => node.descendants().filter((n) => n.type !== 'GROUP');
const sceneOf = (s: ChartState): Scene => layoutChart({ type: s.type, table: s.table, roles: s.roles, options: optionsOf(s) });
const chart = (type: ChartId, text: string): ChartState => replaceTable(startState(type), textToTable(text));
const TWO = 'Month,Revenue,Costs\nJul,42,30\nAug,48,31\nSep,45,35';
const place = async (s: ChartState) => {
  const res = await handlers['charts.draw']({ scene: sceneOf(s), saved: writeSaved(s) });
  return { ...res, frame: fake.page.descendants().filter((n) => n.id === res.id)[0] };
};
const group = (frame: FakeNode, name: string) => frame.children.filter((c) => c.name === name)[0];

describe('charts.draw', () => {
  it('builds a frame of named groups, one per series, with one layer per mark', async () => {
    const state = chart('grouped', TWO);
    const scene = sceneOf(state);
    const { frame, layers } = await place(state);
    expect(`${frame.type} ${frame.name}`).toBe('FRAME Grouped chart');
    expect([frame.width, frame.height]).toEqual([480, 320]);
    expect(frame.children.map((c) => c.type)).toEqual(frame.children.map(() => 'GROUP'));
    expect(frame.children.map((c) => c.name)).toEqual(scene.groups.map((g) => g.name));
    expect(group(frame, 'Revenue').children.map((c) => `${c.type} ${c.name}`)).toEqual(['RECTANGLE Jul', 'RECTANGLE Aug', 'RECTANGLE Sep']);
    const mark = scene.groups.filter((g) => g.name === 'Costs')[0].marks[2];
    const bar = group(frame, 'Costs').children[2];
    if (mark.kind !== 'rect') throw new Error('expected a bar');
    expect([bar.x, bar.y, bar.width, bar.height]).toEqual([mark.x, mark.y, mark.w, mark.h]);
    expect([bar.topLeftRadius, bar.topRightRadius, bar.bottomRightRadius, bar.bottomLeftRadius]).toEqual([4, 4, 0, 0]);
    expect(layers).toBe(countMarks(scene));
    expect(leaves(frame)).toHaveLength(layers);
    expect(fake.page.selection).toEqual([frame]);
    expect(fake.undoSteps).toBe(1);
  });

  it('writes labels as Inter text placed by its own width', async () => {
    const state = chart('column', 'Month,Orders\nJan,320\nFeb,410');
    const scene = sceneOf(state);
    const { frame } = await place(state);
    const texts = frame.descendants().filter((n) => n.type === 'TEXT');
    const jan = texts.filter((t) => t.characters === 'Jan')[0];
    const mark = scene.groups.reduce<Scene['groups'][number]['marks']>((l, g) => l.concat(g.marks), []).filter((m) => m.kind === 'text' && m.text === 'Jan')[0];
    if (mark.kind !== 'text') throw new Error('expected text');
    expect(mark.anchor).toBe('middle');
    expect(jan.x + jan.width / 2).toBeCloseTo(mark.x, 6);
    expect(jan.fontName).toEqual({ family: 'Inter', style: 'Regular' });
    // A label keeps its edge when its width changes later: by editing, or when the font of another script loads.
    const held = (word: string) => (texts.filter((t) => t.characters === word)[0] as unknown as { textAlignHorizontal: string }).textAlignHorizontal;
    expect([held('Jan'), held('500'), held('Orders')]).toEqual(['CENTER', 'RIGHT', 'LEFT']);
    expect(texts.map((t) => t.characters)).toEqual(expect.arrayContaining(['320', '410', '0', '500', 'Orders']));
  });

  it('puts the middle of a stroke on its points, though Figma paints a line layer on one side of its axis', async () => {
    const state = chart('dumbbell', 'Step,Before,After\nSign up,48,71');
    const { frame } = await place(state);
    const scene = sceneOf(state);
    const marks = scene.groups.reduce<Scene['groups'][number]['marks']>((l, g) => l.concat(g.marks), []).filter((m) => m.kind === 'line');
    const lines = frame.descendants().filter((n) => n.type === 'LINE');
    expect(lines).toHaveLength(marks.length);
    lines.forEach((n, i) => {
      const m = marks[i];
      if (m.kind !== 'line') return;
      const [[a, c, x], [b, d, y]] = n.relativeTransform as number[][];
      // The painted band runs from the axis to one weight above it, so its middle is half a weight up.
      expect(x - (c * m.weight) / 2).toBeCloseTo(m.x1, 6);
      expect(y - (d * m.weight) / 2).toBeCloseTo(m.y1, 6);
      expect(x - (c * m.weight) / 2 + a * n.width).toBeCloseTo(m.x2, 1);
      expect(y - (d * m.weight) / 2 + b * n.width).toBeCloseTo(m.y2, 1);
    });
  });

  it('draws lines as open vectors, dots as ringed ellipses and slices as ellipse arcs', async () => {
    const line = (await place(setOptions(chart('line', TWO), { points: true }))).frame;
    const revenue = group(line, 'Revenue').children;
    expect((revenue[0].vectorPaths as Array<{ windingRule: string }>)[0].windingRule).toBe('NONE');
    expect(revenue[0].fills).toEqual([]);
    const dot = revenue.filter((n) => n.type === 'ELLIPSE')[0];
    expect([dot.width, dot.strokeAlign, dot.strokeWeight]).toEqual([8, 'OUTSIDE', 1.5]);

    const pie = (await place(chart('pie', 'Browser,Share\nA,50\nB,30\nC,20'))).frame;
    const slices = pie.descendants().filter((n) => n.arcData !== undefined);
    expect(slices.map((n) => n.name)).toEqual(['A', 'B', 'C']);
    const arc = slices[0].arcData as { startingAngle: number; endingAngle: number; innerRadius: number };
    expect(arc.innerRadius).toBe(0);
    expect(arc.endingAngle - arc.startingAngle).toBeCloseTo(Math.PI, 1);
    // The second chart lands beside the first, not on top of it.
    expect(pie.x).toBeGreaterThanOrEqual(line.x + line.width);
  });

  it('builds every type from its own sample, layer for mark', async () => {
    for (const type of CHART_TYPES) {
      const state = startState(type.id);
      const scene = sceneOf(state);
      const { frame, layers } = await place(state);
      expect(layers, type.id).toBe(countMarks(scene));
      expect(layers, type.id).toBeGreaterThan(5);
      expect(leaves(frame), type.id).toHaveLength(layers);
      expect(leaves(frame).every((n) => Number.isFinite(n.x) && Number.isFinite(n.y) && Number.isFinite(n.width)), type.id).toBe(true);
    }
  });

  it('links colours to the style or variable they came from', async () => {
    fake.library({
      styles: [{ id: 'S:1', name: 'Brand/Plum', type: 'PAINT', paints: solid(0.4, 0.2, 0.4) }],
      variables: [{ id: 'V:1', name: 'blue/500', variableCollectionId: 'C:1', valuesByMode: { m1: { r: 0, g: 0, b: 1 } } }],
      collections: [{ id: 'C:1', name: 'Colours', defaultModeId: 'm1' }],
    });
    const state = setOptions(chart('grouped', TWO), { palette: { kind: 'own', name: 'Brand', colors: ['#663366', '#0000FF'] } });
    const res = await handlers['charts.draw']({ scene: sceneOf(state), saved: writeSaved(state), links: { '#663366': { kind: 'style', id: 'S:1' }, '#0000FF': { kind: 'variable', id: 'V:1' }, '#123456': { kind: 'style', id: 'S:gone' } } });
    const frame = fake.page.children.filter((n) => n.id === res.id)[0];
    expect(group(frame, 'Revenue').children[0].fillStyleId).toBe('S:1');
    const fill = (group(frame, 'Costs').children[0].fills as Array<{ boundVariables?: { color: { id: string } } }>)[0];
    expect(fill.boundVariables && fill.boundVariables.color.id).toBe('V:1');

    // Another mode, or another colour in the style, is not a change made to the chart. Unlinking is.
    for (const bar of group(frame, 'Revenue').children) bar.fills = solid(0.9, 0.1, 0.1);
    for (const bar of group(frame, 'Costs').children) bar.fills = [{ ...fill, color: { r: 0, g: 1, b: 1 } }];
    expect(handlers['charts.selected']()?.edited).toBe(false);
    group(frame, 'Costs').children[0].fills = solid(0, 1, 1);
    expect(handlers['charts.selected']()?.edited).toBe(true);
  });
});

describe('charts.selected', () => {
  it('gives back what the chart was made from, from the frame or any layer in it', async () => {
    const state = setOptions(chart('stacked', TWO), { title: 'Third quarter', gap: 20 });
    const { frame } = await place(state);
    const found = handlers['charts.selected']();
    expect(found).toMatchObject({ id: frame.id, name: 'Third quarter', width: 480, height: 320, edited: false, locked: false });
    expect(readState(found && found.saved)).toEqual(state);
    fake.select([group(frame, 'Revenue').children[1]]);
    expect(handlers['charts.selected']()?.id).toBe(frame.id);
    fake.select([fake.add('RECTANGLE', 'Photo', 0, 0, 10, 10)]);
    expect(handlers['charts.selected']()).toBeNull();
    fake.select([]);
    expect(handlers['charts.selected']()).toBeNull();
  });

  it('notices colours, names and texts changed by hand, but not a new size', async () => {
    const { frame } = await place(chart('column', 'Month,Orders\nJan,320\nFeb,410'));
    frame.resize(700, 400);
    expect(handlers['charts.selected']()).toMatchObject({ width: 700, height: 400, edited: false });
    const bar = frame.descendants().filter((n) => n.type === 'RECTANGLE')[0];
    const before = bar.fills;
    bar.fills = solid(1, 0, 0);
    expect(handlers['charts.selected']()?.edited).toBe(true);
    bar.fills = before;
    expect(handlers['charts.selected']()?.edited).toBe(false);
    frame.descendants().filter((n) => n.type === 'TEXT')[0].characters = 'Changed';
    expect(handlers['charts.selected']()?.edited).toBe(true);
  });

  it('says so when the chart is part of an instance, or when two are selected', async () => {
    const a = (await place(startState('pie'))).frame;
    const b = (await place(startState('bar'))).frame;
    fake.select([a, b]);
    expect(handlers['charts.selected']()).toBeNull();
    fake.add('INSTANCE', 'Report', 0, 0, 500, 500).appendChild(a);
    fake.select([a]);
    expect(handlers['charts.selected']()?.locked).toBe(true);
    await expect(handlers['charts.update']({ id: a.id, scene: sceneOf(startState('pie')), saved: writeSaved(startState('pie')) })).rejects.toThrow('This chart is part of an instance.');
  });

  it('keeps a table that is longer than one entry of plugin data can be', async () => {
    const rows = Array.from({ length: 500 }, (_, i) => `Row number ${i} ${'x'.repeat(250)},${i}`).join('\n');
    const state = chart('line', `Name,Value\n${rows}`);
    expect(writeSaved(state).length).toBeGreaterThan(100000);
    const { frame } = await place(state);
    expect(frame.getPluginData('chart.0').length).toBeLessThan(100000);
    expect(readState(handlers['charts.selected']()?.saved)).toEqual(state);
    // A shorter table afterwards leaves nothing of the long one behind.
    const small = chart('line', 'Name,Value\nA,1\nB,2');
    await handlers['charts.update']({ id: frame.id, scene: sceneOf(small), saved: writeSaved(small) });
    expect(readState(handlers['charts.selected']()?.saved)).toEqual(small);
    expect(frame.getPluginData('chart.1')).toBe('');
  });
});

describe('charts.update', () => {
  it('redraws in the same frame and keeps its name, place, parent and the layers added to it', async () => {
    const { frame } = await place(chart('grouped', TWO));
    const card = fake.add('FRAME', 'Card', 100, 100, 900, 600);
    card.appendChild(frame);
    frame.name = 'Revenue and costs';
    frame.x = 40;
    frame.y = 60;
    const under = new FakeNode('RECTANGLE', 'Tint');
    frame.insertChild(0, under);
    const note = new FakeNode('TEXT', 'My note');
    frame.appendChild(note);
    const next = setOptions(chart('line', `${TWO}\nOct,60,38`), { width: 600, height: 300 });
    const steps = fake.undoSteps;
    const res = await handlers['charts.update']({ id: frame.id, scene: sceneOf(next), saved: writeSaved(next) });
    expect(fake.undoSteps).toBe(steps + 1);
    expect(res.layers).toBe(countMarks(sceneOf(next)));
    expect(frame.parent).toBe(card);
    expect([frame.name, frame.x, frame.y, frame.width, frame.height]).toEqual(['Revenue and costs', 40, 60, 600, 300]);
    // The chart goes back between the two added layers, once.
    expect(frame.children[0]).toBe(under);
    expect(frame.children[frame.children.length - 1]).toBe(note);
    expect(frame.children.slice(1, -1).map((c) => c.name)).toEqual(sceneOf(next).groups.map((g) => g.name));
    expect(fake.page.descendants().filter((n) => n.name === 'Revenue and costs')).toHaveLength(1);
  });

  it('keeps a background changed by hand and follows the theme otherwise', async () => {
    const state = chart('column', 'Month,Orders\nJan,320\nFeb,410');
    const dark = setOptions(state, { theme: 'dark' });
    const { frame } = await place(state);
    await handlers['charts.update']({ id: frame.id, scene: sceneOf(dark), saved: writeSaved(dark) });
    const ground = (frame.fills as Array<{ color: { r: number } }>)[0].color.r;
    expect(ground).toBeLessThan(0.2);
    frame.fills = solid(1, 0.9, 0.8);
    await handlers['charts.update']({ id: frame.id, scene: sceneOf(state), saved: writeSaved(state) });
    expect(frame.fills).toEqual(solid(1, 0.9, 0.8));
  });

  it('selects the chart when the selected layer inside it is replaced, and says when the chart is gone', async () => {
    const state = chart('column', 'Month,Orders\nJan,320\nFeb,410');
    const { frame } = await place(state);
    fake.select([group(frame, 'Orders').children[0]]);
    await handlers['charts.update']({ id: frame.id, scene: sceneOf(state), saved: writeSaved(state) });
    expect(fake.page.selection).toEqual([frame]);
    frame.remove();
    await expect(handlers['charts.update']({ id: frame.id, scene: sceneOf(state), saved: writeSaved(state) })).rejects.toThrow('That chart is no longer on the canvas.');
  });
});

describe('colours for a chart', () => {
  it('reads a palette from the fills of the selection', () => {
    const add = (r: number, g: number, b: number) => {
      const n = fake.add('RECTANGLE', 'swatch', 0, 0, 10, 10);
      n.fills = solid(r, g, b);
      return n;
    };
    fake.select([add(1, 0, 0), add(0, 0, 1), add(1, 0, 0)]);
    expect(handlers['charts.palette']()).toEqual(['#FF0000', '#0000FF']);
    fake.select([fake.add('GROUP', 'no fill', 0, 0, 10, 10)]);
    expect(() => handlers['charts.palette']()).toThrow('Select one or more layers with a solid fill to use their colours.');
  });

  it('lists styles and variables by folder, follows aliases and leaves out what is not a colour', async () => {
    fake.library({
      styles: [
        { id: 'S:1', name: 'Brand/Plum', type: 'PAINT', paints: solid(1, 0, 0) },
        { id: 'S:2', name: 'Brand/Plum again', type: 'PAINT', paints: solid(1, 0, 0) },
        { id: 'S:3', name: 'Photo', type: 'PAINT', paints: [{ type: 'IMAGE' }] },
        { id: 'S:4', name: 'Ink', type: 'PAINT', paints: solid(0, 0, 0) },
      ],
      variables: [
        { id: 'V:1', name: 'blue/500', variableCollectionId: 'C:1', valuesByMode: { a: { r: 0, g: 0, b: 1 }, b: { r: 0, g: 1, b: 1 } } },
        { id: 'V:2', name: 'chart/first', variableCollectionId: 'C:2', valuesByMode: { x: { type: 'VARIABLE_ALIAS', id: 'V:1' } } },
        { id: 'V:3', name: 'chart/loop', variableCollectionId: 'C:2', valuesByMode: { x: { type: 'VARIABLE_ALIAS', id: 'V:3' } } },
      ],
      collections: [
        { id: 'C:1', name: 'Primitives', defaultModeId: 'a' },
        { id: 'C:2', name: 'Roles', defaultModeId: 'x' },
      ],
    });
    expect(await handlers['charts.colors']()).toEqual([
      { name: 'Brand', from: 'style', colors: [{ name: 'Plum', hex: '#FF0000', id: 'S:1' }] },
      { name: 'Colour styles', from: 'style', colors: [{ name: 'Ink', hex: '#000000', id: 'S:4' }] },
      { name: 'blue', from: 'variable', colors: [{ name: '500', hex: '#0000FF', id: 'V:1' }] },
      { name: 'chart', from: 'variable', colors: [{ name: 'first', hex: '#0000FF', id: 'V:2' }] },
    ]);
  });
});

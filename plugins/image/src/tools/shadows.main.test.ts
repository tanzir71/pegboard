// The sandbox half of Shadows: effects on layers, and long shadows drawn as vectors under them.
import { beforeEach, describe, expect, it } from 'vitest';
import type { Matrix } from '../lib/geometry';
import { DEFAULT_LONG, boundsOf, outlines } from '../lib/long-shadow';
import { DEFAULT_SHADOW, buildShadows, toEffects } from '../lib/shadows';
import { FakeNode, installFigma, type FakeFigma } from '../testing/fakeFigma';
import { shadowsHandlers as handlers } from './shadows.main';

let fake: FakeFigma;
beforeEach(() => {
  fake = installFigma();
});

const SOLID = { type: 'SOLID', color: { r: 1, g: 1, b: 1 } };
const box = (w: number, h: number) => [{ windingRule: 'NONZERO', data: `M 0 0 L ${w} 0 L ${w} ${h} L 0 ${h} Z` }];
const card = (props: Record<string, unknown> = {}, parent?: FakeNode) => fake.add('RECTANGLE', { name: 'Card', width: 100, height: 60, fills: [SOLID], fillGeometry: box(100, 60), ...props }, parent);
const select = (...nodes: FakeNode[]) => (fake.currentPage.selection = nodes);
const settings = { ...DEFAULT_LONG, length: 100, angle: 270, opacity: 40, fade: false, color: '#FF0000' };
const vectors = (parent: FakeNode = fake.currentPage) => (parent.children as FakeNode[]).filter((n) => n.type === 'VECTOR');

describe('shadows.long', () => {
  it('draws a vector right under the layer, away from the light', async () => {
    const below = card({ name: 'Below' });
    const node = card({ x: 20, y: 10 });
    select(node);
    expect(await handlers['shadows.long']({ settings })).toEqual({ applied: 1, replaced: 0, skipped: 0, heavy: 0, hidden: 0 });
    const [shadow] = vectors();
    expect((fake.currentPage.children as FakeNode[]).map((n) => n.name)).toEqual(['Below', 'Card long shadow', 'Card']);
    expect(below.removed).toBe(false);
    // Light from the left: the shadow runs 100 px to the right of a card that is 100 wide.
    const size = boundsOf((shadow.vectorPaths as Array<{ data: string }>).reduce<ReturnType<typeof outlines>>((all, p) => all.concat(outlines(p.data)), []));
    expect(size).toEqual({ left: 0, top: 0, width: 200, height: 60 });
    expect([shadow.x, shadow.y].map(Math.round)).toEqual([20, 10]);
    expect(shadow.fills).toEqual([{ type: 'SOLID', color: { r: 1, g: 0, b: 0 } }]);
    expect(shadow.opacity).toBe(0.4);
    expect(fake.undoSteps).toBe(1);
    expect(fake.currentPage.selection).toEqual([node]);
  });
  it('replaces its own shadow instead of adding a second', async () => {
    const node = card();
    select(node);
    await handlers['shadows.long']({ settings });
    expect(await handlers['shadows.long']({ settings: { ...settings, length: 50 } })).toMatchObject({ applied: 1, replaced: 1 });
    expect(vectors()).toHaveLength(1);
    // A selected shadow stands for its card, alone or along with it.
    for (const picked of [[node, vectors()[0]], [vectors()[0]]]) {
      select(...picked.map((n) => (n.removed ? vectors()[0] : n)));
      expect(await handlers['shadows.long']({ settings })).toMatchObject({ applied: 1, replaced: 1, skipped: 0 });
      expect(vectors()).toHaveLength(1);
    }
    const orphan = vectors()[0];
    node.remove();
    select(orphan);
    expect(await handlers['shadows.long']({ settings })).toMatchObject({ applied: 0, skipped: 1 });
  });
  it('keeps the light where it is for a turned layer', async () => {
    const quarter: Matrix = [
      [0, -1, 60],
      [1, 0, 0],
    ];
    const node = card({ relativeTransform: quarter });
    select(node);
    await handlers['shadows.long']({ settings });
    const [shadow] = vectors();
    const all = (shadow.vectorPaths as Array<{ data: string }>).reduce<ReturnType<typeof outlines>>((list, p) => list.concat(outlines(p.data)), []);
    // On the page the card covers 0 to 60 across; its shadow reaches 100 further right.
    const m = shadow.absoluteTransform;
    const xs = all.reduce<number[]>((list, s) => list.concat(s.map((p) => m[0][0] * p.x + m[0][1] * p.y + m[0][2])), []);
    expect(Math.round(Math.min(...xs))).toBe(0);
    expect(Math.round(Math.max(...xs))).toBe(160);
  });
  it('fades with a gradient from the layer to the far end', async () => {
    select(card());
    await handlers['shadows.long']({ settings: { ...settings, fade: true } });
    const [paint] = vectors()[0].fills as Array<{ type: string; gradientTransform: Matrix; gradientStops: Array<{ color: { a: number } }> }>;
    expect(paint.type).toBe('GRADIENT_LINEAR');
    expect(paint.gradientStops.map((s) => s.color.a)).toEqual([1, 0]);
    // In a box of 200 by 60: 0 in the middle of the card, 1 at the right edge.
    const at = (x: number) => paint.gradientTransform[0][0] * x + paint.gradientTransform[0][1] * 0.5 + paint.gradientTransform[0][2];
    expect(at(0.25)).toBeCloseTo(0, 5);
    expect(at(1)).toBeCloseTo(1, 5);
  });
  it('takes the shapes inside a group, and stays out of the flow of auto layout', async () => {
    const group = fake.add('GROUP', { name: 'Logo', width: 100, height: 60 });
    card({}, group);
    card({ visible: false }, group);
    const frame = fake.add('FRAME', { name: 'Row', layoutMode: 'HORIZONTAL', fills: [], width: 300, height: 80 });
    const inside = card({ name: 'Item' }, frame);
    select(group, inside);
    expect(await handlers['shadows.long']({ settings })).toMatchObject({ applied: 2, skipped: 0 });
    expect(vectors()[0].name).toBe('Logo long shadow');
    expect((frame.children as FakeNode[]).map((n) => n.name)).toEqual(['Item long shadow', 'Item']);
    expect(fake.undoSteps).toBe(1);
  });
  it('puts the shadow under the whole instance when the layer is inside one', async () => {
    const main = fake.add('COMPONENT', { name: 'Button', fills: [] });
    card({ name: 'Label' }, main);
    const instance = fake.instance(main, { name: 'Copy' });
    select((instance.children as FakeNode[])[0]);
    expect(await handlers['shadows.long']({ settings })).toMatchObject({ applied: 1 });
    expect((fake.currentPage.children as FakeNode[]).map((n) => n.name)).toEqual(['Button', 'Label long shadow', 'Copy']);
  });
  it('leaves a layer alone when its shadow would hide under the background of the instance', async () => {
    const main = fake.add('COMPONENT', { name: 'Button', fills: [SOLID] });
    card({ name: 'Label' }, main);
    select((fake.instance(main).children as FakeNode[])[0]);
    expect(await handlers['shadows.long']({ settings })).toMatchObject({ applied: 0, hidden: 1 });
    expect(vectors()).toEqual([]);
  });
  it('gives a component and its instance one shadow each', async () => {
    const main = fake.add('COMPONENT', { name: 'Button', fills: [SOLID] });
    const label = card({ name: 'Label' }, main);
    const inside = (fake.instance(main).children as FakeNode[])[0];
    select(inside, label);
    expect(await handlers['shadows.long']({ settings })).toMatchObject({ applied: 2, hidden: 0 });
    expect(vectors(main)).toHaveLength(1);
    expect(vectors()).toEqual([]);
  });
  it('finds its shadow again after the layer moved to another frame', async () => {
    const node = card();
    select(node);
    await handlers['shadows.long']({ settings });
    const frame = fake.add('FRAME', { layoutMode: 'NONE' });
    frame.appendChild(node);
    expect(await handlers['shadows.long']({ settings })).toMatchObject({ replaced: 1 });
    expect(vectors()).toEqual([]);
    expect(vectors(frame)).toHaveLength(1);
  });
  it('keeps the shadow of a copied pair apart from the first', async () => {
    const node = card();
    select(node);
    await handlers['shadows.long']({ settings });
    const firstShadow = vectors()[0];
    firstShadow.clone();
    const copy = node.clone();
    copy.fillGeometry = node.fillGeometry;
    copy.name = 'Copy';
    select(node);
    expect(await handlers['shadows.long']({ settings })).toMatchObject({ replaced: 1 });
    expect(vectors()).toHaveLength(2);
    select(copy);
    expect(await handlers['shadows.long']({ settings })).toMatchObject({ replaced: 1 });
    expect((fake.currentPage.children as FakeNode[]).map((n) => n.name)).toEqual(['Card long shadow', 'Card', 'Copy long shadow', 'Copy']);
  });
  it('still knows the shadows of an earlier version', async () => {
    const node = card();
    fake.add('VECTOR', { data: { 'pegboard-long-shadow-for': node.id } });
    select(node);
    expect(await handlers['shadows.long']({ settings })).toMatchObject({ replaced: 1 });
    expect(vectors()).toHaveLength(1);
  });
  it('goes behind the layer in auto layout that stacks the first on top', async () => {
    const frame = fake.add('FRAME', { layoutMode: 'HORIZONTAL', itemReverseZIndex: true, fills: [] });
    const node = card({}, frame);
    card({ name: 'Next' }, frame);
    select(node);
    await handlers['shadows.long']({ settings });
    expect((frame.children as FakeNode[]).map((n) => n.name)).toEqual(['Card', 'Card long shadow', 'Next']);
  });
  it('skips what draws nothing or is too heavy, and says how many', async () => {
    const many = `M 0 0 ${Array.from({ length: 21000 }, (_v, i) => `L ${i % 100} ${i}`).join(' ')} Z`;
    select(card({ fills: [] }), card({ fills: [{ ...SOLID, visible: false }] }), card({ fillGeometry: [{ windingRule: 'NONZERO', data: many }] }));
    expect(await handlers['shadows.long']({ settings })).toEqual({ applied: 0, replaced: 0, skipped: 2, heavy: 1, hidden: 0 });
    expect(fake.undoSteps).toBe(0);
    expect(vectors()).toEqual([]);
    select();
    await expect(handlers['shadows.long']({ settings })).rejects.toThrow('Select a layer first.');
  });
});

describe('shadows.shape', () => {
  it('hands out the outline of the first layer for the preview', () => {
    expect(handlers['shadows.shape']()).toBeNull();
    select(card({ fills: fake.mixed }));
    expect(handlers['shadows.shape']()).toEqual({ name: 'Card', width: 100, height: 60, path: 'M 0 0 L 100 0 L 100 60 L 0 60 Z' });
    select(card({ fills: [] }));
    expect(handlers['shadows.shape']()).toBeNull();
  });
});

describe('shadows.apply', () => {
  it('writes clay as drop and inner shadows and keeps blurs', async () => {
    const blur = { type: 'LAYER_BLUR', radius: 4 };
    const node = card({ effects: [blur, { type: 'DROP_SHADOW' }] });
    select(node);
    const effects = toEffects(buildShadows({ ...DEFAULT_SHADOW, layers: 2, clay: 60 }), '#7A1710');
    expect(await handlers['shadows.apply']({ effects, mode: 'replace', styleName: '' })).toMatchObject({ applied: 1 });
    expect((node.effects as Array<{ type: string }>).map((e) => e.type)).toEqual(['LAYER_BLUR', 'DROP_SHADOW', 'DROP_SHADOW', 'INNER_SHADOW', 'INNER_SHADOW']);
    expect(fake.undoSteps).toBe(1);
  });
  const drop = (y: number, spread = 0) => ({ type: 'DROP_SHADOW' as const, color: { r: 0, g: 0, b: 0, a: 0.2 }, offset: { x: 0, y }, radius: 4, spread, visible: true as const, blendMode: 'NORMAL' as const });
  const apply = (effects: ReturnType<typeof drop>[], mode: 'add' | 'replace' = 'add', styleName = '') => handlers['shadows.apply']({ effects, mode, styleName });
  const count = (node: FakeNode) => (node.effects as unknown[]).length;

  it('adds once to a component and the instance that follows it', async () => {
    const main = fake.add('COMPONENT', { fills: [SOLID] });
    const copy = fake.instance(main);
    const apart = fake.instance(main);
    apart.effects = [drop(9)];
    select(copy, apart, main);
    expect(await apply([drop(1)])).toMatchObject({ applied: 3 });
    expect([main, copy, apart].map(count)).toEqual([1, 1, 2]);
    expect(Object.prototype.hasOwnProperty.call(copy, 'ownEffects')).toBe(false);
  });
  it('says when Figma has no room for all of them', async () => {
    const node = card();
    select(node);
    expect(await apply([1, 2, 3, 4, 5].map((y) => drop(y)))).toMatchObject({ applied: 1, cut: 0 });
    expect(await apply([1, 2, 3, 4, 5].map((y) => drop(y)))).toMatchObject({ applied: 1, cut: 1 });
    expect(count(node)).toBe(8);
  });
  it('counts the layers on which Figma ignores the spread', async () => {
    const shapes = [card(), fake.add('ELLIPSE'), fake.add('TEXT'), fake.add('VECTOR'), fake.add('FRAME', { fills: [SOLID], clipsContent: true }), fake.add('FRAME', { fills: [SOLID], clipsContent: false }), fake.add('FRAME', { fills: [], clipsContent: true })];
    select(...shapes);
    expect(await apply([drop(2, 6)], 'replace')).toMatchObject({ applied: 7, withoutSpread: 4 });
    expect(await apply([drop(2)], 'replace')).toMatchObject({ applied: 7, withoutSpread: 0 });
  });
  it('saves a style and links the layers to it', async () => {
    const node = card();
    select(node);
    expect(await apply([drop(2)], 'replace', 'Card')).toMatchObject({ linked: 1, style: 'Card', styleUpdated: false });
    expect(await apply([drop(3)], 'replace', 'Card')).toMatchObject({ linked: 1, styleUpdated: true });
    expect(Array.from(fake.styles.values())).toHaveLength(1);
  });
});

// Colours, run against the small fake document in src/testing.
import { beforeEach, describe, expect, it } from 'vitest';
import { handlers } from '../handlers';
import { swapChanges, type ColorChange } from '../lib/colors';
import { FakeNode, installFakeFigma, solid, type Fake } from '../testing/fakeFigma';
import type { ColorReplaceQuery } from './colors.main';

let f: Fake;
beforeEach(() => {
  f = installFakeFigma();
});

const BLUE = '#4F46E5';
const NAVY = '#111827';
const box = (fills: unknown[], parent?: FakeNode) => {
  const node = f.add('RECTANGLE', 'Box', 0, 0, 10, 10, parent);
  node.fills = fills;
  return node;
};
const base = (changes: ColorChange[], patch: Partial<ColorReplaceQuery> = {}): ColorReplaceQuery => ({ scope: 'page', changes, keepOpacity: true, linked: 'source', instances: false, ...patch });
const to = (hex: string): ColorChange[] => [{ from: BLUE, to: { kind: 'color', hex } }];
const shadow = (hex: string, a: number) => ({ type: 'DROP_SHADOW', color: { ...(solid(hex).color as object), a }, offset: { x: 0, y: 4 }, radius: 8, visible: true, blendMode: 'NORMAL' });

describe('colors.scan', () => {
  it('finds fills, strokes, text runs, effects and gradient stops, and names what they come from', async () => {
    const style = f.addStyle('PAINT', 'brand/primary', { paints: [solid(BLUE)] });
    const ink = f.addVariable('text/strong', 'COLOR', { ...(solid(NAVY).color as object), a: 1 });
    const a = box([solid(BLUE)]);
    await a.setFillStyleIdAsync(style.id);
    a.strokes = [solid(NAVY)];
    a.effects = [shadow(NAVY, 0.1)];
    box([{ type: 'GRADIENT_LINEAR', gradientStops: [{ position: 0, color: { ...(solid(BLUE).color as object), a: 1 } }, { position: 1, color: { ...(solid('#FFFFFF').color as object), a: 0 } }] }]);
    f.addText('Title', 'Save now', 0, 0, undefined, { fills: [{ ...solid(NAVY), boundVariables: { color: { type: 'VARIABLE_ALIAS', id: ink.id } } }] }).paint(5, 8, { fills: [solid(BLUE, 0.5)] });
    const scan = await handlers['colors.scan']({ scope: 'page' });
    const by = (hex: string) => scan.colors.filter((c) => c.hex === hex)[0];
    expect(by(BLUE)).toMatchObject({ uses: 3, layers: 3, places: { fill: 1, gradient: 1, text: 1 }, linked: 1, names: ['brand/primary'] });
    expect(by(NAVY)).toMatchObject({ uses: 3, layers: 2, places: { stroke: 1, effect: 1, text: 1 }, linked: 1, names: ['text/strong'] });
    expect(scan.links.map((l) => [l.kind, l.name, l.hex])).toEqual([
      ['style', 'brand/primary', BLUE],
      ['variable', 'text/strong', NAVY],
    ]);
  });
});

describe('colors.replace', () => {
  it('replaces loose uses everywhere, keeps opacity, and counts the same as the plan', async () => {
    const a = box([solid(BLUE, 0.4)]);
    a.effects = [shadow(BLUE, 0.2)];
    const text = f.addText('T', 'Save now', 0, 0).paint(5, 8, { fills: [solid(BLUE)] });
    const plan = await handlers['colors.plan'](base(to('#0D99FF')));
    expect([plan.uses, plan.layers, f.undoSteps]).toEqual([3, 2, 0]);
    expect(a.fills).toEqual([solid(BLUE, 0.4)]);
    const done = await handlers['colors.replace'](base(to('#0D99FF')));
    expect(done).toEqual(plan);
    expect(a.fills).toEqual([solid('#0D99FF', 0.4)]);
    expect(a.effects).toEqual([shadow('#0D99FF', 0.2)]);
    expect(text.getStyledTextSegments(['fills']).map((s) => s.characters)).toEqual(['Save ', 'now']);
    expect(f.undoSteps).toBe(1);
  });

  it('swaps two colours', async () => {
    const a = box([solid(BLUE)]);
    const b = box([solid(NAVY)]);
    await handlers['colors.replace'](base(swapChanges(BLUE, NAVY)));
    expect([a.fills, b.fills]).toEqual([[solid(NAVY, 1)], [solid(BLUE, 1)]]);
  });

  it('changes the style or variable behind a linked colour, or unlinks, or leaves it', async () => {
    const style = f.addStyle('PAINT', 'brand', { paints: [solid(BLUE)] });
    const raw = { ...(solid(BLUE).color as object), a: 1 };
    const primitive = f.addVariable('indigo/600', 'COLOR', raw);
    const semantic = f.addVariable('bg/brand', 'COLOR', { type: 'VARIABLE_ALIAS', id: primitive.id });
    const a = box([solid(BLUE)]);
    await a.setFillStyleIdAsync(style.id);
    const b = box([{ ...solid(BLUE), boundVariables: { color: { type: 'VARIABLE_ALIAS', id: semantic.id } } }]);
    const left = await handlers['colors.plan'](base(to('#0D99FF'), { linked: 'leave' }));
    expect([left.uses, left.linkedLeft]).toEqual([0, 2]);
    const done = await handlers['colors.replace'](base(to('#0D99FF')));
    expect([done.uses, done.following, done.styles, done.variables]).toEqual([0, 2, ['brand'], ['indigo/600']]);
    expect(style.paints).toEqual([solid('#0D99FF')]);
    expect(primitive.valuesByMode.m1).toMatchObject({ b: 1, a: 1 });
    expect(semantic.valuesByMode.m1).toEqual({ type: 'VARIABLE_ALIAS', id: primitive.id });
    expect([a.fillStyleId, f.undoSteps]).toEqual([style.id, 1]);
    const cut = await handlers['colors.replace'](base(to('#FF0000'), { linked: 'replace' }));
    expect(cut.uses).toBe(2);
    expect((b.fills as Array<{ boundVariables?: unknown }>)[0].boundVariables).toBeUndefined();
  });

  it('leaves library styles alone and says so', async () => {
    const style = f.addStyle('PAINT', 'brand', { paints: [solid(BLUE)] });
    style.remote = true;
    await box([solid(BLUE)]).setFillStyleIdAsync(style.id);
    const done = await handlers['colors.replace'](base(to('#0D99FF')));
    expect([done.uses, done.styles, done.linkedLeft, f.undoSteps]).toEqual([0, [], 1, 0]);
  });

  it('applies a style where it fits, and the plain colour where it would change the opacity', async () => {
    const style = f.addStyle('PAINT', 'accent', { paints: [solid('#0D99FF')] });
    const whole = box([solid(BLUE)]);
    const glass = box([solid(BLUE, 0.5)]);
    const target: ColorChange[] = [{ from: BLUE, to: { kind: 'style', id: style.id, hex: '#0D99FF', opacity: 1 } }];
    const done = await handlers['colors.replace'](base(target));
    expect([done.uses, done.loose]).toEqual([2, 1]);
    expect(whole.fillStyleId).toBe(style.id);
    expect([glass.fillStyleId, glass.fills]).toEqual(['', [solid('#0D99FF', 0.5)]]);
  });

  it('binds a variable only where that keeps the opacity, because a bound fill takes the variable\'s', async () => {
    const v = f.addVariable('accent', 'COLOR', { ...(solid('#0D99FF').color as object), a: 1 });
    const bound = { ...solid('#0D99FF', 1), boundVariables: { color: { type: 'VARIABLE_ALIAS', id: v.id } } };
    const target: ColorChange[] = [{ from: BLUE, to: { kind: 'variable', id: v.id, hex: '#0D99FF', opacity: 1 } }];
    const [glass, full] = [box([solid(BLUE, 0.5)]), box([solid(BLUE)])];
    expect(await handlers['colors.replace'](base(target))).toMatchObject({ uses: 2, loose: 1 });
    expect([glass.fills, full.fills]).toEqual([[solid('#0D99FF', 0.5)], [bound]]);
    glass.fills = [solid(BLUE, 0.5)];
    expect(await handlers['colors.replace'](base(target, { keepOpacity: false }))).toMatchObject({ uses: 1, loose: 0 });
    expect(glass.fills).toEqual([bound]);
  });

  it('lets instances follow their component, and changes what was overridden there', async () => {
    const card = f.add('FRAME', 'Card', 0, 0, 100, 100);
    box([solid(BLUE)], card);
    box([solid(NAVY)], card);
    const main = f.component(card);
    const inst = main.createInstance();
    inst.kids[1].fills = [solid(BLUE)];
    const done = await handlers['colors.replace'](base(to('#0D99FF')));
    expect([done.uses, done.inInstances]).toEqual([2, 1]);
    expect(inst.kids[0].fills).toEqual([solid('#0D99FF', 1)]);
    expect('fills' in inst.kids[0].own).toBe(false);
    expect(inst.kids[1].fills).toEqual([solid('#0D99FF', 1)]);
    // With overrides asked for, a layer that already followed is still not overridden.
    await handlers['colors.replace'](base([{ from: '#0D99FF', to: { kind: 'color', hex: '#FF0000' } }], { instances: true }));
    expect('fills' in inst.kids[0].own).toBe(false);
  });

  it('counts what Figma selects, which leaves out layers in a selected parent', async () => {
    const card = f.add('FRAME', 'Card', 0, 0, 100, 100);
    card.fills = [solid(BLUE)];
    box([solid(BLUE)], card);
    box([solid(BLUE)]);
    expect(await handlers['colors.select']({ scope: 'page', hexes: [BLUE] })).toEqual({ selected: 2, elsewhere: 0 });
  });

  it('works on the layers that were selected at the scan', async () => {
    const a = box([solid(BLUE)]);
    const b = box([solid(BLUE)]);
    f.select(a);
    const scan = await handlers['colors.scan']({ scope: 'selection' });
    f.select(b);
    await handlers['colors.replace'](base(to('#0D99FF'), { scope: 'selection', roots: scan.roots }));
    expect([a.fills, b.fills]).toEqual([[solid('#0D99FF', 1)], [solid(BLUE)]]);
  });

  it('scans and plans ten thousand layers quickly', async () => {
    f.page.children = Array.from({ length: 100 }, (_v, i) => {
      const frame = new FakeNode('FRAME', `Frame ${i}`);
      frame.parent = f.page;
      frame.children = Array.from({ length: 100 }, (_w, k) => {
        const r = new FakeNode('RECTANGLE', 'Box');
        r.own.fills = [solid(k % 2 ? BLUE : `#0000${(k + 16).toString(16).toUpperCase()}`)];
        r.parent = frame;
        return r;
      });
      return frame;
    });
    const start = Date.now();
    const scan = await handlers['colors.scan']({ scope: 'page' });
    const plan = await handlers['colors.plan'](base(to('#0D99FF')));
    expect([scan.layers, plan.uses]).toEqual([10100, 5000]);
    expect(Date.now() - start).toBeLessThan(25000);
  });
});

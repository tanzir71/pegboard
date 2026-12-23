// Fonts, run against the small fake document in src/testing. What it looks like still has to be checked in Figma.
import { beforeEach, describe, expect, it } from 'vitest';
import { handlers } from '../handlers';
import { installFakeFigma, type Fake } from '../testing/fakeFigma';

let f: Fake;
beforeEach(() => {
  f = installFakeFigma();
});

const font = (family: string, style: string) => ({ family, style });
const old = (style: string) => ({ fontName: font('Helvetica Neue', style) });
const toInter = (from: string, to = from) => ({ from: font('Helvetica Neue', from), to: font('Inter', to) });
const base = { scope: 'page' as const, pairs: [toInter('Regular'), toInter('Bold')], textStyles: true };

describe('fonts.scan', () => {
  it('lists families with weights, sizes and a sample, and flags the missing one', async () => {
    f.addText('Title', 'Pricing that scales', 0, 0, undefined, { ...old('Bold'), fontSize: 24 });
    f.addText('Body', 'Per seat', 0, 40, undefined, { ...old('Regular'), fontSize: 14 });
    f.addText('Mixed', 'Save now', 0, 80).paint(0, 4, { fontName: font('Inter', 'Bold') });
    const scan = await handlers['fonts.scan']({ scope: 'page' });
    const helvetica = scan.families.filter((x) => x.family === 'Helvetica Neue')[0];
    expect(helvetica.missing).toBe(true);
    expect(helvetica.sample && helvetica.sample.text).toBe('Pricing that scales');
    expect(helvetica.styles.map((s) => [s.style, s.layers, s.sizes])).toEqual([
      ['Regular', 1, [{ size: 14, layers: 1 }]],
      ['Bold', 1, [{ size: 24, layers: 1 }]],
    ]);
    const inter = scan.families.filter((x) => x.family === 'Inter')[0];
    expect([inter.layers, inter.missing, inter.styles.map((s) => s.style)]).toEqual([1, false, ['Regular', 'Bold']]);
  });

  it('loads other pages only for the whole file, and then lists fonts only a style or variable uses', async () => {
    const second = f.addPage('Archive');
    f.addText('Old', 'Archived', 0, 0, second, old('Regular'));
    f.addStyle('TEXT', 'Code / small', { fontName: font('Roboto', 'Regular'), fontSize: 12 });
    f.addVariable('font/heading', 'STRING', 'Roboto', { scopes: ['FONT_FAMILY'] });
    const page = await handlers['fonts.scan']({ scope: 'page' });
    expect([page.textLayers, second.loadedPage]).toEqual([0, false]);
    const file = await handlers['fonts.scan']({ scope: 'file' });
    expect([file.textLayers, file.pages, second.loadedPage]).toEqual([1, 2, true]);
    const roboto = file.families.filter((x) => x.family === 'Roboto')[0];
    expect([roboto.layers, roboto.textStyles, roboto.variables]).toEqual([0, 1, 1]);
  });
});

describe('fonts.replace', () => {
  it('plans exactly what it then does, run by run, in one undo step', async () => {
    const one = f.addText('Title', 'Pricing', 0, 0, undefined, old('Bold'));
    const mixed = f.addText('Mixed', 'Save now', 0, 40, undefined, old('Regular')).paint(0, 4, old('Bold'));
    const other = f.addText('Other', 'Keep me', 0, 80);
    const plan = await handlers['fonts.plan'](base);
    expect([plan.layers, plan.ranges, plan.rows.map((r) => r.text)]).toEqual([2, 3, ['Pricing', 'Save']]);
    expect(one.fontName).toEqual(font('Helvetica Neue', 'Bold'));
    expect(f.undoSteps).toBe(0);
    const done = await handlers['fonts.replace'](base);
    expect([done.layers, done.ranges, done.failed]).toEqual([2, 3, 0]);
    expect(one.fontName).toEqual(font('Inter', 'Bold'));
    expect(mixed.getStyledTextSegments(['fontName']).map((s) => [s.characters, (s.fontName as { style: string }).style])).toEqual([
      ['Save', 'Bold'],
      [' now', 'Regular'],
    ]);
    expect(other.fontName).toEqual(font('Inter', 'Regular'));
    expect(f.undoSteps).toBe(1);
  });

  it('changes one size of one weight and leaves the rest', async () => {
    const small = f.addText('Small', 'Terms', 0, 0, undefined, { ...old('Regular'), fontSize: 11 });
    const body = f.addText('Body', 'Per seat', 0, 40, undefined, { ...old('Regular'), fontSize: 14 });
    const done = await handlers['fonts.replace']({ ...base, pairs: [toInter('Regular')], fromSize: 11, toSize: 12 });
    expect(done.layers).toBe(1);
    expect([small.fontName, small.fontSize]).toEqual([font('Inter', 'Regular'), 12]);
    expect([body.fontName, body.fontSize]).toEqual([font('Helvetica Neue', 'Regular'), 14]);
  });

  it('updates the text style and leaves its layers linked to it', async () => {
    const style = f.addStyle('TEXT', 'Heading', { fontName: font('Helvetica Neue', 'Bold'), fontSize: 24 });
    const linked = f.addText('Title', 'Pricing', 0, 0, undefined, { ...old('Bold'), textStyleId: style.id });
    const done = await handlers['fonts.replace'](base);
    expect([done.textStyles, done.layers, done.following]).toEqual([1, 0, 1]);
    expect(style.fontName).toEqual(font('Inter', 'Bold'));
    expect(linked.textStyleId).toBe(style.id);
  });

  it('changes a family variable, relinks what needs another style name, and leaves text held by other variables', async () => {
    const family = f.addVariable('font/body', 'STRING', 'Helvetica Neue', { scopes: ['FONT_FAMILY'] });
    const bind = (id: string) => ({ boundVariables: { fontFamily: { type: 'VARIABLE_ALIAS', id } } });
    const text = f.addText('Label', 'Buy', 0, 0, undefined, { ...old('Heavy'), ...bind(family.id) });
    const held = f.addText('Remote', 'Held', 0, 40, undefined, { ...old('Bold'), ...bind('V:remote') });
    // The panel reads the binding from the layer, as Figma reports it.
    text.boundVariables = { fontFamily: [{ id: family.id }] };
    held.boundVariables = { fontFamily: [{ id: 'V:remote' }] };
    const done = await handlers['fonts.replace']({ ...base, pairs: [toInter('Bold'), toInter('Heavy', 'Bold')], variables: true });
    expect([done.variables, done.layers, done.bound]).toEqual([1, 1, 1]);
    expect(family.valuesByMode.m1).toBe('Inter');
    expect(text.getStyledTextSegments(['fontName', 'boundVariables'])[0]).toMatchObject({ fontName: font('Inter', 'Bold'), boundVariables: { fontFamily: { id: family.id } } });
    expect(held.fontName).toEqual(font('Helvetica Neue', 'Bold'));
  });

  it('reports what the plan promised, also for text that follows its style or component', async () => {
    const style = f.addStyle('TEXT', 'Heading', { fontName: font('Helvetica Neue', 'Bold'), fontSize: 24 });
    f.addText('Title', 'Pricing', 0, 0, undefined, { ...old('Bold'), textStyleId: style.id });
    const card = f.add('FRAME', 'Card', 0, 0, 200, 100);
    f.addText('Title', 'Pricing', 0, 0, card, old('Bold'));
    f.component(card).createInstance();
    const { layers, ranges, following, inInstances, textStyles } = await handlers['fonts.plan'](base);
    expect([layers, following, inInstances, textStyles]).toEqual([1, 1, 1, 1]);
    expect(await handlers['fonts.replace'](base)).toMatchObject({ layers, ranges, following, inInstances, textStyles, failed: 0 });
  });

  it('changes a size on its own where a variable decides the family', async () => {
    const text = f.addText('Label', 'Buy', 0, 0, undefined, { ...old('Bold'), fontSize: 11 });
    text.boundVariables = { fontFamily: [{ id: 'V:remote' }] };
    const keep = { from: font('Helvetica Neue', 'Bold'), to: font('Helvetica Neue', 'Bold') };
    f.fonts.push(font('Helvetica Neue', 'Bold'));
    expect(await handlers['fonts.replace']({ ...base, pairs: [keep], fromSize: 11, toSize: 14 })).toMatchObject({ layers: 1, bound: 0 });
    expect(text.fontSize).toBe(14);
  });

  it('counts text inside instances and only overrides it when asked', async () => {
    const card = f.add('FRAME', 'Card', 0, 0, 200, 100);
    f.addText('Title', 'Pricing', 0, 0, card, old('Bold'));
    const main = f.component(card);
    const instance = main.createInstance();
    // The main component sits on this page too, so its instance follows without a change of its own.
    const plan = await handlers['fonts.plan'](base);
    expect([plan.layers, plan.inInstances]).toEqual([1, 1]);
    await handlers['fonts.replace'](base);
    expect(instance.kids[0].fontName).toEqual(font('Inter', 'Bold'));
    expect(instance.kids[0].chars).toBeNull();
  });

  it('says which font cannot be loaded', async () => {
    await expect(handlers['fonts.replace']({ ...base, pairs: [{ from: font('Inter', 'Bold'), to: font('Nope', 'Bold') }] })).rejects.toThrow('Could not load Nope Bold');
  });
});

// The sandbox handlers against a stand-in for Figma: what changes, what is left alone and why, and that each action
// is one undo step.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Api } from '../handlers';
import { alias, boundPaint, installFakeFigma, rgb, segment, type FakeOptions } from '../testing/fakeFigma';

type Fake = ReturnType<typeof installFakeFigma>;
let f: Fake;
let api: Api;

async function start(options: FakeOptions = {}) {
  f = installFakeFigma(options);
  vi.resetModules();
  api = (await import('../handlers')).handlers;
}
beforeEach(() => start());

const BLACK = rgb(0, 0, 0);
const WHITE = rgb(1, 1, 1);
const idIn = (paints: unknown, i = 0) => (paints as Array<{ boundVariables?: { color?: { id: string } } }>)[i].boundVariables?.color?.id;

describe('modes', () => {
  it('moves a mode by trading names, values and pins with its neighbour', async () => {
    const { c, v, m } = f.collection('Theme', ['Light', 'Dark'], { bg: [WHITE, BLACK] });
    const card = f.node('FRAME', { explicitVariableModes: { [c.id]: m.Dark } });
    const main = f.node('COMPONENT', { explicitVariableModes: { [c.id]: m.Dark } });
    const follows = f.instance(main);
    const button = f.node('FRAME', { reactions: [{ trigger: { type: 'ON_CLICK' }, actions: [{ type: 'SET_VARIABLE_MODE', variableCollectionId: c.id, variableModeId: m.Dark }] }] });
    f.page.add(card, main);
    f.second.add(follows, button);
    const done = await api['modes.move']({ collectionId: c.id, modeId: m.Dark, by: -1 });
    expect(c.modes.map((x) => x.name)).toEqual(['Dark', 'Light']);
    expect(v.bg.valuesByMode[c.modes[0].modeId]).toEqual(BLACK);
    // Everything that was dark still is, on every page, and the instance did not flip back.
    for (const n of [card, main, follows]) expect(n.explicitVariableModes[c.id]).toBe(c.modes[0].modeId);
    expect('explicitVariableModes' in follows.own).toBe(false);
    expect(JSON.stringify(button.reactions)).toContain(c.modes[0].modeId);
    expect(done).toMatchObject({ name: 'Dark', repinned: 3, failed: [] });
    expect(f.undo.count).toBe(1);
    await expect(api['modes.move']({ collectionId: c.id, modeId: c.modes[0].modeId, by: -1 })).rejects.toThrow('Dark is already at the end.');
  });
  it('renames, duplicates and deletes, but never the last mode or a name that is taken', async () => {
    const { c, v, m } = f.collection('Theme', ['Light', 'Dark'], { bg: [WHITE, BLACK] });
    await api['modes.rename']({ collectionId: c.id, modeId: m.Dark, name: ' Night ' });
    expect(c.modes[1].name).toBe('Night');
    await expect(api['modes.rename']({ collectionId: c.id, modeId: m.Dark, name: 'Light' })).rejects.toThrow('already has a mode called "Light"');
    const copy = await api['modes.duplicate']({ collectionId: c.id, modeId: m.Dark, name: '' });
    expect(copy.name).toBe('Night copy');
    expect(v.bg.valuesByMode[copy.modeId]).toEqual(BLACK);
    await api['modes.remove']({ collectionId: c.id, modeId: m.Dark });
    await api['modes.remove']({ collectionId: c.id, modeId: copy.modeId });
    await expect(api['modes.remove']({ collectionId: c.id, modeId: m.Light })).rejects.toThrow('at least one mode');
    expect(f.undo.count).toBe(4);
  });
  it('says what a refused mode means and leaves nothing half done', async () => {
    await start({ modeLimit: 1 });
    const { c } = f.collection('Theme', ['Light', 'Dark'], { bg: [WHITE, BLACK] });
    await expect(api['modes.duplicate']({ collectionId: c.id, modeId: c.defaultModeId, name: 'Dim' })).rejects.toThrow('plan allows one mode in a collection');
    await expect(api['modes.duplicateCollection']({ collectionId: c.id, name: '' })).rejects.toThrow('Nothing was copied.');
    expect(f.world.collections).toHaveLength(1);
    expect(f.undo.count).toBe(0);
  });
  it('duplicates a collection with its settings, and keeps references inside the copy', async () => {
    const { c, v } = f.collection('Theme', ['Light', 'Dark'], { ink: [BLACK, WHITE] });
    const text = f.figma.variables.createVariable('text', c, 'COLOR');
    for (const mode of c.modes) text.setValueForMode(mode.modeId, alias(v.ink));
    v.ink.description = 'Darkest';
    v.ink.scopes = ['TEXT_FILL'];
    v.ink.hiddenFromPublishing = true;
    v.ink.setVariableCodeSyntax('WEB', 'var(--ink)');
    const done = await api['modes.duplicateCollection']({ collectionId: c.id, name: '' });
    expect(done).toMatchObject({ collection: 'Theme copy', created: 2, modes: 2, failed: [] });
    const made = f.world.variables.filter((x) => x.variableCollectionId === done.collectionId);
    expect(made[0]).toMatchObject({ name: 'ink', description: 'Darkest', scopes: ['TEXT_FILL'], hiddenFromPublishing: true, codeSyntax: { WEB: 'var(--ink)' } });
    expect(Object.values(made[1].valuesByMode)).toEqual([alias(made[0]), alias(made[0])]);
    expect(f.undo.count).toBe(1);
  });
  it('follows references inside a colour with its own opacity, when copying and when merging', async () => {
    const { c, v } = f.collection('Theme', ['Light'], { ink: [BLACK], copy: [BLACK], faint: [WHITE] });
    const faded = (x: { id: string }) => ({ color: alias(x as Parameters<typeof alias>[0]), opacity: 30 });
    v.faint.setValueForMode(c.defaultModeId, faded(v.copy));
    const done = await api['modes.duplicateCollection']({ collectionId: c.id, name: '' });
    const made = f.world.variables.filter((x) => x.variableCollectionId === done.collectionId);
    expect(Object.values(made[2].valuesByMode)).toEqual([faded(made[1])]);
    await api['usage.scan']({ scope: 'file' });
    expect(await api['usage.merge']({ sets: [{ keep: v.ink.id, drop: [v.copy.id] }] })).toMatchObject({ merged: 1, references: 1, kept: [] });
    expect(v.faint.valuesByMode[c.defaultModeId]).toEqual(faded(v.ink));
    const gone = await api['bulk.apply']({ ids: [v.ink.id], action: { kind: 'delete', keepValues: true } });
    expect(gone.skipped).toEqual([{ name: 'faint', reason: 'Will be left pointing at nothing in Light, because its colour has its own opacity' }]);
  });
  it('copies values across collections by name and trades two modes', async () => {
    const a = f.collection('Theme', ['Light', 'Dark'], { bg: [WHITE, BLACK], only: [WHITE] });
    const b = f.collection('Brand', ['Base'], { bg: [rgb(1, 0, 0)] });
    const done = await api['modes.copyValues']({ from: { collection: a.c.id, mode: a.m.Dark }, to: { collection: b.c.id, mode: b.m.Base } });
    expect(done.copied).toBe(1);
    expect(b.v.bg.valuesByMode[b.m.Base]).toEqual(BLACK);
    const swapped = await api['modes.swap']({ collectionId: a.c.id, a: a.m.Light, b: a.m.Dark });
    expect(swapped).toMatchObject({ copied: 1, same: 1 });
    expect(a.v.bg.valuesByMode[a.m.Light]).toEqual(BLACK);
    expect(f.undo.count).toBe(2);
  });
  it('copies a collection into another without adding modes', async () => {
    const a = f.collection('Theme', ['Light', 'Dark'], { bg: [WHITE, BLACK], fg: [BLACK, WHITE] });
    a.v.fg.setValueForMode(a.m.Light, alias(a.v.bg));
    const b = f.collection('Brand', ['dark'], { bg: [rgb(1, 0, 0)] });
    const done = await api['modes.copyInto']({ from: a.c.id, to: b.c.id, skipExisting: true });
    expect(done).toMatchObject({ created: 1, updated: 0, kept: 1 });
    expect(b.c.modes).toHaveLength(1);
    const fg = f.world.variables.find((x) => x.name === 'fg' && x.variableCollectionId === b.c.id)!;
    expect(fg.valuesByMode[b.m.dark]).toEqual(WHITE);
  });
});

describe('bulk edit', () => {
  it('lets two variables trade names in one undo step', async () => {
    const { v } = f.collection('Theme', ['Light'], { x: [1], y: [2] });
    const done = await api['bulk.apply']({ ids: [v.x.id, v.y.id], action: { kind: 'rename', find: '^(x|y)$', replace: '$1$1', regex: true, matchCase: true, lastOnly: false, case: 'keep' } });
    expect(done.changed).toBe(2);
    expect([v.x.name, v.y.name]).toEqual(['xx', 'yy']);
    expect(f.undo.count).toBe(1);
  });
  it('writes staged cells and says which did not work', async () => {
    const { v, m } = f.collection('Theme', ['Light', 'Dark'], { gap: [8], pad: [8] });
    const done = await api['bulk.apply']({ ids: [], action: { kind: 'values', edits: [{ id: v.gap.id, mode: m.Dark, text: '8 * 1.5' }, { id: v.pad.id, mode: m.Light, text: '{gap}' }, { id: v.gap.id, mode: m.Light, text: '{pad}' }] } });
    expect(v.gap.valuesByMode[m.Dark]).toBe(12);
    expect(v.pad.valuesByMode[m.Light]).toEqual(alias(v.gap));
    // Each is fine alone, but together they would chase each other. Figma refuses the second, and that is reported.
    expect(done.skipped).toHaveLength(1);
    expect(done.skipped[0].reason).toContain('Figma did not accept it');
  });
  it('sets scopes, publishing and code syntax, and hands values on when it deletes', async () => {
    const { v, m } = f.collection('Theme', ['Light'], { ink: [BLACK], gap: [8] });
    const text = f.figma.variables.createVariable('text', f.world.collections[0], 'COLOR');
    text.setValueForMode(m.Light, alias(v.ink));
    await api['bulk.apply']({ ids: [v.ink.id, v.gap.id], action: { kind: 'scopes', scopes: ['TEXT_FILL', 'GAP'] } });
    expect([v.ink.scopes, v.gap.scopes]).toEqual([['TEXT_FILL'], ['GAP']]);
    await api['bulk.apply']({ ids: [v.ink.id], action: { kind: 'publish', hidden: true } });
    expect(v.ink.hiddenFromPublishing).toBe(true);
    await api['bulk.apply']({ ids: [v.ink.id], action: { kind: 'code', platform: 'WEB', pattern: 'var(--{kebab})' } });
    expect(v.ink.codeSyntax).toEqual({ WEB: 'var(--ink)' });
    const done = await api['bulk.apply']({ ids: [v.ink.id], action: { kind: 'delete', keepValues: true } });
    expect(done).toMatchObject({ deleted: 1, changed: 1 });
    expect(text.valuesByMode[m.Light]).toEqual(BLACK);
    expect(f.undo.count).toBe(4);
  });
});

describe('usage', () => {
  it('counts every way a variable can be used', async () => {
    const { v } = f.collection('Theme', ['Light'], { fill: [BLACK], stop: [WHITE], gap: [8], label: ['Buy'], size: [14], open: [true], spare: [WHITE], chained: [BLACK] });
    v.stop.name = 'gradient stop';
    const used = f.collection('Semantic', ['Light'], { bg: [alias(v.chained)] });
    const style = f.figma.createPaintStyle();
    Object.assign(style, { name: 'Brand', paints: [boundPaint(used.v.bg)] });
    f.page.add(
      f.node('FRAME', { fills: [boundPaint(v.fill)], strokes: [boundPaint(v.fill)], boundVariables: { itemSpacing: alias(v.gap) } }),
      f.node('RECTANGLE', { fills: [{ type: 'GRADIENT_LINEAR', gradientStops: [{ position: 0, color: WHITE, boundVariables: { color: alias(v.stop) } }] }] }),
      f.node('RECTANGLE', { fillStyleId: style.id }),
    );
    const text = f.node('TEXT', { boundVariables: { characters: alias(v.label) } });
    text.segments = [segment(0, 3, { boundVariables: { fontSize: alias(v.size) } }), segment(3, 6)];
    f.second.add(text, f.node('FRAME', { reactions: [{ actions: [{ type: 'CONDITIONAL', conditionalBlocks: [{ condition: { type: 'VARIABLE_ALIAS', value: alias(v.open) }, actions: [] }] }] }] }));

    const here = await api['usage.scan']({ scope: 'page' });
    expect(here).toMatchObject({ scope: 'page', pages: 1, allPages: 2, scanned: 3 });
    const all = await api['usage.scan']({ scope: 'file' });
    const total = (name: string) => all.items.find((i) => i.name === name)!.total;
    // Fill and stroke of one layer are one layer.
    expect(['fill', 'gradient stop', 'gap', 'label', 'size', 'open', 'spare', 'chained', 'bg', 'Brand'].map(total)).toEqual([1, 1, 1, 1, 1, 1, 0, 1, 1, 1]);
    const where = await api['usage.where']({ id: v.gap.id, limit: 10 });
    expect(where).toMatchObject({ total: 1, places: [{ name: 'FRAME', page: 'Page 1' }] });
    expect(await api['usage.focus']({ id: v.label.id })).toEqual({ selected: 1, elsewhere: 0 });
    expect(f.figma.currentPage).toBe(f.second);
  });
  it('sees a variable that only an instance property follows, and can swap it or let go of it', async () => {
    const { v } = f.collection('Theme', ['Light'], { on: [true], off: [false] });
    const badge = f.node('INSTANCE', { componentProperties: { 'Dot#1:2': { type: 'BOOLEAN', value: true, boundVariables: { value: alias(v.on) } } } });
    f.page.add(badge);
    const scan = await api['usage.scan']({ scope: 'file' });
    expect(['on', 'off'].map((name) => scan.items.find((i) => i.name === name)!.total)).toEqual([1, 0]);
    const swap = (from: string, to: string | null) => api['rebind.swap']({ scope: 'page', pairs: [{ from, to }], inInstances: true, definitions: false });
    expect((await swap(v.on.id, v.off.id)).changed).toBe(1);
    expect(badge.componentProperties['Dot#1:2'].boundVariables).toEqual({ value: alias(v.off) });
    await swap(v.off.id, null);
    expect(badge.componentProperties['Dot#1:2']).toEqual({ type: 'BOOLEAN', value: true });
  });
  it('will not delete after looking at one page only, and checks again before it does', async () => {
    const { v } = f.collection('Theme', ['Light'], { a: [BLACK], b: [WHITE] });
    await api['usage.scan']({ scope: 'page' });
    await expect(api['usage.remove']({ ids: [v.a.id] })).rejects.toThrow('Scan the whole file first');
    await api['usage.scan']({ scope: 'file' });
    f.second.add(f.node('FRAME', { fills: [boundPaint(v.b)] }));
    const done = await api['usage.remove']({ ids: [v.a.id, v.b.id] });
    expect(done).toEqual({ deleted: 1, kept: [{ name: 'b', reason: 'Is in use since the last scan' }] });
    expect(f.world.variables.map((x) => x.name)).toEqual(['b']);
    expect(f.undo.count).toBe(1);
  });
  it('merges copies: layers, instances, variables, styles and interactions all move to the one kept', async () => {
    const { v, m } = f.collection('Theme', ['Light'], { keep: [BLACK], copy: [BLACK] });
    const semantic = f.collection('Semantic', ['Light'], { bg: [alias(v.copy)] });
    const style = f.figma.createPaintStyle();
    Object.assign(style, { name: 'Ink', paints: [boundPaint(v.copy)] });
    const main = f.node('COMPONENT', { fills: [boundPaint(v.copy, 0.5)] });
    const follows = f.instance(main);
    const changed = f.instance(main);
    changed.own.fills = [boundPaint(v.copy)];
    const button = f.node('FRAME', { reactions: [{ actions: [{ type: 'SET_VARIABLE', variableId: v.copy.id }] }] });
    f.page.add(main, follows);
    f.second.add(changed, button);
    await api['usage.scan']({ scope: 'file' });
    const done = await api['usage.merge']({ sets: [{ keep: v.keep.id, drop: [v.copy.id] }] });
    expect(done).toMatchObject({ merged: 1, layers: 3, references: 2, kept: [] });
    expect(idIn(main.fills)).toBe(v.keep.id);
    // The instance followed its component, so it got no override of its own.
    expect(idIn(follows.fills)).toBe(v.keep.id);
    expect('fills' in follows.own).toBe(false);
    expect(idIn(changed.fills)).toBe(v.keep.id);
    expect(semantic.v.bg.valuesByMode[semantic.m.Light]).toEqual(alias(v.keep));
    expect(idIn(style.paints)).toBe(v.keep.id);
    expect(JSON.stringify(button.reactions)).toContain(v.keep.id);
    expect(f.world.variables.some((x) => x.name === 'copy')).toBe(false);
    expect(v.keep.valuesByMode[m.Light]).toEqual(BLACK);
    expect(f.undo.count).toBe(1);
  });
  it('keeps a copy that something still uses, and says why', async () => {
    const { v } = f.collection('Theme', ['Light'], { keep: [14], copy: [14] });
    const text = f.node('TEXT');
    text.hasMissingFont = true;
    text.segments = [segment(0, 3, { boundVariables: { fontSize: alias(v.copy) } })];
    f.page.add(text);
    await api['usage.scan']({ scope: 'file' });
    const done = await api['usage.merge']({ sets: [{ keep: v.keep.id, drop: [v.copy.id] }] });
    expect(done.merged).toBe(0);
    expect(done.kept).toEqual([{ name: 'copy', reason: '1 place still uses it: a missing font, a locked instance or a motion setting' }]);
    expect(f.world.variables).toHaveLength(2);
  });
  it('merges styles that look the same', async () => {
    const one = f.figma.createPaintStyle();
    const two = f.figma.createPaintStyle();
    Object.assign(one, { name: 'Ink', paints: [{ type: 'SOLID', color: BLACK }] });
    Object.assign(two, { name: 'Text/Ink', paints: [{ type: 'SOLID', color: BLACK, opacity: 1, visible: true }] });
    const box = f.node('RECTANGLE', { fillStyleId: two.id });
    f.page.add(box);
    const scan = await api['usage.scan']({ scope: 'file' });
    expect(scan.twins).toHaveLength(1);
    const done = await api['usage.merge']({ sets: [{ keep: one.id, drop: [two.id] }] });
    expect(done.merged).toBe(1);
    expect(box.fillStyleId).toBe(one.id);
    expect(f.styles().map((s) => s.name)).toEqual(['Ink']);
  });
  it('tells deleted variables from library ones', async () => {
    await start({ libraries: [{ key: 'L', name: 'Base', libraryName: 'Core', variables: [{ key: 'v1', name: 'blue', resolvedType: 'COLOR', value: BLACK }] }] });
    f.page.add(f.node('FRAME', { fills: [boundPaint(f.world.outside[0])] }), f.node('FRAME', { fills: [boundPaint({ id: 'VariableID:gone' })] }));
    const scan = await api['usage.scan']({ scope: 'file' });
    expect(scan.fromLibraries).toBe(1);
    expect(scan.missing).toEqual([{ id: 'VariableID:gone', kind: 'variable', layers: 1 }]);
  });
});

describe('rebind, swap', () => {
  it('swaps on layers and leaves instances to their component unless asked', async () => {
    const { v } = f.collection('Theme', ['Light'], { light: [WHITE], dark: [BLACK], gap: [8], wide: [16] });
    const main = f.node('COMPONENT', { fills: [boundPaint(v.light)] });
    const follows = f.instance(main);
    const changed = f.instance(main);
    changed.own.fills = [boundPaint(v.light)];
    const frame = f.node('FRAME', { strokes: [boundPaint(v.light)], boundVariables: { itemSpacing: alias(v.gap), paddingLeft: alias(v.gap) } });
    f.page.add(main, follows, changed, frame);
    const scan = await api['rebind.swapScan']({ scope: 'page' });
    expect(scan.rows.map((r) => [r.name, r.layers, r.inInstances, r.places])).toEqual([['light', 2, 2, { fill: 3, stroke: 1 }], ['gap', 1, 0, { gap: 1, padding: 1 }]]);
    const pairs = [{ from: v.light.id, to: v.dark.id }, { from: v.gap.id, to: v.wide.id }];
    const done = await api['rebind.swap']({ scope: 'page', pairs, inInstances: false, definitions: false });
    expect(done).toMatchObject({ layers: 2, changed: 4, inInstances: 1, failed: 0 });
    expect(idIn(follows.fills)).toBe(v.dark.id);
    expect(idIn(changed.fills)).toBe(v.light.id);
    expect(frame.boundVariables).toEqual({ itemSpacing: alias(v.wide), paddingLeft: alias(v.wide) });
    expect(f.undo.count).toBe(1);
    await api['rebind.swap']({ scope: 'page', pairs, inInstances: true, definitions: false });
    expect(idIn(changed.fills)).toBe(v.dark.id);
  });
  it('swaps two variables for each other without doing any layer twice', async () => {
    const { v } = f.collection('Theme', ['Light'], { a: [WHITE], b: [BLACK] });
    const main = f.node('COMPONENT', { fills: [boundPaint(v.a), boundPaint(v.b)] });
    const follows = f.instance(main);
    f.page.add(main, follows);
    await api['rebind.swap']({ scope: 'page', pairs: [{ from: v.a.id, to: v.b.id }, { from: v.b.id, to: v.a.id }], inInstances: true, definitions: false });
    expect([idIn(main.fills, 0), idIn(main.fills, 1)]).toEqual([v.b.id, v.a.id]);
    expect([idIn(follows.fills, 0), idIn(follows.fills, 1)]).toEqual([v.b.id, v.a.id]);
  });
  it('detaches to what the layer shows, mode and alpha included', async () => {
    const { c, v, m } = f.collection('Theme', ['Light', 'Dark'], { veil: [WHITE, rgb(1, 0, 0, 0.4)] });
    const box = f.node('FRAME', { explicitVariableModes: { [c.id]: m.Dark }, fills: [boundPaint(v.veil)] });
    f.page.add(box);
    await api['rebind.swap']({ scope: 'page', pairs: [{ from: v.veil.id, to: null }], inInstances: false, definitions: false });
    expect(box.fills).toEqual([{ type: 'SOLID', color: { r: 1, g: 0, b: 0 }, opacity: 0.4, boundVariables: {} }]);
  });
  it('brings in a library variable, and can move styles and variables along', async () => {
    await start({ libraries: [{ key: 'L', name: 'New', libraryName: 'Core 2', variables: [{ key: 'v1', name: 'blue', resolvedType: 'COLOR', value: BLACK }] }] });
    const { v } = f.collection('Old', ['Light'], { blue: [WHITE] });
    const semantic = f.collection('Semantic', ['Light'], { link: [alias(v.blue)] });
    f.page.add(f.node('FRAME', { fills: [boundPaint(v.blue)] }));
    const { sources } = await api['rebind.sources']();
    const lib = sources.find((s) => s.library === 'Core 2')!;
    expect(lib.targets).toBeNull();
    const [target] = await api['rebind.library']({ id: lib.id });
    const done = await api['rebind.swap']({ scope: 'page', pairs: [{ from: v.blue.id, to: target.id }], inInstances: false, definitions: true });
    expect(done).toMatchObject({ layers: 1, variables: 1 });
    expect(semantic.v.link.valuesByMode[semantic.m.Light]).toEqual(alias(f.world.outside[0]));
  });
  it('changes mixed text run by run and counts text it cannot', async () => {
    const { v } = f.collection('Theme', ['Light'], { a: [WHITE], b: [BLACK] });
    const text = f.node('TEXT');
    text.segments = [segment(0, 2, { fills: [boundPaint(v.a)] }), segment(2, 5, { fills: [{ type: 'SOLID', color: BLACK }] })];
    const lost = f.node('TEXT', { fills: [boundPaint(v.a)] });
    lost.hasMissingFont = true;
    f.page.add(text, lost);
    const done = await api['rebind.swap']({ scope: 'page', pairs: [{ from: v.a.id, to: v.b.id }], inInstances: false, definitions: false });
    expect(done).toMatchObject({ layers: 1, missingFonts: 1 });
    expect(idIn(text.segments[0].fills)).toBe(v.b.id);
    expect(idIn(text.segments[1].fills)).toBeUndefined();
  });
  it('swaps and lets go run by run in mixed text, and keeps a paragraph to itself', async () => {
    const { v } = f.collection('Theme', ['Light'], { ink: [BLACK], gap: [8], wide: [16], size: [14], big: [20] });
    const text = f.node('TEXT', { boundVariables: { fontSize: alias(v.size), paragraphSpacing: alias(v.gap) } });
    text.characters = 'One\nTwo\nSix';
    const ties = (paragraph: Parameters<typeof alias>[0], size: Parameters<typeof alias>[0]) => ({ boundVariables: { paragraphSpacing: alias(paragraph), fontSize: alias(size) } });
    text.segments = [segment(0, 2, { ...ties(v.gap, v.size), fills: [boundPaint(v.ink)] }), segment(2, 4, ties(v.gap, v.size)), segment(4, 8, ties(v.wide, v.big)), segment(8, 11, ties(v.gap, v.size))];
    f.page.add(text);
    const swap = (from: string, to: string | null) => api['rebind.swap']({ scope: 'page', pairs: [{ from, to }], inInstances: false, definitions: false });
    const read = (field: string) => (text.segments as Array<{ boundVariables: Record<string, unknown> }>).map((s) => (s.boundVariables[field] as { id: string } | undefined)?.id);
    await swap(v.gap.id, null);
    expect(read('paragraphSpacing')).toEqual([undefined, undefined, v.wide.id, undefined]);
    await swap(v.wide.id, v.gap.id);
    expect(read('paragraphSpacing')).toEqual([undefined, undefined, v.gap.id, undefined]);
    await swap(v.size.id, null);
    expect(read('fontSize')).toEqual([undefined, undefined, v.big.id, undefined]);
    expect((await swap(v.ink.id, null)).failed).toBe(0);
    expect(idIn(text.segments[0].fills)).toBeUndefined();
  });
  it('finishes an instance that followed its component only in part', async () => {
    const { v } = f.collection('Theme', ['Light'], { a: [8], b: [16] });
    const main = f.node('COMPONENT', { boundVariables: { paddingLeft: alias(v.a), paddingRight: alias(v.a) } });
    const copy = f.instance(main);
    // The left side follows the component. The right one was set on the instance itself.
    let right = alias(v.a);
    Object.defineProperty(copy, 'boundVariables', { get: () => ({ paddingLeft: main.boundVariables.paddingLeft, paddingRight: right }) });
    copy.setBoundVariable = (field, variable) => {
      if (field === 'paddingRight' && variable) right = alias(variable);
    };
    f.page.add(main, copy);
    await api['rebind.swap']({ scope: 'page', pairs: [{ from: v.a.id, to: v.b.id }], inInstances: true, definitions: false });
    expect(copy.boundVariables).toEqual({ paddingLeft: alias(v.b), paddingRight: alias(v.b) });
  });
  it('trades two variables on an instance without undoing what followed the component', async () => {
    const { v } = f.collection('Theme', ['Light'], { a: [BLACK], b: [WHITE] });
    const shadow = (x: Parameters<typeof alias>[0]) => ({ type: 'DROP_SHADOW', color: BLACK, radius: 4, boundVariables: { color: alias(x) } });
    const main = f.node('COMPONENT', { fills: [boundPaint(v.a)], effects: [shadow(v.a)] });
    const copy = f.instance(main);
    copy.own.fills = [boundPaint(v.b)];
    f.page.add(main, copy);
    const pairs = [{ from: v.a.id, to: v.b.id }, { from: v.b.id, to: v.a.id }];
    await api['rebind.swap']({ scope: 'page', pairs, inInstances: true, definitions: false });
    expect([main.fills, main.effects, copy.fills, copy.effects].map((x) => idIn(x))).toEqual([v.b.id, v.b.id, v.a.id, v.b.id]);
  });
  it('keeps the paragraph indent tied when only the paragraph spacing is swapped', async () => {
    const { v } = f.collection('Theme', ['Light'], { gap: [8], wide: [16], indent: [4] });
    const both = { paragraphSpacing: alias(v.gap), paragraphIndent: alias(v.indent) };
    const text = f.node('TEXT', { boundVariables: { ...both } });
    text.characters = 'One\nTwo';
    text.segments = [segment(0, 4, { boundVariables: { ...both } }), segment(4, 7, { boundVariables: { ...both }, fills: [{ type: 'SOLID', color: BLACK }] })];
    f.page.add(text);
    await api['rebind.swap']({ scope: 'page', pairs: [{ from: v.gap.id, to: v.wide.id }], inInstances: false, definitions: false });
    const after = { paragraphSpacing: alias(v.wide), paragraphIndent: alias(v.indent) };
    expect(text.segments.map((s) => s.boundVariables)).toEqual([after, after]);
    // Now every paragraph has a tie of its own, and letting go reaches each of them.
    const off = [v.wide, v.indent].map((x) => ({ from: x.id, to: null }));
    await api['rebind.swap']({ scope: 'page', pairs: off, inInstances: false, definitions: false });
    expect(text.segments.map((s) => s.boundVariables)).toEqual([{}, {}]);
  });
  it('binds a raw colour only when its opacity is the variable\'s too', async () => {
    const { v } = f.collection('Theme', ['Light'], { red: [rgb(1, 0, 0)], veil: [rgb(1, 0, 0, 0.4)] });
    const raw = (opacity: number) => f.node('RECTANGLE', { fills: [{ type: 'SOLID', color: { r: 1, g: 0, b: 0 }, opacity }] });
    const [solid, half, veil] = [raw(1), raw(0.5), raw(0.4)];
    f.page.add(solid, half, veil);
    const scan = await api['rebind.scan']({ scope: 'page', tolerance: 0, collectionId: null });
    expect(scan.faded).toBe(1);
    expect((await api['rebind.bind']({ keys: scan.colors.map((r) => r.key) })).paints).toBe(2);
    expect([solid, half, veil].map((n) => idIn(n.fills))).toEqual([v.red.id, undefined, v.veil.id]);
    expect((veil.fills as Array<{ opacity: number }>)[0].opacity).toBe(0.4);
  });
  it('asks for a selection when that is the scope', async () => {
    await expect(api['rebind.swapScan']({ scope: 'selection' })).rejects.toThrow('Select the layers to scan');
  });
});

describe('styles from scales and tokens', () => {
  const step = { name: 'blue/500', value: { kind: 'color' as const, color: rgb(0, 0, 1) }, hint: 'color' };
  const paint = { kind: 'paint' as const, name: 'blue/500', description: '', paint: { type: 'solid' as const, color: rgb(0, 0, 1), bind: { collection: 'Scales', name: 'blue/500' } } };
  it('creates bound styles, then updates the same ones', async () => {
    const run = () => api['scales.create']({ collection: { name: 'Scales' }, variables: [step], styles: [paint] });
    expect((await run()).styles).toMatchObject({ created: 1, updated: 0, bound: 1 });
    expect((await run()).styles).toMatchObject({ created: 0, updated: 1 });
    expect(f.styles()).toHaveLength(1);
    expect(idIn(f.styles()[0].paints)).toBe(f.world.variables[0].id);
    expect(f.undo.count).toBe(2);
  });
  it('keeps a see-through colour see-through when its style is written a second time', async () => {
    const veil = { name: 'veil', value: { kind: 'color' as const, color: rgb(0, 0, 1, 0.25) }, hint: 'color' };
    const style = { kind: 'paint' as const, name: 'veil', description: '', paint: { type: 'solid' as const, color: rgb(0, 0, 1, 0.25), bind: { collection: 'Scales', name: 'veil' } } };
    for (let i = 0; i < 2; i++) {
      await api['scales.create']({ collection: { name: 'Scales' }, variables: [veil], styles: [style] });
      expect((f.styles()[0].paints as Array<{ opacity: number }>)[0].opacity).toBe(0.25);
    }
  });
  it('writes text and effect styles, and names the font it does not have', async () => {
    const text = { kind: 'text' as const, name: 'Body', description: '', family: 'geist', style: '', weight: 600, size: 14, lineHeight: { unit: 'PERCENT' as const, value: 150 }, letterSpacing: { unit: 'PIXELS' as const, value: 0 }, bind: {} };
    const shadow = { kind: 'effect' as const, name: 'md', description: '', shadows: [{ inner: false, x: 0, y: 2, blur: 4, spread: 0, color: rgb(0, 0, 0, 0.2), bind: {} }] };
    const done = await api['scales.create']({ collection: { name: '' }, variables: [], styles: [text, { ...text, name: 'Lost', family: 'Nowhere Sans' }, shadow] });
    expect(done.styles).toMatchObject({ created: 2, skipped: [{ name: 'Lost', reason: 'Uses the font Nowhere Sans, which is not installed' }] });
    expect(f.styles()[0]).toMatchObject({ fontName: { family: 'Geist', style: 'SemiBold' }, fontSize: 14, lineHeight: { unit: 'PERCENT', value: 150 } });
    expect(f.styles()[1].effects).toEqual([{ type: 'DROP_SHADOW', color: rgb(0, 0, 0, 0.2), offset: { x: 0, y: 2 }, radius: 4, spread: 0, visible: true, blendMode: 'NORMAL' }]);
  });
  it('imports formulas as values, references as aliases and composites as styles in one step', async () => {
    const { parseTokens, arrange } = await import('../lib/parse');
    const file = parseTokens(
      JSON.stringify({
        size: { base: { value: '8', type: 'sizing' }, lg: { value: '{size.base} * 2', type: 'fontSizes' }, same: { value: '{size.base}', type: 'sizing' } },
        type: { title: { type: 'typography', value: { fontFamily: 'Inter', fontWeight: 'Bold', fontSize: '{size.lg}' } } },
      }),
    );
    const { groups, styles } = arrange(file, { layout: 'name', collection: { name: 'Tokens' }, cssSplit: 'every' });
    const done = await api['import.apply']({ groups, styles, extras: file.extras });
    expect(done).toMatchObject({ created: 3, aliases: 1, styles: { created: 1, bound: 1 }, skipped: [] });
    const value = (name: string) => Object.values(f.world.variables.find((v) => v.name === name)!.valuesByMode)[0];
    expect(value('size/lg')).toBe(16);
    expect(value('size/same')).toEqual(alias(f.world.variables[0]));
    expect(f.styles()[0]).toMatchObject({ name: 'type/title', fontName: { family: 'Inter', style: 'Bold' }, fontSize: 16, boundVariables: { fontSize: alias(f.world.variables.find((v) => v.name === 'size/lg')!) } });
    expect(f.undo.count).toBe(1);
  });
});

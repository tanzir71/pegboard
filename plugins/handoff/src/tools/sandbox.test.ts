// Runs the sandbox handlers against a small fake of the Figma API. This checks what they build, remember, skip and
// clean up (layer tree, plugin data, component values, undo steps), not how Figma renders it.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Api } from '../handlers';
import { rowKey } from '../lib/notes';
import { eachNode } from '../lib/snapshot';
import { FakeNode, installFakeFigma, solid, type Fake } from '../testing/fakeFigma';

let fake: Fake;
let handlers: Api;
beforeEach(async () => {
  fake = installFakeFigma();
  vi.resetModules();
  handlers = (await import('../handlers')).handlers;
});

const WHITE = { r: 1, g: 1, b: 1 };
const INK = { r: 0, g: 0, b: 0 };
const SHOW = { markers: true, list: true, native: false };
const names = (node: FakeNode) => node.children.map((c) => c.name);
const words = (node: FakeNode) => node.descendants().filter((n) => n.type === 'TEXT').map((n) => n.characters);

/** A button set: two sizes and two states, "Large, Hover" missing. A switch, a text and a light and dark colour. */
function buttonSet(): FakeNode {
  const surface = fake.variable('surface', 'Theme', { Light: WHITE, Dark: INK });
  const set = fake.add('COMPONENT_SET', 'Button', 100, 100, 300, 200);
  for (const [i, name] of ['Size=Small, State=Default', 'Size=Large, State=Default', 'Size=Small, State=Hover'].entries()) {
    const variant = fake.add('COMPONENT', name, 20, 20 + i * 60, i === 1 ? 120 : 80, i === 1 ? 48 : 32, set);
    variant.fills = [solid(1, 1, 1, surface)];
    const label = fake.text('Save', 12, 8, variant);
    label.componentPropertyReferences = { characters: 'Label#1:1' };
    const icon = fake.add('RECTANGLE', 'Icon', 60, 8, 16, 16, variant);
    icon.fills = [solid(0, 0, 0)];
    icon.componentPropertyReferences = { visible: 'Icon#1:2' };
  }
  set.componentPropertyDefinitions = {
    Size: { type: 'VARIANT', defaultValue: 'Small', variantOptions: ['Small', 'Large'] },
    State: { type: 'VARIANT', defaultValue: 'Default', variantOptions: ['Default', 'Hover'] },
    'Label#1:1': { type: 'TEXT', defaultValue: 'Save' },
    'Icon#1:2': { type: 'BOOLEAN', defaultValue: true },
  };
  return set;
}

describe('the snapshot', () => {
  it('reads which way a line runs and on which side of it the stroke lies', async () => {
    const frame = fake.add('FRAME', 'Rules', 0, 0, 200, 100);
    for (const rotation of [0, 90, -90, 180, 45]) {
      const line = fake.add('LINE', `Rule ${rotation}`, 50, 60, 30, 1, frame);
      line.strokes = [solid(0, 0, 0)];
      line.rotation = rotation;
    }
    fake.page.selection = [frame];
    const { layers } = await handlers['inspect.read']();
    const seen = layers[0].node.children.map((n) => [n.kind, n.line, n.x, n.y, n.width, n.height, n.rotation]);
    expect(seen).toEqual([
      ['line', { upright: false, before: true }, 50, 60, 30, 1, 0],
      ['line', { upright: true, before: true }, 50, 30, 0, 30, 0],
      ['line', { upright: true, before: false }, 50, 60, 0, 30, 0],
      ['line', { upright: false, before: false }, 20, 60, 30, 1, 0],
      ['vector', undefined, 50, 60, 30, 1, 45],
    ]);
  });
  it('counts the lines that fit when a box of a fixed height cuts its text off', async () => {
    const text = fake.text('A long sentence that does not fit', 0, 0);
    text.resize(120, 40);
    Object.assign(text, { textAutoResize: 'TRUNCATE', textTruncation: 'ENDING', lineHeight: { unit: 'PIXELS', value: 20 } });
    fake.page.selection = [text];
    expect((await handlers['inspect.read']()).layers[0].node.text).toMatchObject({ truncate: true, maxLines: 2 });
    text.maxLines = 3;
    expect((await handlers['inspect.read']()).layers[0].node.text).toMatchObject({ maxLines: 3 });
  });
  it('gives a straight path the size of its stroke, so its picture shows', async () => {
    const path = fake.add('VECTOR', 'Rule', 10, 10, 60, 1, fake.add('FRAME', 'Card', 100, 100, 200, 100));
    Object.defineProperty(path, 'absoluteBoundingBox', { value: { x: 110, y: 110, width: 60, height: 0 } });
    Object.defineProperty(path, 'absoluteRenderBounds', { value: { x: 110, y: 109, width: 60, height: 2 } });
    fake.page.selection = [path.parent!];
    expect((await handlers['inspect.read']()).layers[0].node.children[0].art).toEqual({ x: 10, y: 9, width: 60, height: 2 });
  });
  it('keeps the first look of a mixed text and says what was mixed', async () => {
    const mixed = (globalThis as unknown as { figma: { mixed: symbol } }).figma.mixed;
    const text = fake.text('Bold rest', 0, 0);
    text.fontName = mixed;
    text.fontSize = mixed;
    text.fills = mixed;
    text.first = { fontName: { family: 'Inter', style: 'Bold' }, fontSize: 20, fills: [solid(1, 0, 0)] };
    const base = { fontWeight: 400, lineHeight: { unit: 'AUTO' }, letterSpacing: { unit: 'PERCENT', value: 0 }, textCase: 'ORIGINAL', textDecoration: 'NONE', hyperlink: null, listOptions: { type: 'NONE' } };
    text.segments = [
      { ...base, characters: 'Bold ', fontName: { family: 'Inter', style: 'Bold' }, fontWeight: 700, fontSize: 20, fills: [solid(1, 0, 0)] },
      { ...base, characters: 'rest', fontName: { family: 'Inter', style: 'Regular' }, fontSize: 14, fills: [solid(0, 0, 0)] },
    ];
    fake.page.selection = [text];
    const { layers } = await handlers['inspect.read']();
    expect(layers[0].node.mixed).toEqual(['fill', 'font', 'font size']);
    expect(layers[0].node.text).toMatchObject({ fontStyle: 'Bold', fontSize: 20 });
    expect(layers[0].node.text?.runs?.map((r) => [r.characters, r.fontWeight, r.fontSize])).toEqual([['Bold ', 700, 20], ['rest', 400, 14]]);
  });
  it('reads component values and what they control', async () => {
    const instance = buttonSet().children[0].createInstance();
    fake.page.selection = [instance];
    const { layers } = await handlers['inspect.read']();
    expect(layers[0].node.instance).toMatchObject({ name: 'Button', props: [{ name: 'Size', type: 'variant', value: 'Small' }, { name: 'State', type: 'variant', value: 'Default' }, { name: 'Label', type: 'text', value: 'Save' }, { name: 'Icon', type: 'boolean', value: true }] });
    expect(layers[0].node.children.map((c) => c.refs)).toEqual([{ text: 'Label' }, { visible: 'Icon' }]);
  });
  it('lists the visible siblings of a single layer', async () => {
    const frame = fake.add('FRAME', 'Card', 50, 50, 300, 200);
    const a = fake.add('RECTANGLE', 'A', 10, 10, 50, 50, frame);
    fake.add('RECTANGLE', 'B', 80, 10, 50, 50, frame);
    fake.add('RECTANGLE', 'Hidden', 80, 80, 50, 50, frame).visible = false;
    fake.page.selection = [a];
    const one = await handlers['inspect.read']();
    expect(one.layers[0].siblings).toEqual([{ id: frame.children[1].id, name: 'B', x: 130, y: 60, width: 50, height: 50 }]);
    expect(one.layers[0].parent?.name).toBe('Card');
    fake.page.selection = [frame];
    expect((await handlers['inspect.read']()).layers[0].siblings).toEqual([]);
  });
});

describe('specs', () => {
  const sections = ['anatomy', 'properties', 'states', 'styles', 'layout'] as const;
  const params = { sections: sections.slice(), colour: '#0D7FE8', both: false };

  it('describes a set from any of its instances, with a picture per value', async () => {
    const set = buttonSet();
    fake.page.selection = [set.children[1].createInstance()];
    const { doc, hasSheet } = await handlers['specs.read']();
    expect(hasSheet).toBe(false);
    expect(doc).toMatchObject({ name: 'Button', type: 'COMPONENT_SET', variants: 3 });
    expect(doc?.properties.map((p) => [p.name, p.type, p.value])).toEqual([['Size', 'variant', 'Small'], ['State', 'variant', 'Default'], ['Label', 'text', 'Save'], ['Icon', 'boolean', 'On']]);
    expect(doc?.properties[0].options.map((o) => o.picture?.id)).toEqual([set.children[0].id, set.children[1].id]);
    expect(doc?.properties[3].options[1].picture).toMatchObject({ props: { 'Icon#1:2': false } });
    expect(doc?.properties[3].options[1].picture?.drawing.children.map((c) => c.name)).toEqual(['Save']);
    expect(doc?.variables.map((v) => [v.name, v.modes.map((m) => m.name)])).toEqual([['surface', ['Light', 'Dark']]]);
  });

  it('builds one sheet of real copies beside the set, in one undo step', async () => {
    const set = buttonSet();
    fake.page.selection = [set];
    const result = await handlers['specs.sheet'](params);
    expect(result).toMatchObject({ name: 'Button', sheets: 1, replaced: false });
    expect(fake.undoSteps).toBe(1);
    expect(names(fake.page)).toEqual(['Button', 'Button specs']);
    const sheet = fake.page.children[1];
    expect([sheet.x, sheet.y]).toEqual([480, 100]);
    expect(sheet.descendants().some((n) => n.type === 'INSTANCE' && n.values['Icon#1:2'].value === false)).toBe(true);
    expect(words(sheet)).toContain('Hover');
  });

  it('replaces its own sheet where the person moved it, and removes it on request', async () => {
    const set = buttonSet();
    fake.page.selection = [set];
    await handlers['specs.sheet'](params);
    const first = fake.page.children[1];
    first.x = 900;
    first.y = -40;
    // The sheet itself can be selected as well: it stands for its component.
    fake.page.selection = [first];
    expect((await handlers['specs.read']()).hasSheet).toBe(true);
    expect((await handlers['specs.sheet']({ ...params, both: true })).sheets).toBe(2);
    expect(first.removed).toBe(true);
    expect(names(fake.page)).toEqual(['Button', 'Button specs, light', 'Button specs, dark']);
    expect([fake.page.children[1].x, fake.page.children[1].y, fake.page.children[2].y]).toEqual([900, -40, -40]);
    expect(fake.page.children[2].modes).toEqual({ 'c:Theme': 'c:Theme:1' });
    expect(await handlers['specs.sheetRemove']()).toEqual({ removed: 2 });
    expect(names(fake.page)).toEqual(['Button']);
  });

  it('leaves nothing behind when a font is missing', async () => {
    fake.page.selection = [buttonSet()];
    for (const style of ['Regular', 'Medium', 'Semi Bold', 'Bold']) fake.missingFonts.push(`Inter ${style}`, `Roboto ${style}`, `Arial ${style}`);
    await expect(handlers['specs.sheet'](params)).rejects.toThrow('Could not load Inter');
    expect(names(fake.page)).toEqual(['Button']);
    expect(fake.undoSteps).toBe(0);
  });

  it('writes up a plain frame without properties', async () => {
    const frame = fake.add('FRAME', 'Card', 0, 0, 200, 100);
    fake.text('Title', 10, 10, frame);
    frame.setPluginData('notes', 'x');
    fake.page.selection = [frame];
    expect((await handlers['specs.read']()).doc).toMatchObject({ type: 'FRAME', properties: [], variants: 0 });
    await handlers['specs.sheet'](params);
    const copies = fake.page.children[1].descendants().filter((n) => n.name === 'Card' && n.type === 'FRAME');
    expect(copies.length).toBeGreaterThan(0);
    // A picture of the frame must not answer for its notes and links.
    expect(copies[0].getPluginDataKeys()).toEqual([]);
  });

  it('says what to select', async () => {
    fake.page.selection = [fake.text('Hi', 0, 0)];
    expect((await handlers['specs.read']()).reason).toContain('Select a component');
    await expect(handlers['specs.sheet'](params)).rejects.toThrow('Select a component');
  });
});

describe('variants', () => {
  const look = { padding: 8, labelSize: 12, theme: 'light' as const };

  it('reads switches, texts and modes beside the variants', async () => {
    fake.page.selection = [buttonSet().children[0]];
    const { set } = await handlers['variants.read']();
    expect(set?.props.map((p) => [p.name, p.kind, p.values])).toEqual([
      ['Size', undefined, ['Small', 'Large']],
      ['State', undefined, ['Default', 'Hover']],
      ['Label', 'text', ['Save']],
      ['Icon', 'boolean', ['On', 'Off']],
      ['Theme mode', 'mode', ['Light', 'Dark']],
    ]);
  });

  it('finds the modes behind a gradient too', async () => {
    const accent = fake.variable('accent', 'Brand', { Day: WHITE, Night: INK });
    const tag = fake.add('COMPONENT', 'Tag', 0, 0, 40, 20);
    tag.fills = [{ type: 'GRADIENT_LINEAR', gradientStops: [{ position: 0, color: { ...WHITE, a: 1 }, boundVariables: { color: { type: 'VARIABLE_ALIAS', id: accent } } }] }];
    fake.page.selection = [tag];
    expect((await handlers['variants.read']()).set?.props.map((p) => [p.name, p.values])).toEqual([['Brand mode', ['Day', 'Night']]]);
  });

  it('builds the plain sheet from the parameters it always took', async () => {
    fake.page.selection = [buttonSet()];
    const result = await handlers['variants.build']({ columns: 'Size', rows: 'State', ...look });
    expect(result).toMatchObject({ filled: 3, empty: 1, tables: 1, replaced: false, refused: 0 });
    expect(words(fake.page.children[1])).toContain('none');
    expect(fake.undoSteps).toBe(1);
  });

  it('sets texts, switches and modes on the copies, and keeps the setup for next time', async () => {
    const set = buttonSet();
    fake.page.selection = [set];
    const result = await handlers['variants.build']({ columns: 'Theme mode', rows: 'Label', groups: ['Icon'], texts: { Label: ['Save', 'A longer label'] }, gap: 4, labels: 'name', ...look });
    expect(result).toMatchObject({ filled: 8, empty: 0, tables: 2, refused: 0 });
    const copies = fake.page.children[1].descendants().filter((n) => n.type === 'INSTANCE');
    expect(copies.map((c) => [c.values['Icon#1:2'].value, c.values['Label#1:1'].value, c.modes['c:Theme']]).slice(0, 4)).toEqual([[true, 'Save', 'c:Theme:0'], [true, 'Save', 'c:Theme:1'], [true, 'A longer label', 'c:Theme:0'], [true, 'A longer label', 'c:Theme:1']]);
    expect(copies[7].values['Icon#1:2'].value).toBe(false);
    expect(words(fake.page.children[1])).toContain('Theme mode: Dark');
    // Nothing made for measuring is left on the page.
    expect(names(fake.page)).toEqual(['Button', 'Button variants']);
    expect((await handlers['variants.read']()).setup).toEqual({ columns: 'Theme mode', rows: 'Label', groups: ['Icon'], texts: { Label: ['Save', 'A longer label'] } });
  });

  it('tells two exposed instances of the same name apart', async () => {
    const button = buttonSet().children[0];
    const bar = fake.add('COMPONENT', 'Bar', 0, 400, 200, 40);
    for (const word of ['Yes', 'No']) {
      const copy = button.createInstance();
      copy.name = 'Action';
      copy.setProperties({ 'Label#1:1': word });
      bar.appendChild(copy);
      copy.isExposedInstance = true;
    }
    fake.page.selection = [bar];
    const { set } = await handlers['variants.read']();
    expect(set?.props.filter((p) => p.name.endsWith(': Label')).map((p) => [p.name, p.initial])).toEqual([['Action: Label', 'Yes'], ['Action 2: Label', 'No']]);
    await handlers['variants.build']({ columns: 'Action 2: Label', rows: null, groups: [], texts: { 'Action 2: Label': ['No', 'Later'] }, ...look });
    const sheet = fake.page.children[fake.page.children.length - 1];
    const labels = sheet.descendants().filter((n) => n.type === 'INSTANCE' && n.name === 'Action').map((n) => n.values['Label#1:1'].value);
    expect(labels).toEqual(['Yes', 'No', 'Yes', 'Later']);
  });

  it('updates in place, also inside a section', async () => {
    fake.page.selection = [buttonSet()];
    await handlers['variants.build']({ columns: 'Size', rows: 'State', ...look });
    const section = fake.add('SECTION', 'Docs', 1000, 0, 800, 800);
    section.appendChild(fake.page.children[1]);
    section.children[0].x = 24;
    const result = await handlers['variants.build']({ columns: 'State', rows: null, ...look });
    expect(result.replaced).toBe(true);
    expect(names(section)).toEqual(['Button variants']);
    expect(section.children[0].x).toBe(24);
  });

  it('counts values a copy would not take', async () => {
    const set = buttonSet();
    const original = FakeNode.prototype.setProperties;
    FakeNode.prototype.setProperties = () => {
      throw new Error('locked');
    };
    fake.page.selection = [set];
    const result = await handlers['variants.build']({ columns: 'Icon', rows: null, groups: [], ...look });
    FakeNode.prototype.setProperties = original;
    expect(result.refused).toBe(2);
  });

  it('makes a missing variant as a copy of the closest one, under the others', async () => {
    const set = buttonSet();
    fake.page.selection = [set];
    expect(await handlers['variants.generate']({ names: ['Size=Large, State=Hover'] })).toEqual({ made: 1, left: 0 });
    const made = set.children[3];
    expect([made.name, made.width, made.height]).toEqual(['Size=Large, State=Hover', 120, 48]);
    expect(made.y).toBeGreaterThanOrEqual(140 + 32);
    expect(set.height).toBeGreaterThanOrEqual(made.y + made.height);
    expect(fake.undoSteps).toBe(1);
    await expect(handlers['variants.generate']({ names: ['Size=Large, State=Hover'] })).rejects.toThrow('exist already');
  });

  it('takes a single component by its properties', async () => {
    const tag = fake.add('COMPONENT', 'Tag', 0, 0, 40, 20);
    fake.page.selection = [tag];
    expect((await handlers['variants.read']()).kind).toBe('unsupported');
    tag.componentPropertyDefinitions = { 'Dot#2:1': { type: 'BOOLEAN', defaultValue: false } };
    expect(await handlers['variants.build']({ columns: 'Dot', rows: null, groups: [], ...look })).toMatchObject({ filled: 2 });
  });
});

describe('notes', () => {
  function screen(): { frame: FakeNode; button: FakeNode; title: FakeNode } {
    const frame = fake.add('FRAME', 'Home', 200, 100, 390, 800);
    const title = fake.text('Welcome', 24, 40, frame);
    const button = fake.add('RECTANGLE', 'Button', 24, 700, 342, 48, frame);
    return { frame, title, button };
  }
  const add = (node: FakeNode, text: string, over = {}) => handlers['notes.save']({ nodeId: node.id, id: null, kind: 'development', text, done: false, show: SHOW, ...over });

  it('keeps a note on its layer and draws a marker and a list', async () => {
    const { frame, button } = screen();
    fake.page.selection = [button];
    expect(await add(button, '  Opens the cart  ')).toEqual({ number: 1 });
    expect(JSON.parse(button.getPluginData('notes'))).toMatchObject([{ kind: 'development', text: 'Opens the cart', done: false, order: 1 }]);
    expect(names(fake.page)).toEqual(['Home', 'Note markers', 'Home notes']);
    const [, markers, list] = fake.page.children;
    expect(markers.type).toBe('GROUP');
    const box = markers.children[0].absoluteBoundingBox as { x: number; y: number };
    // Mostly outside the top left corner of the button, which is at 224, 800 on the page.
    expect(box.x).toBeLessThan(224);
    expect(Math.abs(box.y - 800)).toBeLessThan(24);
    expect([list.x, list.y]).toEqual([frame.x + 390 + 80, frame.y]);
    expect(words(list)).toContain('Opens the cart');
    expect(fake.undoSteps).toBe(1);
  });

  it('numbers, reorders, edits and deletes', async () => {
    const { frame, button, title } = screen();
    await add(title, 'First');
    await add(button, 'Second');
    await add(button, 'Third');
    fake.page.selection = [frame];
    const texts = async () => (await handlers['notes.read']()).rows.map((r) => `${r.number} ${r.text}`);
    expect(await texts()).toEqual(['1 First', '2 Second', '3 Third']);
    const listed = (await handlers['notes.read']()).rows;
    const ids = listed.map((r) => r.id);
    const keys = listed.map(rowKey);
    await handlers['notes.order']({ frameId: frame.id, keys: [keys[2], keys[0], keys[1]], show: SHOW });
    expect(await texts()).toEqual(['1 Third', '2 First', '3 Second']);
    await handlers['notes.save']({ nodeId: title.id, id: ids[0], kind: 'question', text: 'Changed', done: true, show: SHOW });
    expect(await handlers['notes.remove']({ nodeId: button.id, id: ids[2], show: SHOW })).toEqual({ removed: true });
    expect(await texts()).toEqual(['1 Changed', '2 Second']);
    expect(names(fake.page)).toEqual(['Home', 'Note markers', 'Home notes']);
    expect(fake.undoSteps).toBe(6);
  });

  it('says when a layer moved after the markers were drawn, and puts them right', async () => {
    const { frame, button } = screen();
    await add(button, 'Here');
    fake.page.selection = [button];
    expect(await handlers['notes.read']()).toMatchObject({ drawn: true, stale: false, target: { name: 'Button' } });
    button.y = 600;
    expect((await handlers['notes.read']()).stale).toBe(true);
    fake.page.children[2].x = 1500;
    await handlers['notes.show']({ frameId: frame.id, show: SHOW });
    // Moving the frame leaves its markers behind.
    frame.x += 40;
    expect((await handlers['notes.read']()).stale).toBe(true);
    fake.page.children[1].x += 40;
    expect((await handlers['notes.read']()).stale).toBe(false);
    expect((await handlers['notes.read']()).stale).toBe(false);
    expect(fake.page.children[2].x).toBe(1500);
    await handlers['notes.show']({ frameId: frame.id, show: { markers: false, list: false, native: false } });
    expect(names(fake.page)).toEqual(['Home']);
    expect((await handlers['notes.read']()).rows).toHaveLength(1);
  });

  it('reads the frame from a selected marker, and the page from no selection', async () => {
    const { button } = screen();
    await add(button, 'Here');
    fake.page.selection = [fake.page.children[1].children[0]];
    expect((await handlers['notes.read']()).frame?.name).toBe('Home');
    fake.page.selection = [];
    expect(await handlers['notes.read']()).toMatchObject({ frame: null, target: null, rows: [{ frame: 'Home', layer: 'Button', number: 1 }] });
  });

  it('keeps the notes of a component out of its instances, and those of an instance out of the component', async () => {
    const card = fake.add('COMPONENT', 'Card', 0, 0, 200, 100);
    const words = fake.text('Title', 10, 10, card);
    await add(card, 'On the component', { show: { ...SHOW, markers: false, list: false } });
    await add(words, 'On its title', { show: { ...SHOW, markers: false, list: false } });
    const frame = fake.add('FRAME', 'Home', 400, 0, 390, 800);
    const copy = card.createInstance();
    frame.appendChild(copy);
    expect(copy.getPluginData('notes')).toContain('On the component');
    fake.page.selection = [];
    const rows = async () => (await handlers['notes.read']()).rows.map((r) => `${r.frame} ${r.layer}: ${r.text}`);
    expect(await rows()).toEqual(['Card Card: On the component', 'Card Title: On its title']);
    await add(copy.children[0], 'Only here', { show: { ...SHOW, markers: false, list: false } });
    expect(await rows()).toEqual(['Card Card: On the component', 'Card Title: On its title', 'Home Title: Only here']);
    expect(JSON.parse(words.getPluginData('notes'))).toHaveLength(1);
  });

  it('orders the notes of a copied layer apart from the original', async () => {
    const { frame, button } = screen();
    await add(button, 'Same words');
    frame.appendChild(button.clone());
    fake.page.selection = [frame];
    const before = (await handlers['notes.read']()).rows;
    expect(before.map((r) => r.id)).toEqual([before[0].id, before[0].id]);
    await handlers['notes.order']({ frameId: frame.id, keys: before.map(rowKey).reverse(), show: SHOW });
    expect((await handlers['notes.read']()).rows.map((r) => r.nodeId)).toEqual([before[1].nodeId, before[0].nodeId]);
  });

  it('leaves the markers of the original alone when a copy of the frame is changed', async () => {
    const { frame, button } = screen();
    await add(button, 'Here');
    const copy = frame.clone();
    copy.x = 2000;
    await handlers['notes.show']({ frameId: copy.id, show: SHOW });
    expect(names(fake.page)).toEqual(['Home', 'Note markers', 'Home notes', 'Home', 'Note markers', 'Home notes']);
  });

  it("writes Figma's own annotations beside the ones already there, and takes only its own away", async () => {
    const { frame, button } = screen();
    button.annotations = [{ label: 'From a colleague', labelMarkdown: 'From a colleague' }];
    await add(button, 'Mine', { show: { ...SHOW, native: true } });
    expect(button.annotations).toEqual([{ labelMarkdown: 'From a colleague' }, { label: 'Mine', categoryId: 'cat-dev' }]);
    await add(button, 'Who?', { kind: 'question', show: { ...SHOW, native: true } });
    expect(fake.categories[1]).toMatchObject({ label: 'Question', color: 'pink' });
    expect((button.annotations as unknown[]).length).toBe(3);
    await handlers['notes.show']({ frameId: frame.id, show: SHOW });
    expect(button.annotations).toEqual([{ labelMarkdown: 'From a colleague' }]);
  });

  it('says so when Figma does not let a layer be written to', async () => {
    const { button } = screen();
    button.locked = true;
    await expect(add(button, 'No')).rejects.toThrow('does not let a plugin keep a note');
    await expect(add(button, '   ')).rejects.toThrow('Write the note first');
    expect(fake.undoSteps).toBe(0);
  });
});

describe('email', () => {
  it('starts a new email, then adds after the selected section', async () => {
    expect(await handlers['email.insert']({ blocks: ['header', 'text'], accent: '#0B7A75' })).toMatchObject({ created: true, added: 2 });
    const frame = fake.page.children[0];
    expect([frame.width, frame.layoutMode, frame.children.length]).toEqual([600, 'VERTICAL', 2]);
    const [header, text] = frame.children;
    fake.page.selection = [header.children[0]];
    expect(await handlers['email.insert']({ blocks: ['button'], accent: '#0B7A75' })).toMatchObject({ created: false, added: 1 });
    expect(frame.children[0]).toBe(header);
    expect(frame.children[2]).toBe(text);
    expect(frame.children[1].layoutSizingHorizontal).toBe('FILL');
    expect(fake.page.children).toHaveLength(1);
    expect(fake.undoSteps).toBe(2);
    await expect(handlers['email.insert']({ blocks: [], accent: '#0B7A75' })).rejects.toThrow('Pick at least one block');
  });
  it('selects a new email, so the next block goes into it', async () => {
    await handlers['email.insert']({ blocks: ['header'], accent: '#0B7A75' });
    expect(fake.page.selection).toEqual([fake.page.children[0]]);
    expect(await handlers['email.insert']({ blocks: ['footer'], accent: '#0B7A75' })).toMatchObject({ created: false });
    expect(names(fake.page.children[0])).toEqual(['Header', 'Footer']);
  });
  it('takes links and descriptions along when the email is duplicated', async () => {
    const frame = fake.add('FRAME', 'Mail', 0, 0, 600, 400);
    const button = fake.add('FRAME', 'Button', 0, 0, 100, 40, frame);
    const photo = fake.add('RECTANGLE', 'Photo', 0, 60, 100, 40, frame);
    await handlers['email.save']({ id: frame.id, settings: { preheader: 'Hi', links: { [button.id]: 'https://example.com' }, alts: { [photo.id]: 'A red door' }, stack: { [frame.id]: true } } });
    const copy = frame.clone();
    fake.page.selection = [copy];
    const moved = (await handlers['email.read']()).settings!;
    expect(moved).toEqual({ preheader: 'Hi', links: { [copy.children[0].id]: 'https://example.com' }, alts: { [copy.children[1].id]: 'A red door' }, stack: { [copy.id]: true } });
    // And once more from the copy, after something was typed there.
    await handlers['email.save']({ id: copy.id, settings: moved });
    fake.page.selection = [copy.clone()];
    expect(Object.values((await handlers['email.read']()).settings!.links)).toEqual(['https://example.com']);
    fake.page.selection = [frame];
    expect((await handlers['email.read']()).settings!.links).toEqual({ [button.id]: 'https://example.com' });
  });
  it('keeps what was typed on the frame', async () => {
    const frame = fake.add('FRAME', 'Mail', 0, 0, 600, 400);
    const settings = { preheader: 'Hello', links: { '1:2': 'https://example.com' }, alts: {}, stack: {} };
    expect(await handlers['email.save']({ id: frame.id, settings })).toEqual({ saved: true });
    fake.page.selection = [frame];
    expect((await handlers['email.read']()).settings).toEqual(settings);
    expect(await handlers['email.save']({ id: 'gone', settings })).toEqual({ saved: false });
  });
});

describe('email pictures', () => {
  it('exports each layer once and names those it could not', async () => {
    const photo = fake.add('RECTANGLE', 'Photo', 0, 0, 100, 80);
    const hidden = fake.add('RECTANGLE', 'Hidden', 0, 0, 100, 80);
    hidden.visible = false;
    const result = await handlers['email.export']({ ids: [photo.id, photo.id, hidden.id, 'gone'] });
    expect(result.files.map((f) => [f.id, f.scale, f.bytes.length])).toEqual([[photo.id, 2, 5]]);
    expect(result.failed).toEqual([hidden.id, 'gone']);
    // The picture must have the layer's own size, without a shadow that reaches past it.
    expect(photo.exported).toMatchObject({ useAbsoluteBounds: true });
    expect(fake.undoSteps).toBe(0);
  });
});

describe('assets', () => {
  const png = { format: 'PNG' as const, suffix: '', constraint: 'scale' as const, value: 1 };
  it('exports with the setting on the layer and names what it could not', async () => {
    const icon = fake.add('FRAME', 'icon', 0, 0, 24, 24);
    icon.exportSettings = [{ format: 'PNG', suffix: '', constraint: { type: 'SCALE', value: 1 }, contentsOnly: false }];
    const hidden = fake.add('FRAME', 'hidden', 0, 0, 24, 24);
    hidden.visible = false;
    const { files } = await handlers['assets.export']({ files: [{ id: icon.id, setting: png }, { id: hidden.id, setting: png }, { id: 'gone', setting: png }] });
    expect(files.map((f) => (f.bytes ? f.bytes.length : null))).toEqual([4, null, null]);
    expect(icon.exported).toMatchObject({ contentsOnly: false });
    expect(files[2].reason).toBe('the layer is gone');
  });
  it('adds a size that was typed in, once', async () => {
    const icon = fake.add('FRAME', 'icon', 0, 0, 24, 24);
    fake.page.selection = [icon];
    const custom = { format: 'JPG' as const, size: '512w', suffix: '-wide' };
    expect(await handlers['assets.add']({ preset: 'custom', custom })).toEqual({ changed: 1, unchanged: 0, added: 1 });
    expect(icon.exportSettings).toEqual([{ format: 'JPG', suffix: '-wide', constraint: { type: 'WIDTH', value: 512 } }]);
    expect(await handlers['assets.add']({ preset: 'custom', custom })).toEqual({ changed: 0, unchanged: 1, added: 0 });
    await expect(handlers['assets.add']({ preset: 'custom', custom: { ...custom, size: 'big' } })).rejects.toThrow('Write the size');
    expect(fake.undoSteps).toBe(1);
  });
});

describe('code', () => {
  it('hands over icons as SVG and pictures as their own files', async () => {
    const card = fake.add('FRAME', 'Card', 0, 0, 200, 200);
    const icon = fake.add('VECTOR', 'Check', 10, 10, 16, 16, card);
    icon.fills = [solid(0, 0, 0)];
    const photo = fake.add('RECTANGLE', 'Photo', 10, 40, 100, 80, card);
    photo.fills = [{ type: 'IMAGE', scaleMode: 'FILL', imageHash: 'abc' }];
    photo.setPluginData('notes', JSON.stringify([{ id: 'n', kind: 'accessibility', text: 'Alt: a red door', done: false, order: 1 }]));
    fake.page.selection = [card];
    const read = await handlers['code.read']();
    const kinds: string[] = [];
    eachNode(read.snapshot!.root, (n) => kinds.push(`${n.name} ${n.kind}${n.alt ? ` alt=${n.alt}` : ''}`));
    expect(kinds).toEqual(['Card frame', 'Check vector', 'Photo rect alt=a red door']);
  });
  it('exports artwork as SVG, image fills as the original file, and counts what failed', async () => {
    const card = fake.add('FRAME', 'Card', 0, 0, 200, 200);
    const icon = fake.add('VECTOR', 'Check', 10, 10, 16, 16, card);
    const photo = fake.add('RECTANGLE', 'Photo', 10, 40, 100, 80, card);
    const hidden = fake.add('VECTOR', 'Hidden', 10, 10, 16, 16, card);
    hidden.visible = false;
    const want = (node: FakeNode, over = {}) => ({ key: node.id, id: node.id, name: node.name, kind: 'svg' as const, width: node.width, height: node.height, ...over });
    const out = await handlers['code.assets']({ id: card.id, wanted: [want(icon), want(photo, { key: 'file:abc', kind: 'image', hash: 'abc' }), want(photo, { kind: 'image', hash: 'gone' }), want(hidden), want(icon, { id: 'gone' })] });
    expect(out.art).toMatchObject([{ id: icon.id, name: 'Check', dx: 0, dy: 0 }]);
    expect(out.art[0].svg).toContain('<path');
    // The fill's own file at its own size, or a drawing of the layer when the file cannot be reached.
    expect(out.images.map((i) => [i.key, i.width, i.height, i.bytes.length])).toEqual([['file:abc', 64, 48, 5], [photo.id, 200, 160, 5]]);
    expect(out.failed).toBe(2);
    expect(out.layer).toMatchObject({ x: 0, y: 0, width: 200, height: 200 });
  });
});

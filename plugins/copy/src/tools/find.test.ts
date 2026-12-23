// Find and replace outside text layers: component properties, text styles and string variables.
import { beforeEach, describe, expect, it } from 'vitest';
import { handlers } from '../handlers';
import { installFakeFigma, type FakeFigma } from '../sandbox/fake-figma';

let f: FakeFigma;
beforeEach(() => {
  f = installFakeFigma();
  Object.assign(f.api as object, { getLocalTextStylesAsync: async () => [] });
});

const options = { matchCase: false, wholeWord: false, regex: false };
const only = (kind: 'text' | 'props' | 'styles' | 'variables', more = {}) => ({ query: 'cart', options, names: false, kinds: { text: false, props: false, styles: false, variables: false, [kind]: true, ...more }, scope: 'page' as const });

/** A component with a text property that a layer shows, and one that no layer shows. */
function component() {
  const defs: Record<string, { type: string; defaultValue: string }> = { 'Cart label#1:1': { type: 'TEXT', defaultValue: 'View cart' }, 'Hint#1:2': { type: 'TEXT', defaultValue: 'Your cart is saved' }, State: { type: 'VARIANT', defaultValue: 'Cart' } };
  const node = f.frame('Button');
  const label = f.text('Label', 'View cart', node);
  label.componentPropertyReferences = { characters: 'Cart label#1:1' };
  Object.assign(node, {
    type: 'COMPONENT_SET',
    componentPropertyDefinitions: defs,
    editComponentProperty: (key: string, next: { name?: string; defaultValue?: string }) => {
      if (next.name === 'Hint') throw new Error('That name is taken');
      const def = { ...defs[key], ...(next.defaultValue === undefined ? {} : { defaultValue: next.defaultValue }) };
      delete defs[key];
      defs[next.name === undefined ? key : key.replace(/^[^#]*/, next.name)] = def;
    },
  });
  return { defs, label };
}

function variables() {
  const set: string[] = [];
  const variable = { id: 'V:1', name: 'copy/cart/title', valuesByMode: { en: 'Your cart', uk: 'Your cart, love', alias: { type: 'VARIABLE_ALIAS', id: 'V:2' } } as Record<string, unknown>, setValueForMode: (mode: string, next: string) => void ((variable.valuesByMode[mode] = next), set.push(`${mode}: ${next}`)) };
  Object.assign((f.api as { variables: object }).variables, {
    getLocalVariablesAsync: async () => [variable],
    getLocalVariableCollectionsAsync: async () => [
      {
        modes: [
          { modeId: 'en', name: 'English' },
          { modeId: 'uk', name: 'British' },
        ],
      },
    ],
  });
  return set;
}

describe('find in properties', () => {
  it('lists names and values, without the values that a searched text layer shows', async () => {
    component();
    const alone = await handlers['find.search']({ ...only('props'), replacement: 'basket' });
    expect(alone.matches.map((m) => [m.label, m.before + m.match + m.after])).toEqual([
      ['Default of Cart label', 'View cart'],
      ['Property name', 'Cart label'],
      ['Default of Hint', 'Your cart is saved'],
    ]);
    const both = await handlers['find.search']({ ...only('props', { text: true }), replacement: null });
    expect(both.matches.map((m) => [m.kind, m.label || m.path])).toEqual([
      ['prop', 'Property name'],
      ['prop', 'Default of Hint'],
      ['text', 'Button / Label'],
    ]);
  });
  it('renames a property and changes its default in one step', async () => {
    const { defs, label } = component();
    const done = await handlers['find.replaceAll']({ ...only('props'), replacement: 'basket' });
    expect(Object.keys(defs).map((key) => [key, defs[key].defaultValue])).toEqual([
      ['State', 'Cart'],
      ['Hint#1:2', 'Your basket is saved'],
      ['basket label#1:1', 'View basket'],
    ]);
    // Three places: two values and a name.
    expect([done.replaced, done.layers, done.locked, label.characters, f.undoSteps()]).toEqual([3, 3, 0, 'View cart', 1]);
  });
  it('sets text values on instances, and counts what Figma refuses', async () => {
    const instance = f.instance('Banner');
    instance.componentProperties = { 'Message#2:1': { type: 'TEXT', value: 'Cart updated' }, 'Show#2:2': { type: 'BOOLEAN', value: true } };
    component();
    const done = await handlers['find.replaceAll']({ ...only('props'), query: 'cart label', replacement: 'Hint' });
    expect([done.replaced, done.locked, f.undoSteps()]).toEqual([0, 1, 0]);
    const found = await handlers['find.search']({ ...only('props'), query: 'cart updated', replacement: 'Saved' });
    const [m] = found.matches;
    expect(await handlers['find.replaceOne']({ id: m.id, kind: m.kind, field: m.field, start: m.start, end: m.end, raw: m.raw, next: 'Saved' })).toBe('done');
    expect(instance.componentProperties['Message#2:1'].value).toBe('Saved');
    expect(await handlers['find.replaceOne']({ id: m.id, kind: m.kind, field: m.field, start: m.start, end: m.end, raw: m.raw, next: 'Saved' })).toBe('stale');
  });
});

describe('a component and its instances in one run', () => {
  /** The label of a component, and the same layer in two instances. The second has words of its own. */
  const pair = () => {
    const [main, same, own] = [f.text('Main', 'Your cart'), f.text('Same', 'Your cart'), f.text('Own', 'Their cart')];
    main.followers = [same];
    return [main, same, own];
  };
  const read = (texts: Array<{ characters: string }>) => texts.map((t) => t.characters);
  it('replaces once, also when the new text holds the old', async () => {
    const texts = pair();
    const done = await handlers['find.replaceAll']({ ...only('text'), replacement: 'cart page' });
    expect(read(texts)).toEqual(['Your cart page', 'Your cart page', 'Their cart page']);
    expect([done.replaced, done.layers]).toEqual([3, 3]);
  });
  it('stretches text once in Pseudo-localize', async () => {
    const texts = pair();
    f.select(...texts);
    const done = await handlers['pseudo.apply']({ options: { accents: false, brackets: true, expand: 0 }, inPlace: true });
    expect(read(texts)).toEqual(['[Your cart]', '[Your cart]', '[Their cart]']);
    expect(done.changed).toBe(3);
  });
  it('corrects once in Proofread', async () => {
    const texts = pair();
    const fixes = texts.map((t, i) => ({ key: `${i}`, id: t.id, original: 'cart', suggestion: 'cart page' }));
    expect((await handlers['proofread.apply']({ fixes })).applied).toEqual(['0', '1', '2']);
    expect(read(texts)).toEqual(['Your cart page', 'Your cart page', 'Their cart page']);
  });
  it('gives each layer the version that was picked for it in Rewrite', async () => {
    const texts = pair();
    const done = await handlers['rewrite.apply']({ changes: texts.map((t, i) => ({ id: t.id, was: t.characters, marked: `Cart ${i}` })) });
    expect([done.applied.length, done.stale]).toEqual([3, []]);
    expect(read(texts)).toEqual(['Cart 0', 'Cart 1', 'Cart 2']);
  });
});

describe('find in the file', () => {
  it('searches names and descriptions of text styles', async () => {
    const style = { id: 'S:1', name: 'Cart/Title', description: 'Headings of the cart' };
    Object.assign(f.api as object, { getLocalTextStylesAsync: async () => [style] });
    const found = await handlers['find.search']({ ...only('styles'), replacement: 'Basket' });
    expect(found.matches.map((m) => [m.id, m.field, m.label])).toEqual([
      ['S:1', 'name', 'Text style'],
      ['S:1', 'description', 'Style description'],
    ]);
    expect((await handlers['find.replaceAll']({ ...only('styles'), replacement: 'Basket' })).replaced).toBe(2);
    expect([style.name, style.description]).toEqual(['Basket/Title', 'Headings of the Basket']);
  });
  it('searches string variables in every mode, and leaves references to other variables alone', async () => {
    const set = variables();
    const found = await handlers['find.search']({ ...only('variables'), replacement: null });
    expect(found.matches.map((m) => [m.label, m.path])).toEqual([
      ['Variable, English', 'copy/cart/title'],
      ['Variable, British', 'copy/cart/title'],
    ]);
    const [, m] = found.matches;
    expect(await handlers['find.replaceOne']({ id: m.id, kind: m.kind, field: m.field, start: m.start, end: m.end, raw: m.raw, next: 'basket' })).toBe('done');
    expect(await handlers['find.replaceAll']({ ...only('variables'), replacement: 'basket' })).toMatchObject({ replaced: 1, layers: 1 });
    expect(set).toEqual(['uk: Your basket, love', 'en: Your basket']);
    expect(f.undoSteps()).toBe(2);
  });
  it('leaves out text layers that show a variable, and says how many', async () => {
    const title = f.text('Title', 'Your cart').bind();
    f.text('Link', 'Open cart');
    const found = await handlers['find.search']({ query: 'cart', options, names: false, scope: 'page', replacement: 'basket' });
    expect([found.total, found.bound]).toEqual([1, 1]);
    await handlers['find.replaceAll']({ query: 'cart', options, names: false, scope: 'page', replacement: 'basket' });
    expect(title.characters).toBe('Your cart');
  });
  it('leaves out properties that take their text from a variable', async () => {
    const badge = f.instance('Badge');
    badge.componentProperties = { 'Label#1:0': { type: 'TEXT', value: 'In cart', boundVariables: { value: { type: 'VARIABLE_ALIAS', id: 'V:1' } } }, 'Hint#1:1': { type: 'TEXT', value: 'Open cart' } };
    const found = await handlers['find.search']({ ...only('props'), replacement: 'basket' });
    expect([found.matches.map((m) => m.label), found.bound]).toEqual([['Value of Hint'], 1]);
    expect((await handlers['find.replaceAll']({ ...only('props'), replacement: 'basket' })).replaced).toBe(1);
    expect(Object.values(badge.componentProperties).map((p) => p.value)).toEqual(['In cart', 'Open basket']);
  });
});

// Rename, run against the small fake document in src/testing.
import { beforeEach, describe, expect, it } from 'vitest';
import { handlers } from '../handlers';
import { DEFAULT_RENAME, planRename } from '../lib/rename';
import { installFakeFigma, solid, type Fake } from '../testing/fakeFigma';

let f: Fake;
beforeEach(() => {
  f = installFakeFigma();
});

const names = (read: { layers: Array<{ name: string }> }) => read.layers.map((l) => l.name);
const needs = { text: true, main: true, color: true };

describe('rename.read', () => {
  it('reads the selection as before when called without a query', async () => {
    const a = f.add('FRAME', 'Frame 1', 0, 0, 100, 100);
    f.addText('Label', 'Buy', 0, 0, a);
    f.select(a);
    const read = await handlers['rename.read']();
    expect(names(read)).toEqual(['Frame 1']);
    expect(read.layers[0].text).toBeUndefined();
  });

  it('goes inside the selection, not inside instances, and reads what a name can come from', async () => {
    const card = f.add('FRAME', 'Card', 0, 0, 100, 100);
    f.addText('Title', '  Starter\nplan ', 0, 0, card);
    const main = f.component(card);
    main.fills = [solid('#0D99FF')];
    const wrap = f.add('FRAME', 'Frame 9', 200, 0, 300, 300);
    const inst = main.createInstance();
    wrap.appendChild(inst);
    f.select(wrap);
    const read = await handlers['rename.read']({ subject: 'layers', deep: true, needs });
    expect(names(read)).toEqual(['Frame 9', 'Card']);
    expect(read.layers[1]).toMatchObject({ main: 'Card', color: '#0D99FF', text: '  Starter\nplan ' });
  });

  it('lists components without their variants, and properties with their values', async () => {
    const small = f.component(f.add('FRAME', 'Size=S', 0, 0, 10, 10));
    const large = f.component(f.add('FRAME', 'Size=L', 20, 0, 10, 10));
    const set = (globalThis as unknown as { figma: PluginAPI }).figma.combineAsVariants([small, large] as unknown as ComponentNode[], f.page as unknown as PageNode);
    set.name = 'Button';
    set.addComponentProperty('label', 'TEXT', 'Buy');
    expect(names(await handlers['rename.read']({ subject: 'components' }))).toEqual(['Button']);
    const props = await handlers['rename.read']({ subject: 'properties' });
    expect(props.layers.map((l) => [l.name, l.type])).toEqual([
      ['label', 'TEXT_PROPERTY'],
      ['Size', 'VARIANT_PROPERTY'],
      ['S', 'VARIANT_VALUE'],
      ['L', 'VARIANT_VALUE'],
    ]);
    const to: Record<string, string> = { label: 'Label', Size: 'Scale', S: 'Small', L: 'Large' };
    const done = await handlers['rename.apply']({ subject: 'properties', items: props.layers.map((l) => ({ id: l.id, name: to[l.name] })) });
    expect(done).toEqual({ renamed: 4, gone: 0, skipped: 0 });
    expect(set.children.map((c) => c.name)).toEqual(['Scale=Small', 'Scale=Large']);
    expect(Object.keys(set.componentPropertyDefinitions).map((n) => n.split('#')[0])).toEqual(['Label', 'Scale']);
    expect(f.undoSteps).toBe(1);
  });

  it('lists styles, variables and pages', async () => {
    f.addStyle('PAINT', 'brand/blue', { paints: [solid('#0D99FF')] });
    f.addStyle('TEXT', 'body', {});
    f.addVariable('space/100', 'FLOAT', 8);
    f.addPage('Archive');
    f.addPage('---');
    const styles = await handlers['rename.read']({ subject: 'styles' });
    expect(styles.layers.map((l) => [l.name, l.type, l.parent, l.swatch])).toEqual([
      ['brand/blue', 'COLOUR_STYLE', 'brand', '#0D99FF'],
      ['body', 'TEXT_STYLE', '', undefined],
    ]);
    expect((await handlers['rename.read']({ subject: 'variables' })).layers[0]).toMatchObject({ name: 'space/100', parent: 'Theme', rule: 'variable' });
    expect(names(await handlers['rename.read']({ subject: 'pages' }))).toEqual(['Page 1', 'Archive']);
  });
});

describe('rename.apply', () => {
  it('swaps two variable names without a clash on the way', async () => {
    const a = f.addVariable('light', 'FLOAT', 1);
    const b = f.addVariable('dark', 'FLOAT', 2);
    const taken: string[] = [];
    // Figma refuses a name another variable in the collection has at that moment.
    for (const v of [a, b]) {
      let name = v.name;
      Object.defineProperty(v, 'name', {
        get: () => name,
        set: (next: string) => {
          if ([a, b].some((o) => o !== v && o.name === next)) {
            taken.push(next);
            throw new Error('duplicate variable name');
          }
          name = next;
        },
      });
    }
    const done = await handlers['rename.apply']({ subject: 'variables', items: [{ id: a.id, name: 'dark' }, { id: b.id, name: 'light' }] });
    expect([a.name, b.name, taken, done.renamed, f.undoSteps]).toEqual(['dark', 'light', [], 2, 1]);
  });

  it('renames styles and pages, and counts what is gone or refused', async () => {
    const style = f.addStyle('PAINT', 'blue', { paints: [] });
    const page = f.addPage('old');
    expect(await handlers['rename.apply']({ subject: 'styles', items: [{ id: style.id, name: 'Brand / Blue' }, { id: 'S:none', name: 'x' }] })).toEqual({ renamed: 1, gone: 1, skipped: 0 });
    expect(await handlers['rename.apply']({ subject: 'pages', items: [{ id: page.id, name: 'Archive' }] })).toEqual({ renamed: 1, gone: 0, skipped: 0 });
    expect([style.name, page.name]).toEqual(['Brand / Blue', 'Archive']);
    const main = f.component(f.add('FRAME', 'Card', 0, 0, 10, 10));
    f.addText('T', 'Hi', 0, 0, main);
    const inst = main.createInstance();
    expect(await handlers['rename.apply']({ items: [{ id: inst.kids[0].id, name: 'Nope' }] })).toEqual({ renamed: 0, gone: 0, skipped: 1 });
  });

  it('reads and plans ten thousand layers quickly', async () => {
    const root = f.add('FRAME', 'Root', 0, 0, 10, 10);
    for (let i = 0; i < 100; i++) {
      const row = f.add('FRAME', `Row ${i}`, 0, i * 20, 10, 10, root);
      const kids = [];
      for (let k = 0; k < 100; k++) {
        const r = f.add('RECTANGLE', `Rectangle ${k}`, k * 20, 0, 10, 10);
        kids.push(r);
        r.parent = row;
      }
      row.children = kids;
      f.page.children = [root];
    }
    f.select(root);
    const start = Date.now();
    const read = await handlers['rename.read']({ subject: 'layers', deep: true, needs });
    const plan = planRename(read.layers, { ...DEFAULT_RENAME, pattern: '$parent / $nnn', restart: true });
    const took = Date.now() - start;
    expect([read.layers.length, plan.changed]).toEqual([10101, 10101]);
    expect(took).toBeLessThan(12000);
  });
});

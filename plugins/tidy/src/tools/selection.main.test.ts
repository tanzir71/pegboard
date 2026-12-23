// Select similar, Instances and Arrange, run against the small fake document in src/testing.
import { beforeEach, describe, expect, it } from 'vitest';
import { handlers } from '../handlers';
import { FakeNode, installFakeFigma, solid, type Fake } from '../testing/fakeFigma';

let f: Fake;
beforeEach(() => {
  f = installFakeFigma();
});
const kid = (node: FakeNode, name: string) => node.descendants().filter((c) => c.name === name)[0];

describe('similar', () => {
  const box = (w: number, fill: string, parent?: FakeNode) => {
    const node = f.add('RECTANGLE', 'Box', 0, 0, w, 40, parent);
    node.fills = [solid(fill)];
    return node;
  };

  it('matches on several properties at once, within both tolerances', async () => {
    const ref = box(100, '#4F46E5');
    box(104, '#5046E4');
    box(104, '#FF0000');
    box(140, '#4F46E5');
    const q = { refId: ref.id, keys: ['type' as const, 'fill' as const, 'size' as const], scope: 'page' as const, hidden: false };
    expect((await handlers['similar.count']({ ...q, tolerance: 0, spread: 0 })).count).toBe(1);
    expect((await handlers['similar.count']({ ...q, tolerance: 1, spread: 5 })).count).toBe(2);
    expect((await handlers['similar.count']({ ...q, tolerance: 1, spread: 40 })).count).toBe(3);
  });

  it('finds matches on every page of the file and selects the ones on the open page', async () => {
    const ref = box(100, '#4F46E5');
    const second = f.addPage('Archive');
    box(100, '#4F46E5', second);
    const q = { refId: ref.id, keys: ['fill' as const], scope: 'file' as const, tolerance: 0, spread: 0, hidden: false };
    expect(await handlers['similar.count'](q)).toMatchObject({ count: 2, pages: 2 });
    expect(await handlers['similar.select'](q)).toEqual({ selected: 1, elsewhere: 1 });
    expect(f.page.selection).toEqual([ref]);
  });

  it('matches text by what it says and by font style', async () => {
    const ref = f.addText('Label', 'Buy  now', 0, 0, undefined, { fontName: { family: 'Inter', style: 'Bold' } });
    f.addText('Other', 'buy now', 0, 40);
    const q = { refId: ref.id, scope: 'page' as const, tolerance: 0, spread: 0, hidden: false };
    expect((await handlers['similar.count']({ ...q, keys: ['text'] })).count).toBe(2);
    expect((await handlers['similar.count']({ ...q, keys: ['text', 'fontStyle'] })).count).toBe(1);
  });
});

describe('instances', () => {
  function button(name: string): FakeNode {
    const frame = f.add('FRAME', name, 0, 0, 80, 32);
    frame.fills = [solid('#4F46E5')];
    f.addText('Label', 'Buy', 8, 8, frame);
    return f.component(frame);
  }

  it('counts over the whole file, and resets several components at once while the text stays', async () => {
    const a = button('Primary');
    const b = button('Ghost');
    const one = a.createInstance();
    const two = b.createInstance();
    f.addPage('More', true).appendChild(a.createInstance());
    one.fills = [solid('#FF0000')];
    kid(one, 'Label').write('Save');
    two.fills = [solid('#00FF00')];
    expect((await handlers['instances.scan']({ scope: 'page' })).totals.instances).toBe(2);
    expect((await handlers['instances.scan']({ scope: 'file' })).totals.instances).toBe(3);
    const done = await handlers['instances.reset']({ componentIds: [a.id, b.id], scope: 'page', keepText: true });
    expect(done).toEqual({ done: 2, nested: 0, failed: 0, lostText: 0 });
    expect([one.fills, two.fills]).toEqual([[solid('#4F46E5')], [solid('#4F46E5')]]);
    expect([kid(one, 'Label').characters, f.undoSteps]).toEqual(['Save', 1]);
    await handlers['instances.reset']({ componentIds: [a.id], scope: 'page', keepText: false });
    expect(kid(one, 'Label').characters).toBe('Buy');
  });

  it('keeps text that a component property holds, and says when a font is missing', async () => {
    const a = button('Primary');
    const property = a.addComponentProperty('Label', 'TEXT', 'Buy');
    kid(a, 'Label').componentPropertyReferences = { characters: property };
    const one = a.createInstance();
    one.setProperties({ [property]: 'Save' });
    expect((await handlers['instances.reset']({ componentIds: [a.id], scope: 'page', keepText: true })).lostText).toBe(0);
    expect(kid(one, 'Label').characters).toBe('Save');
    // Without the text, the property goes back as well.
    await handlers['instances.reset']({ componentIds: [a.id], scope: 'page', keepText: false });
    expect(kid(one, 'Label').characters).toBe('Buy');
    const b = button('Old');
    kid(b, 'Label').paint(0, 3, { fontName: { family: 'Gone Sans', style: 'Regular' } });
    kid(b.createInstance(), 'Label').write('Send', { fontName: { family: 'Gone Sans', style: 'Regular' } });
    expect((await handlers['instances.reset']({ componentIds: [b.id], scope: 'page', keepText: true })).lostText).toBe(1);
  });

  it('leaves an instance its name, place and prototype links on a reset', async () => {
    const a = button('Primary');
    const row = f.add('FRAME', 'Row', 0, 100, 300, 40);
    row.layoutMode = 'HORIZONTAL';
    const one = a.createInstance();
    row.appendChild(one);
    const link = [{ trigger: { type: 'ON_CLICK' }, actions: [{ type: 'NODE', destinationId: row.id, navigation: 'NAVIGATE' }] }];
    Object.assign(one, { name: 'Pay now', layoutPositioning: 'ABSOLUTE', fills: [solid('#FF0000')] });
    one.x = 40;
    await one.setReactionsAsync(link);
    await kid(one, 'Label').setReactionsAsync(link);
    await handlers['instances.reset']({ componentIds: [a.id], scope: 'page', keepText: false });
    expect(one.fills).toEqual([solid('#4F46E5')]);
    expect([one.name, one.layoutPositioning, one.x]).toEqual(['Pay now', 'ABSOLUTE', 40]);
    expect([one.reactions, kid(one, 'Label').reactions]).toEqual([link, link]);
    // A changed property goes back with either kind of reset.
    const shown = a.addComponentProperty('Show label', 'BOOLEAN', true);
    kid(a, 'Label').componentPropertyReferences = { visible: shown };
    const two = a.createInstance();
    two.setProperties({ [shown]: false });
    await handlers['instances.reset']({ componentIds: [a.id], scope: 'page', keepText: true });
    expect(kid(two, 'Label').visible).toBe(true);
  });

  it('swaps the instances of several components to the selected one', async () => {
    const a = button('Primary');
    const b = button('Ghost');
    const c = button('New');
    const one = a.createInstance();
    const two = b.createInstance();
    kid(one, 'Label').write('Save');
    f.select(c);
    const done = await handlers['instances.swap']({ componentIds: [a.id, b.id, c.id], scope: 'page', targetId: c.id });
    expect([done.done, one.main === c, two.main === c, kid(one, 'Label').characters, f.undoSteps]).toEqual([2, true, true, 'Save', 1]);
  });
});

describe('arrange', () => {
  it('reads links between screens and puts every group in a section of its own', async () => {
    const home = f.add('FRAME', 'Home', 0, 0, 100, 100);
    const pay = f.add('FRAME', 'Pay', 300, 0, 100, 100);
    const inner = f.add('FRAME', 'Form', 0, 0, 50, 50, pay);
    const button = f.add('FRAME', 'Button', 0, 0, 20, 20, home);
    button.reactions = [{ trigger: { type: 'ON_CLICK' }, actions: [{ type: 'NODE', destinationId: inner.id, navigation: 'NAVIGATE' }, { type: 'BACK' }] }];
    f.page.flowStartingPoints = [{ nodeId: home.id, name: 'Start' }];
    const read = await handlers['arrange.read']();
    expect(read.flow).toEqual({ links: [[home.id, pay.id]], starts: [home.id] });
    const done = await handlers['arrange.apply']({
      placements: [
        { id: home.id, x: 0, y: 0 },
        { id: pay.id, x: 0, y: 500 },
      ],
      sections: [
        { name: 'Home', x: -80, y: -80, w: 260, h: 260, ids: [home.id] },
        { name: 'Pay', x: -80, y: 420, w: 260, h: 260, ids: [pay.id] },
      ],
    });
    expect(done).toMatchObject({ gone: 0, sections: 2 });
    expect(f.page.kids.map((n) => [n.type, n.name, n.kids.map((c) => c.name)])).toEqual([
      ['SECTION', 'Home', ['Home']],
      ['SECTION', 'Pay', ['Pay']],
    ]);
    const at = pay.absoluteBoundingBox;
    expect([at.x, at.y, f.undoSteps]).toEqual([0, 500, 1]);
  });
});

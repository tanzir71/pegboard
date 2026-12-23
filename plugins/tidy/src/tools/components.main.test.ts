// Make components, run against the small fake document in src/testing.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { handlers } from '../handlers';
import { FakeNode, installFakeFigma, solid, type Fake } from '../testing/fakeFigma';

let f: Fake;
beforeEach(() => {
  f = installFakeFigma();
});

const image = (hash: string) => ({ type: 'IMAGE', imageHash: hash, scaleMode: 'FILL' });

/** A card with a photo, a title, a price and, when asked, a badge. */
function card(name: string, title: string, x: number, options: { photo?: string; badge?: boolean; parent?: FakeNode; type?: string } = {}): FakeNode {
  const frame = f.add(options.type || 'FRAME', name, x, 0, 320, 200, options.parent);
  if (frame.type === 'FRAME') frame.fills = [solid('#FFFFFF')];
  // A group has no place of its own: what is in it counts from the frame around it.
  const at = frame.type === 'GROUP' ? x : 0;
  f.add('RECTANGLE', 'Photo', at, 0, 320, 120, frame).fills = [image(options.photo || 'plain')];
  f.addText('Title', title, at + 16, 136, frame, { fontName: { family: 'Inter', style: 'Bold' }, fontSize: 16 });
  f.addText('Price', '€12', at + 16, 160, frame);
  if (options.badge) {
    const badge = f.add('FRAME', 'Badge', at + 250, 12, 50, 20, frame);
    f.addText('Label', 'New', 8, 2, badge);
  }
  return frame;
}
const kid = (node: FakeNode, name: string) => node.descendants().filter((c) => c.name === name)[0];

describe('components.find', () => {
  it('finds the cards on a page, with the fullest one as the main one', async () => {
    card('Card 1', 'Basic', 0);
    card('Card 2', 'Team', 400);
    const rich = card('Card 3', 'Company', 800, { badge: true });
    f.component(card('Real', 'Component', 1200));
    const { sets, source } = await handlers['components.find']({ scope: 'page' });
    expect([source, sets.length]).toEqual(['page', 1]);
    expect(sets[0]).toMatchObject({ id: rich.id, name: 'Card', layers: 6, within: null });
    expect(sets[0].members.map((m) => m.name)).toEqual(['Card 1', 'Card 2', 'Card 3']);
    expect(sets[0].members.every((m) => m.sure > 0.8)).toBe(true);
  });

  it('takes the selection as the set when it holds several frames', async () => {
    const a = card('One', 'Basic', 0);
    const b = f.add('FRAME', 'Two', 400, 0, 320, 200);
    f.addText('Title', 'Only text', 16, 136, b);
    f.select(a, b);
    const { sets, source } = await handlers['components.find']({ scope: 'selection' });
    expect([source, sets[0].id, sets[0].members.length]).toEqual(['picked', a.id, 2]);
    expect(sets[0].members[1].sure).toBeLessThan(0.8);
  });

  it('reads ten thousand layers quickly', async () => {
    f.page.children = Array.from({ length: 50 }, (_v, i) => {
      const screen = new FakeNode('FRAME', `Screen ${i}`);
      screen.parent = f.page;
      screen.w = 1000 + i * 7;
      screen.children = Array.from({ length: 40 }, (_w, k) => {
        const item = new FakeNode('FRAME', 'Row');
        item.parent = screen;
        item.children = Array.from({ length: 4 }, (_x, j) => {
          const leaf = new FakeNode('RECTANGLE', `Part ${j}`);
          leaf.parent = item;
          return leaf;
        });
        item.t = [[1, 0, 0], [0, 1, k * 40]];
        return item;
      });
      return screen;
    });
    const start = Date.now();
    const { sets, scanned } = await handlers['components.find']({ scope: 'page' });
    expect(scanned).toBe(10050);
    expect(sets.filter((set) => set.name === 'Row')[0].members).toHaveLength(2000);
    expect(Date.now() - start).toBeLessThan(20000);
  });
});

describe('components.compare', () => {
  it('says what each member keeps and loses, and proposes properties', async () => {
    const main = card('Card', 'Basic', 0, { badge: true });
    const b = card('Card', 'Team', 400, { photo: 'team' });
    kid(b, 'Price').y = 180;
    const result = await handlers['components.compare']({ main: main.id, ids: [main.id, b.id] });
    expect(result.members[1]).toMatchObject({ keeps: { texts: 1, images: 1, hidden: 1 }, loses: [{ layer: 'Price', what: 'moves by 0, -20' }] });
    expect(result.proposals.map((p) => [p.name, p.kind, p.path])).toEqual([
      ['Title', 'text', [1]],
      ['Show badge', 'toggle', [3]],
    ]);
    expect(f.undoSteps).toBe(0);
  });
});

describe('components.make', () => {
  it('asks Figma for hidden layers inside instances, which pairs layers by their place', async () => {
    const api = (globalThis as unknown as { figma: { skipInvisibleInstanceChildren: boolean } }).figma;
    api.skipInvisibleInstanceChildren = true;
    vi.resetModules();
    await import('../handlers');
    expect(api.skipInvisibleInstanceChildren).toBe(false);
  });

  it('makes one component and instances that keep their own content, place and name', async () => {
    const main = card('Card 1', 'Basic', 0, { badge: true });
    const b = card('Card 2', 'Team', 400, { photo: 'team' });
    kid(b, 'Price').fills = [solid('#FF0000')];
    kid(b, 'Title').paint(0, 2, { fontSize: 20 });
    const last = f.add('RECTANGLE', 'Behind', 0, 0, 10, 10);
    const done = await handlers['components.make']({ main: main.id, members: [main.id, b.id], name: 'Card', properties: [] });
    expect(done).toMatchObject({ replaced: 1, skipped: [], shifted: 0, refused: 0 });
    const [component, instance, after] = f.page.kids;
    expect([component.type, component.name, component.id === done.component]).toEqual(['COMPONENT', 'Card', true]);
    expect([instance.type, instance.name, instance.x, instance.main === component, after === last]).toEqual(['INSTANCE', 'Card 2', 400, true, true]);
    expect([kid(instance, 'Title').characters, kid(component, 'Title').characters]).toEqual(['Team', 'Basic']);
    expect(kid(instance, 'Title').getStyledTextSegments(['fontSize']).map((s) => [s.characters, s.fontSize])).toEqual([['Te', 20], ['am', 16]]);
    expect(kid(instance, 'Photo').fills).toEqual([image('team')]);
    expect(kid(instance, 'Price').fills).toEqual([solid('#FF0000')]);
    expect([kid(instance, 'Badge').visible, kid(component, 'Badge').visible]).toEqual([false, true]);
    expect([b.removed, f.undoSteps]).toEqual([true, 1]);
  });

  it('turns differences into properties and sets them on every instance', async () => {
    const main = card('Card', 'Basic', 0, { badge: true });
    const b = card('Card', 'Team', 400);
    await handlers['components.make']({
      main: main.id,
      members: [b.id],
      name: 'Card',
      properties: [
        { path: [1], kind: 'text', name: 'Title' },
        { path: [3], kind: 'toggle', name: 'Show badge' },
      ],
    });
    const [component, instance] = f.page.kids;
    expect(Object.keys(component.definitions).map((k) => [k.split('#')[0], component.definitions[k].type])).toEqual([['Title', 'TEXT'], ['Show badge', 'BOOLEAN']]);
    expect(Object.keys(instance.props).map((k) => instance.props[k])).toEqual(['Team', false]);
    expect([kid(instance, 'Title').characters, kid(instance, 'Badge').visible]).toEqual(['Team', false]);
  });

  it('works for groups, and skips a member whose font is missing', async () => {
    const main = card('Card', 'Basic', 0, { type: 'GROUP' });
    const b = card('Card', 'Team', 400, { type: 'GROUP' });
    const c = card('Card', 'Company', 800);
    kid(c, 'Title').paint(0, 3, { fontName: { family: 'Gone Sans', style: 'Regular' } });
    const done = await handlers['components.make']({ main: main.id, members: [b.id, c.id], name: '', properties: [] });
    expect(done).toMatchObject({ replaced: 1, shifted: 0, skipped: [{ name: 'Card', why: 'Gone Sans Regular is missing' }] });
    expect(f.page.kids.map((n) => [n.type, n.x])).toEqual([['COMPONENT', 0], ['INSTANCE', 400], ['FRAME', 800]]);
    expect(c.removed).toBe(false);
  });

  it('keeps the turn of a group, and pins its parts by what the others show', async () => {
    const chip = (x: number, w: number) => {
      const group = f.add('GROUP', 'Chip', x, 0, w, 40);
      f.add('RECTANGLE', 'Bg', x, 0, w, 40, group);
      f.add('ELLIPSE', 'Arrow', x + w - 30, 10, 20, 20, group);
      return group;
    };
    const main = chip(0, 100);
    const wide = chip(200, 160);
    // A quarter turn. Figma gives the parts of a turned group places in the frame around it.
    const turned = chip(500, 100);
    turned.t = [[0, 1, 500], [-1, 0, 300]];
    turned.kids[0].t = [[0, 1, 500], [-1, 0, 300]];
    turned.kids[1].t = [[0, 1, 510], [-1, 0, 230]];
    turned.rotation = turned.kids[0].rotation = turned.kids[1].rotation = 90;
    Object.defineProperty(turned, 'relativeTransform', { get: () => turned.t });
    const ids = [main.id, wide.id, turned.id];
    const { members } = await handlers['components.compare']({ main: main.id, ids });
    expect(members.map((m) => m.loses)).toEqual([[], [], []]);
    await handlers['components.make']({ main: main.id, members: ids, name: 'Chip', properties: [] });
    const [component, , last] = f.page.kids;
    expect(component.kids.map((k) => (k.constraints as { horizontal: string }).horizontal)).toEqual(['STRETCH', 'MAX']);
    expect(last.relativeTransform).toEqual([[0, 1, 500], [-1, 0, 300]]);
  });

  it('keeps swapped and changed nested instances', async () => {
    const icon = f.component(f.add('FRAME', 'Icon / Star', 0, 500, 16, 16));
    const other = f.component(f.add('FRAME', 'Icon / Heart', 40, 500, 16, 16));
    const main = card('Card', 'Basic', 0);
    main.appendChild(icon.createInstance());
    const b = card('Card', 'Team', 400);
    b.appendChild(other.createInstance());
    await handlers['components.make']({ main: main.id, members: [b.id], name: 'Card', properties: [] });
    const instance = f.page.kids.filter((n) => n.type === 'INSTANCE')[0];
    expect(instance.kids[3].main).toBe(other);
  });

  it('keeps gaps, padding, alignment and filling of its own', async () => {
    const lay = (node: FakeNode, patch: Record<string, unknown>) => Object.assign(node, { layoutMode: 'VERTICAL' }, patch);
    const main = lay(card('Card', 'Basic', 0), { itemSpacing: 8, minWidth: 100 });
    const b = lay(card('Card', 'Team', 400), { itemSpacing: 20, paddingTop: 30, primaryAxisAlignItems: 'SPACE_BETWEEN', clipsContent: false });
    kid(b, 'Photo').layoutSizingHorizontal = 'FILL';
    await handlers['components.make']({ main: main.id, members: [b.id], name: 'Card', properties: [] });
    const instance = f.page.kids[1];
    expect([instance.itemSpacing, instance.paddingTop, instance.primaryAxisAlignItems, instance.clipsContent, instance.minWidth]).toEqual([20, 30, 'SPACE_BETWEEN', false, null]);
    expect(kid(instance, 'Photo').layoutSizingHorizontal).toBe('FILL');
  });

  it('points prototype links at the new layers', async () => {
    const main = card('Card', 'Basic', 0);
    const b = card('Card', 'Team', 400);
    const button = f.add('FRAME', 'Button', 0, 600, 80, 32);
    const link = (id: string) => ({ trigger: { type: 'ON_CLICK' }, actions: [{ type: 'NODE', destinationId: id, navigation: 'NAVIGATE' }] });
    button.reactions = [link(b.id), link(main.id)];
    f.page.flowStartingPoints = [{ nodeId: main.id, name: 'Start' }];
    await handlers['components.make']({ main: main.id, members: [b.id], name: 'Card', properties: [] });
    const [component, instance] = f.page.kids;
    expect(button.reactions).toEqual([link(instance.id), link(component.id)]);
    expect(f.page.flowStartingPoints).toEqual([{ nodeId: component.id, name: 'Start' }]);
  });

  it('refuses a main layer inside a component', async () => {
    const outer = f.component(f.add('FRAME', 'Page', 0, 0, 900, 900));
    const a = card('Card', 'Basic', 0, { parent: outer });
    await expect(handlers['components.make']({ main: a.id, members: [], name: 'Card', properties: [] })).rejects.toThrow('inside another component');
    expect(f.undoSteps).toBe(0);
  });
});

describe('component properties', () => {
  it('finds what instances change by hand and turns it into a property without changing them', async () => {
    const main = f.component(card('Card', 'Basic', 0, { badge: true }));
    const a = main.createInstance();
    const b = main.createInstance();
    kid(a, 'Title').write('Team', { fontName: { family: 'Inter', style: 'Bold' } });
    kid(b, 'Badge').visible = false;
    const scan = await handlers['components.propsScan']({ scope: 'page' });
    expect(scan.components[0]).toMatchObject({ name: 'Card', instances: 2 });
    expect(scan.components[0].proposals.map((p) => [p.name, p.values, p.shown, p.total])).toEqual([
      ['Title', ['Basic', 'Team'], 2, 2],
      ['Show badge', [], 1, 2],
    ]);
    const items = scan.components[0].proposals.map((p) => ({ owner: main.id, kind: p.kind, name: p.name, targets: p.targets }));
    expect(await handlers['components.addProps']({ items })).toEqual({ added: 2, failed: 0 });
    expect([kid(a, 'Title').characters, kid(b, 'Title').characters]).toEqual(['Team', 'Basic']);
    expect([kid(a, 'Badge').visible, kid(b, 'Badge').visible]).toEqual([true, false]);
    expect(f.undoSteps).toBe(1);
    expect((await handlers['components.propsScan']({ scope: 'page' })).components).toEqual([]);
  });
});

describe('properties of a set', () => {
  it('ties the layer in every variant, also in those nobody changed', async () => {
    const part = (name: string, label: string) => {
      const frame = f.add('FRAME', name, 0, 0, 80, 24);
      f.add('ELLIPSE', 'Dot', 0, 0, 10, 10, frame);
      f.addText('Label', label, 20, 0, frame);
      return f.component(frame);
    };
    const parts = [part('Tone=Info', 'Status'), part('Tone=Warning', 'Status'), part('Tone=Error', 'Failed')];
    const set = (globalThis as unknown as { figma: PluginAPI }).figma.combineAsVariants(parts as unknown as ComponentNode[], f.page as unknown as PageNode) as unknown as FakeNode;
    const [info, warning, error] = parts.map((main) => main.createInstance());
    kid(info, 'Dot').visible = false;
    kid(error, 'Label').write('Not sent');
    f.select(set);
    const { components } = await handlers['components.propsScan']({ scope: 'selection' });
    expect(components[0].proposals.map((p) => [p.name, p.kind, p.targets.length, p.shown, p.total])).toEqual([
      ['Show dot', 'toggle', 3, 2, 3],
      ['Label', 'text', 1, 1, 1],
    ]);
    await handlers['components.addProps']({ items: components[0].proposals.map((p) => ({ owner: set.id, kind: p.kind, name: p.name, targets: p.targets })) });
    expect([info, warning, error].map((n) => [kid(n, 'Dot').visible, kid(n, 'Label').characters])).toEqual([[false, 'Status'], [true, 'Status'], [true, 'Not sent']]);
    warning.setProperties({ [Object.keys(set.definitions).filter((k) => k.indexOf('Show dot') === 0)[0]]: false });
    expect(kid(warning, 'Dot').visible).toBe(false);
  });
});

describe('components.combine', () => {
  it('names the variants, lays them out and keeps the set where they were', async () => {
    const small = f.component(f.add('FRAME', 'Button/Small', 100, 100, 80, 32));
    const large = f.component(f.add('FRAME', 'Button/Large', 300, 100, 120, 48));
    expect((await handlers['components.loose']()).map((c) => c.name)).toEqual(['Button/Small', 'Button/Large']);
    await handlers['components.combine']({
      name: 'Button',
      properties: ['Size'],
      rows: [
        { id: small.id, values: ['Small'] },
        { id: large.id, values: ['Large'] },
      ],
      grid: true,
    });
    const [set] = f.page.kids;
    expect([set.type, set.name, set.kids.map((c) => c.name)]).toEqual(['COMPONENT_SET', 'Button', ['Size=Small', 'Size=Large']]);
    expect([set.x, set.y, set.width, set.height, large.x]).toEqual([76, 76, 272, 96, 128]);
    expect(f.undoSteps).toBe(1);
  });
});

describe('detached frames', () => {
  it('leaves the ones alone whose component needs a missing font, and does the rest', async () => {
    const [good, bad] = [f.component(card('Card', 'Basic', 0)), f.component(card('Old card', 'Basic', 400))];
    const [one, two] = [good.createInstance().detachInstance(), bad.createInstance().detachInstance()];
    kid(bad, 'Title').paint(0, 5, { fontName: { family: 'Gone Sans', style: 'Regular' } });
    const done = await handlers['components.attach']({ items: [{ id: two.id, component: bad.id }, { id: one.id, component: good.id }] });
    expect([done.replaced, done.skipped.map((s) => s.why), one.removed, two.removed]).toEqual([1, ['Gone Sans Regular is missing'], true, false]);
  });

  it('finds them by where they came from or by name, and puts instances back', async () => {
    const main = f.component(card('Card', 'Basic', 0));
    const loose = main.createInstance();
    loose.x = 400;
    kid(loose, 'Title').write('Team', { fontName: { family: 'Inter', style: 'Bold' } });
    const frame = loose.detachInstance();
    frame.name = 'Renamed';
    const lookalike = card('Card 7', 'Company', 800);
    card('Something else', 'x', 1200);
    const rows = await handlers['components.detached']({ scope: 'page' });
    expect(rows.map((r) => [r.name, r.why, r.component.name])).toEqual([
      ['Renamed', 'detached', 'Card'],
      ['Card 7', 'name', 'Card'],
    ]);
    const done = await handlers['components.attach']({ items: rows.map((r) => ({ id: r.id, component: r.component.id })) });
    expect([done.replaced, done.skipped, frame.removed, lookalike.removed, f.undoSteps]).toEqual([2, [], true, true, 1]);
    const instances = f.page.kids.filter((n) => n.type === 'INSTANCE');
    expect(instances.map((n) => [n.name, n.x, kid(n, 'Title').characters])).toEqual([
      ['Renamed', 400, 'Team'],
      ['Card 7', 800, 'Company'],
    ]);
  });
});

describe('main components', () => {
  it('keeps one of two copies and links everything to it', async () => {
    const keep = f.component(card('Card', 'Basic', 0));
    const copy = f.component(card('Card copy', 'Basic', 400));
    keep.createInstance();
    keep.createInstance();
    const linked = copy.createInstance();
    kid(linked, 'Title').write('Mine', { fontName: { family: 'Inter', style: 'Bold' } });
    const scan = await handlers['components.mains']({ scope: 'page' });
    expect(scan.copies.map((c) => [c.name, c.mains.map((m) => [m.name, m.instances])])).toEqual([['Card', [['Card', 2], ['Card copy', 1]]]]);
    const done = await handlers['components.keep']({ keep: keep.id, others: [copy.id] });
    expect(done).toEqual({ linked: 1, replaced: 1, left: 0, failed: 0 });
    expect([linked.main === keep, kid(linked, 'Title').characters, copy.removed, f.undoSteps]).toEqual([true, 'Mine', true, 1]);
    expect(f.page.kids.filter((n) => n.type === 'COMPONENT')).toHaveLength(1);
  });

  it('moves the main component to an instance while everything looks the same', async () => {
    const main = f.component(card('Card', 'Basic', 0));
    const a = main.createInstance();
    a.x = 400;
    kid(a, 'Title').write('Team', { fontName: { family: 'Inter', style: 'Bold' } });
    const b = main.createInstance();
    b.x = 800;
    f.select(a);
    expect((await handlers['components.mains']({ scope: 'page' })).picked).toEqual({ id: a.id, name: 'Card', main: main.id, instances: 2, library: false });
    expect(await handlers['components.moveMain']({ instance: a.id })).toEqual({ kept: 2, moved: true, refused: 0 });
    expect(f.page.kids.map((n) => [n.type, n.x, kid(n, 'Title').characters])).toEqual([
      ['INSTANCE', 0, 'Basic'],
      ['COMPONENT', 400, 'Team'],
      ['INSTANCE', 800, 'Basic'],
    ]);
    expect([a.main === main, b.main === main, f.undoSteps]).toEqual([true, true, 1]);
  });

  it('goes on filling its row when the instance did', async () => {
    const main = f.component(card('Card', 'Basic', 0));
    const list = f.add('FRAME', 'Row', 0, 400, 900, 200);
    list.layoutMode = 'HORIZONTAL';
    const a = main.createInstance();
    list.appendChild(a);
    a.layoutSizingHorizontal = 'FILL';
    a.layoutGrow = 1;
    a.w = 900;
    await handlers['components.moveMain']({ instance: a.id });
    expect([main.parent === list, main.layoutSizingHorizontal, main.layoutGrow]).toEqual([true, 'FILL', 1]);
    expect([a.parent === f.page, a.width]).toEqual([true, 320]);
  });

  it('only takes over the look when the main component has to stay in its set', async () => {
    const parts = [f.component(card('Size=S', 'Basic', 0)), f.component(card('Size=L', 'Basic', 400))];
    const set = (globalThis as unknown as { figma: PluginAPI }).figma.combineAsVariants(parts as unknown as ComponentNode[], f.page as unknown as PageNode) as unknown as FakeNode;
    const a = parts[0].createInstance();
    const b = parts[0].createInstance();
    kid(a, 'Title').write('Team', { fontName: { family: 'Inter', style: 'Bold' } });
    expect(await handlers['components.moveMain']({ instance: a.id })).toEqual({ kept: 2, moved: false, refused: 0 });
    expect([parts[0], a, b].map((n) => kid(n, 'Title').characters)).toEqual(['Team', 'Team', 'Basic']);
    expect(parts[0].parent).toBe(set);
  });

  it('goes on hugging its content when the instance is wider only because of its text', async () => {
    const parts = [f.component(card('Size=S', 'Basic', 0)), f.component(card('Size=L', 'Basic', 400))];
    Object.assign(parts[0], { layoutMode: 'HORIZONTAL', layoutSizingHorizontal: 'HUG', layoutSizingVertical: 'HUG' });
    (globalThis as unknown as { figma: PluginAPI }).figma.combineAsVariants(parts as unknown as ComponentNode[], f.page as unknown as PageNode);
    const a = parts[0].createInstance();
    const fixed = parts[0].createInstance();
    a.w = 420;
    fixed.resize(500, fixed.height);
    await handlers['components.moveMain']({ instance: a.id });
    expect([parts[0], a, fixed].map((n) => [n.layoutSizingHorizontal, n.layoutSizingVertical])).toEqual([['HUG', 'HUG'], ['HUG', 'HUG'], ['FIXED', 'FIXED']]);
    expect(fixed.width).toBe(500);
    await handlers['components.moveMain']({ instance: fixed.id });
    expect([parts[0].layoutSizingHorizontal, parts[0].width, a.layoutSizingHorizontal]).toEqual(['FIXED', 500, 'HUG']);
  });

  it('leaves text of a property alone in a set, because every variant shares it', async () => {
    const parts = [f.component(card('Size=S', 'Basic', 0)), f.component(card('Size=L', 'Basic', 400))];
    const set = (globalThis as unknown as { figma: PluginAPI }).figma.combineAsVariants(parts as unknown as ComponentNode[], f.page as unknown as PageNode) as unknown as FakeNode;
    const a = parts[0].createInstance();
    const other = parts[1].createInstance();
    const targets = parts.map((n) => ({ component: n.id, path: [1] }));
    await handlers['components.addProps']({ items: [{ owner: set.id, kind: 'text', name: 'Title', targets }] });
    kid(a, 'Title').write('Team', { fontName: { family: 'Inter', style: 'Bold' }, fontSize: 30 });
    await handlers['components.moveMain']({ instance: a.id });
    expect([parts[0], a, other].map((n) => kid(n, 'Title').characters)).toEqual(['Basic', 'Team', 'Basic']);
    expect(kid(parts[0], 'Title').fontSize).toBe(30);
  });
});

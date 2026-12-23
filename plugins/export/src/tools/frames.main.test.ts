import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Scope } from '../lib/scope';
import { framesHandlers } from './frames.main';

interface Fake {
  id: string;
  type: string;
  name: string;
  children?: Fake[];
  [key: string]: unknown;
}

const at = (x: number, y: number, width = 100, height = 50) => ({ x, y, width, height });

/** Two pages: a section with two frames and a hidden one, loose frames, a component set, and links between them. */
function stubFigma(selection: string[] = [], more = false, placed: string[] = []) {
  const all = new Map<string, Fake>();
  const node = (id: string, type: string, name: string, more: Record<string, unknown> = {}): Fake => ({ id, type, name, visible: true, removed: false, exportAsync: () => undefined, reactions: [], getPluginData: () => (placed.indexOf(id) !== -1 ? '1' : ''), ...more });
  const button = node('1:20', 'RECTANGLE', 'Next', {
    absoluteBoundingBox: at(210, 10, 40, 20),
    reactions: [{ trigger: { type: 'ON_CLICK' }, actions: [{ type: 'NODE', destinationId: '2:1', navigation: 'NAVIGATE' }] }],
  });
  const site = node('1:21', 'RECTANGLE', 'Site', { absoluteBoundingBox: at(210, 40, 40, 5), reactions: [{ trigger: { type: 'ON_CLICK' }, actions: [{ type: 'URL', url: 'https://example.com' }] }] });
  const hover = node('1:22', 'RECTANGLE', 'Hover', { absoluteBoundingBox: at(210, 40, 40, 5), reactions: [{ trigger: { type: 'ON_HOVER' }, actions: [{ type: 'NODE', destinationId: '2:1', navigation: 'NAVIGATE' }] }] });
  const text = node('1:23', 'TEXT', 'Contents', {
    absoluteBoundingBox: at(210, 10, 40, 20),
    getStyledTextSegments: () => [{ characters: 'Plain' }, { characters: 'Prices', hyperlink: { type: 'NODE', value: '2:2' } }, { characters: 'Web', hyperlink: { type: 'URL', value: 'https://a.b' } }],
  });
  const section = node('1:1', 'SECTION', 'Intro', {
    children: [
      node('1:11', 'FRAME', 'Cover', { absoluteBoundingBox: at(0, 0) }),
      node('1:12', 'FRAME', 'Agenda', { absoluteBoundingBox: at(200, 0), children: [button, site, hover, text] }),
      node('1:13', 'FRAME', 'Old', { absoluteBoundingBox: at(400, 0), visible: false }),
    ],
  });
  const set = node('1:5', 'COMPONENT_SET', 'Button', {
    absoluteBoundingBox: at(0, 400),
    children: [node('1:51', 'COMPONENT', 'Type=Primary', { absoluteBoundingBox: at(0, 400) }), node('1:52', 'COMPONENT', 'Type=Quiet', { absoluteBoundingBox: at(120, 400) })],
  });
  const slide = (id: string, name: string, x: number) => node(id, 'FRAME', name, { absoluteBoundingBox: at(x, 1000, 960, 540), width: 960, height: 540 });
  const bundle = node('3:1', 'GROUP', 'Slides', { absoluteBoundingBox: at(0, 1000, 2000, 540), children: [slide('3:11', 'Intro slide', 0), slide('3:12', 'End slide', 1000)] });
  const poster = node('3:2', 'GROUP', 'Poster', { absoluteBoundingBox: at(0, 2000), width: 100, height: 50, children: [node('3:21', 'FRAME', 'Photo', { absoluteBoundingBox: at(0, 2000), width: 100, height: 50 }), node('3:22', 'TEXT', 'Title', { absoluteBoundingBox: at(0, 2000) })] });
  const board = node('4:1', 'FRAME', 'Deck', { absoluteBoundingBox: at(0, 0, 2100, 700), width: 2100, height: 700, children: [slide('4:11', 'One', 0), slide('4:12', 'Two', 1000), node('4:13', 'TEXT', 'Note', { absoluteBoundingBox: at(0, 0) })] });
  const three = node('0:3', 'PAGE', 'Three', { children: [bundle, poster, board] });
  const one = node('0:1', 'PAGE', 'One', { children: [section, node('1:2', 'FRAME', 'Notes', { absoluteBoundingBox: at(0, 200), children: [] }), node('1:3', 'TEXT', 'Label', { absoluteBoundingBox: at(0, 300) }), set] });
  const two = node('0:2', 'PAGE', 'Two', {
    children: [node('2:1', 'FRAME', 'Prices', { absoluteBoundingBox: at(0, 0), children: [node('2:2', 'FRAME', 'Table', { absoluteBoundingBox: at(10, 10, 20, 20) })] })],
  });
  const loaded: string[] = [];
  const root = { type: 'DOCUMENT', children: more ? [one, two, three] : [one, two], documentColorProfile: 'SRGB' };
  const link = (n: Fake, parent: unknown) => {
    n.parent = parent;
    all.set(n.id, n);
    if (n.type === 'PAGE') n.loadAsync = async () => loaded.push(n.id);
    for (const child of n.children || []) link(child, n);
  };
  for (const page of [one, two, three]) link(page, root);
  const open = more ? three : one;
  open.selection = selection.map((id) => all.get(id));
  vi.stubGlobal('figma', { root, currentPage: open, getNodeByIdAsync: async (id: string) => all.get(id) ?? null });
  return { loaded, all };
}

const list = async (scope: Scope, variants = false) => {
  const found = await framesHandlers['frames.list']({ scope, bounds: 'box', variants });
  return { names: found.layers.map((l) => l.name), found };
};

afterEach(() => vi.unstubAllGlobals());

describe('frames.list', () => {
  it('opens up a selected section and leaves out what is hidden', async () => {
    stubFigma(['1:1', '1:2']);
    const { names, found } = await list({ kind: 'selection' });
    expect(names).toEqual(['Cover', 'Agenda', 'Notes']);
    expect(found.skipped).toBe(1);
    expect(found.layers.map((l) => l.section)).toEqual(['Intro', 'Intro', '']);
  });
  it('takes any selected layer, not only frames', async () => {
    stubFigma(['1:3']);
    expect((await list({ kind: 'selection' })).names).toEqual(['Label']);
  });
  it('finds every frame of a page, and only frames', async () => {
    stubFigma();
    expect((await list({ kind: 'page', id: '', name: '', match: '' })).names).toEqual(['Cover', 'Agenda', 'Notes']);
    expect((await list({ kind: 'page', id: '0:2', name: 'Two', match: '' })).names).toEqual(['Prices']);
  });
  it('finds frames by name in the whole file and loads the pages first', async () => {
    const { loaded } = stubFigma();
    const { names, found } = await list({ kind: 'file', match: 'a*, prices' });
    expect(names).toEqual(['Agenda', 'Prices']);
    expect(found.layers.map((l) => l.pageAt)).toEqual([0, 1]);
    expect(loaded).toEqual(['0:1', '0:2']);
  });
  it('finds saved frames on any page and counts the missing ones', async () => {
    stubFigma();
    const { names, found } = await list({ kind: 'picked', ids: ['2:1', '9:9', '1:2'] });
    expect(names).toEqual(['Prices', 'Notes']);
    expect(found.missing).toEqual(['9:9']);
  });
  it('takes each variant by itself when asked to', async () => {
    stubFigma(['1:5']);
    expect((await list({ kind: 'selection' }, true)).names).toEqual(['Button-Primary', 'Button-Quiet']);
    expect((await list({ kind: 'selection' })).names).toEqual(['Button']);
  });
  it('takes each variant by rule too, by its full name', async () => {
    stubFigma();
    expect((await list({ kind: 'page', id: '', name: '', match: '' }, true)).names).toEqual(['Cover', 'Agenda', 'Notes', 'Button-Primary', 'Button-Quiet']);
    expect((await list({ kind: 'page', id: '', name: '', match: 'button-q*' }, true)).names).toEqual(['Button-Quiet']);
    const offers = await framesHandlers['frames.choices']({ ids: ['1:51', '1:52'], variants: true });
    expect(offers.map((c) => [c.scope.kind, c.count])).toEqual([['picked', 2], ['section', 2], ['page', 5]]);
  });
  it('tells sections apart by id, for variants in one too', async () => {
    stubFigma(['1:1', '1:2']);
    expect((await list({ kind: 'selection' })).found.layers.map((l) => l.sectionId)).toEqual(['1:1', '1:1', undefined]);
    const { all } = stubFigma();
    const [set, section] = [all.get('1:5') as Fake, all.get('1:1') as Fake];
    set.parent = section;
    expect((await list({ kind: 'picked', ids: ['1:51'] }, true)).found.layers[0]).toMatchObject({ name: 'Button-Primary', section: 'Intro', sectionId: '1:1' });
  });
  it('passes over what Place made, unless it is selected or there is nothing else', async () => {
    const page: Scope = { kind: 'page', id: '', name: '', match: '' };
    stubFigma(['1:2'], false, ['1:2']);
    const { names, found } = await list(page);
    expect([names, found.placed]).toEqual([['Cover', 'Agenda'], 1]);
    expect((await list({ kind: 'selection' })).names).toEqual(['Notes']);
    stubFigma([], false, ['1:2', '1:11', '1:12']);
    expect((await list(page)).names).toEqual(['Cover', 'Agenda', 'Notes']);
  });
  it('opens a group that holds only frames, by rule and in a selection', async () => {
    stubFigma(['3:1'], true);
    expect((await list({ kind: 'page', id: '', name: '', match: '' })).names).toEqual(['Intro slide', 'End slide', 'Deck']);
    expect((await list({ kind: 'selection' })).names).toEqual(['Intro slide', 'End slide']);
  });
  it('keeps a group of other things as one picture, and every group as one in batch export', async () => {
    stubFigma(['3:2'], true);
    expect((await list({ kind: 'selection' })).names).toEqual(['Poster']);
    stubFigma(['3:1'], true);
    expect((await list({ kind: 'selection' }, true)).names).toEqual(['Slides']);
  });
  it('offers the frames inside a frame that only holds pages', async () => {
    stubFigma(['4:1'], true);
    const { names, found } = await list({ kind: 'selection' });
    expect(names).toEqual(['Deck']);
    expect(found.inside).toEqual({ id: '4:1', name: 'Deck', count: 2 });
    expect((await list({ kind: 'section', id: '4:1', name: 'Deck', match: '' })).names).toEqual(['One', 'Two']);
    stubFigma(['3:2'], true);
    expect((await list({ kind: 'selection' })).found.inside).toBeUndefined();
  });
  it('says so when a saved page or section is gone', async () => {
    stubFigma();
    await expect(list({ kind: 'page', id: '7:7', name: 'Deck', match: '' })).rejects.toThrow('"Deck" is no longer in this file');
    await expect(list({ kind: 'section', id: '7:7', name: 'Intro', match: '' })).rejects.toThrow('"Intro" is no longer in this file');
  });
});

describe('frames.choices', () => {
  it('offers the section and the page the frames share', async () => {
    stubFigma();
    const choices = await framesHandlers['frames.choices']({ ids: ['1:11'] });
    expect(choices.map((c) => [c.scope.kind, c.count])).toEqual([
      ['picked', 1],
      ['section', 2],
      ['page', 3],
    ]);
  });
  it('offers the frame or group around the frames, and no rule that would miss one of them', async () => {
    stubFigma([], true);
    const kinds = async (ids: string[]) => (await framesHandlers['frames.choices']({ ids })).map((c) => [c.scope.kind, 'name' in c.scope ? c.scope.name : '', c.count]);
    expect(await kinds(['4:11', '4:12'])).toEqual([['picked', '', 2], ['section', 'Deck', 2]]);
    expect(await kinds(['3:11'])).toEqual([['picked', '', 1], ['page', 'Three', 3]]);
    expect(await kinds(['3:2'])).toEqual([['picked', '', 1]]);
  });
  it('offers no rule for frames from several pages', async () => {
    stubFigma();
    expect((await framesHandlers['frames.choices']({ ids: ['1:11', '2:1'] })).map((c) => c.scope.kind)).toEqual(['picked']);
  });
});

describe('frames.links', () => {
  it('reads text links and prototype clicks, and finds the frame of the set they lead to', async () => {
    stubFigma();
    const links = await framesHandlers['frames.links']({ id: '1:12', ids: ['1:12', '2:1'] });
    expect(links.jumps).toEqual([{ name: 'Table', frame: '2:1' }]);
    expect(links.hotspots).toEqual([
      { x: 10, y: 10, width: 40, height: 20, frame: '2:1' },
      { x: 10, y: 40, width: 40, height: 5, url: 'https://example.com' },
    ]);
  });
  it('drops clicks to frames that are not in the set', async () => {
    stubFigma();
    const links = await framesHandlers['frames.links']({ id: '1:12', ids: ['1:12'] });
    expect(links.jumps).toEqual([{ name: 'Table', frame: null }]);
    expect(links.hotspots.map((h) => h.url)).toEqual(['https://example.com']);
  });
});

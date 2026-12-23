// The jobs behind the panels, with the sandbox and the canvas replaced by stand-ins.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Slide } from '../lib/deck';
import type { OpenDeck } from '../lib/pptxread';
import type { SavedExport } from '../lib/saved';
import type { LayerInfo } from '../lib/types';
import { bookmarksFor, groupsOf, qualityLadder } from './jobs/combine';
import { placeSlides } from './jobs/deck';
import { pathGiver, type Steps } from './jobs/job';
import { runSaved } from './jobs/run';
import { SHOT_DEFAULTS, agePeeks, loadPeeks, portableShots } from './jobs/shots';

const { call } = vi.hoisted(() => ({ call: vi.fn() }));
vi.mock('../client', () => ({ client: { call } }));
vi.mock('./canvas', async (original) => ({ ...(await original<object>()), decode: async (bytes: Uint8Array) => ({ from: bytes[0] }) }));

const layer = (id: string, more: Partial<LayerInfo> = {}): LayerInfo => ({ id, name: `Frame ${id}`, width: 390, height: 844, x: 0, y: 0, page: 'Web', pageAt: 0, ...more });
const steps = (stopped = () => false): Steps => ({ start: () => undefined, step: () => undefined, stopped });

beforeEach(() => {
  call.mockReset();
});

describe('a PDF under a size limit', () => {
  const ladder = (mode: 'vector' | 'smaller' | 'flat', quality: number, density: number, limit = 5) => qualityLadder({ mode, quality, density, limit }).map((s) => [s.mode, s.quality, s.density]);
  it('is tried once without a limit', () => {
    expect(ladder('vector', 80, 2, 0)).toEqual([['vector', 80, 2]]);
  });
  it('starts from full quality when nothing was made smaller yet', () => {
    expect(ladder('vector', 30, 1)).toEqual([['vector', 30, 1], ['smaller', 80, 2], ['smaller', 70, 1.5], ['smaller', 60, 1.25], ['smaller', 50, 1], ['smaller', 40, 0.75]]);
  });
  it.each([['smaller', 95, 1], ['flat', 45, 3], ['smaller', 80, 2], ['flat', 20, 1]] as const)('only gets smaller from %s at %i, %i', (mode, quality, density) => {
    const tried = ladder(mode, quality, density) as Array<[string, number, number]>;
    expect(tried[0]).toEqual([mode, quality, density]);
    expect(tried.length).toBeGreaterThan(1);
    for (let i = 1; i < tried.length; i++) {
      expect(tried[i][0]).toBe(mode);
      expect(tried[i][1]).toBeLessThanOrEqual(tried[i - 1][1]);
      expect(tried[i][2]).toBeLessThanOrEqual(tried[i - 1][2]);
      expect(tried[i]).not.toEqual(tried[i - 1]);
    }
  });
});

describe('one file a section', () => {
  const inFlows = (id: string, page: string, pageAt: number, sectionId: string) => layer(id, { page, pageAt, section: 'Flows', sectionId });
  it('keeps two sections of one name apart, and says which page each is on', () => {
    const { by, groups } = groupsOf([inFlows('1', 'Web', 0, 's1'), inFlows('2', 'Phone', 1, 's2'), inFlows('3', 'Web', 0, 's1')]);
    expect(by).toBe('section');
    expect(groups.map((g) => [g.title, g.layers.map((l) => l.id)])).toEqual([['Flows, Web', ['1', '3']], ['Flows, Phone', ['2']]]);
  });
  it('keeps the name alone when both are on one page, and loose frames together', () => {
    const { groups } = groupsOf([inFlows('1', 'Web', 0, 's1'), layer('2'), inFlows('3', 'Web', 0, 's2'), layer('4', { page: 'Phone', pageAt: 1 })]);
    expect(groups.map((g) => [g.title, g.layers.length])).toEqual([['Flows', 1], ['', 2], ['Flows', 1]]);
  });
  it('tells pages of one name apart', () => {
    expect(groupsOf([layer('1'), layer('2', { pageAt: 3 })])).toMatchObject({ by: 'page', groups: [{ title: 'Web' }, { title: 'Web' }] });
    expect(groupsOf([layer('1'), layer('2')])).toMatchObject({ by: '', groups: [{ title: '' }] });
  });
  it('opens a new bookmark for each section, also when neighbours share a name', () => {
    const marks = bookmarksFor([inFlows('1', 'Web', 0, 's1'), inFlows('2', 'Web', 0, 's1'), inFlows('3', 'Web', 0, 's2'), layer('4')]);
    expect(marks.map((m) => [m.title, m.page, (m.children || []).length])).toEqual([['Flows', 0, 2], ['Flows', 2, 1], ['Frame 4', 3, 0]]);
  });
  it('gives files of one name a number', () => {
    const free = pathGiver();
    expect(['Flows.pdf', 'flows.pdf', 'Flows-3.pdf', 'Flows.pdf', 'Flows.pdf'].map(free)).toEqual(['Flows.pdf', 'flows-2.pdf', 'Flows-3.pdf', 'Flows-4.pdf', 'Flows-5.pdf']);
  });
});

describe('small copies of the screens', () => {
  const asked = () => call.mock.calls.map(([, p]) => (p as { id: string }).id);
  let shade = 0;
  const answer = () => call.mockImplementation(async () => ({ bytes: new Uint8Array([++shade]), width: 1, height: 1 }));

  it('are asked for once, also by two lists at the same time', async () => {
    answer();
    const screens = ['a1', 'a2'].map((id) => layer(id));
    await Promise.all([loadPeeks(screens), loadPeeks(screens)]);
    expect(asked().sort()).toEqual(['a1', 'a2']);
    await loadPeeks(screens);
    expect(asked()).toHaveLength(2);
  });
  it('are read again after an edit, and always for an export', async () => {
    answer();
    const screens = [layer('b1')];
    const before = (await loadPeeks(screens)).get('b1');
    agePeeks();
    const after = (await loadPeeks(screens)).get('b1');
    expect(after).not.toEqual(before);
    expect((await loadPeeks(screens, { fresh: true })).get('b1')).not.toEqual(after);
    expect(asked()).toHaveLength(3);
  });
  it('stop coming when nobody wants them, and come later when somebody does', async () => {
    answer();
    const screens = Array.from({ length: 9 }, (_, i) => layer(`c${i}`));
    let wanted = true;
    await loadPeeks(screens, { each: () => (wanted = false), wanted: () => wanted });
    expect(asked().length).toBeLessThan(6);
    expect((await loadPeeks(screens)).size).toBe(9);
  });
});

describe('settings kept for the next file', () => {
  it('leave out what belongs to this one', () => {
    const mine = { ...SHOT_DEFAULTS, frame: 'dark' as const, from: { row: 2 }, backdrop: { kind: 'layer' as const, id: '1:2', name: 'Photo' } };
    expect(portableShots(mine)).toEqual({ ...SHOT_DEFAULTS, frame: 'dark', from: {} });
  });
});

describe('a saved export', () => {
  const entry: SavedExport = { id: 'mb1', name: 'Deck', scope: { kind: 'file', match: '' }, order: 'canvas', arranged: [], skip: [], tool: 'combine', options: {}, runs: 0, lastRun: null, seen: [] };
  it('makes nothing when Stop is pressed while it looks for its frames', async () => {
    let stopped = false;
    call.mockImplementation(async () => {
      stopped = true;
      return { layers: [layer('1')], skipped: 0, p3: false };
    });
    const { result } = await runSaved(entry, 'File', steps(() => stopped), '');
    expect(result).toMatchObject({ files: [], made: 0, failed: [] });
    expect(call).toHaveBeenCalledTimes(1);
  });
});

describe('a deck with a damaged picture', () => {
  it('is placed without it, and says how many are missing', async () => {
    vi.stubGlobal('Image', class {
      onerror: () => void = () => undefined;
      set src(_url: string) {
        setTimeout(() => this.onerror());
      }
    });
    const placed: Array<{ images: object }> = [];
    call.mockImplementation(async (method: string, p: { images: object }) => {
      if (method === 'deck.fonts') return {};
      if (method === 'deck.start') return { page: '0:1', x: 0, y: 0 };
      if (method === 'deck.slide') placed.push(p);
      return '9:9';
    });
    const picture = { name: 'Logo', x: 0, y: 0, width: 10, height: 10, turn: 0, flipX: false, flipY: false, shape: { kind: 'box', radius: [0, 0, 0, 0] }, fill: { kind: 'picture', media: 'a.png', crop: { left: 0, top: 0, right: 0, bottom: 0 }, alpha: 1, tint: null }, stroke: null, shadow: null, text: null, items: null };
    const slide = { name: 'One', hidden: false, background: null, items: [picture] } as unknown as Slide;
    const deck = { width: 960, height: 540, slides: [slide, slide], media: () => new Uint8Array([1, 2, 3]) } as unknown as OpenDeck;
    const done = await placeSlides({ deck, slides: [{ slide, number: 1 }, { slide, number: 2 }], width: 1920, steps: steps() });
    expect(done).toEqual({ placed: 2, failed: [], unread: 1 });
    expect(placed.map((p) => p.images)).toEqual([{}, {}]);
    vi.unstubAllGlobals();
  });
});

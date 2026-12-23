import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Ran, SavedExport } from '../lib/saved';
import { exportNode, type Exportable } from './common.main';
import { savedHandlers } from './saved.main';

const entry = (id: string, name: string): SavedExport => ({ id, name, scope: { kind: 'file', match: '' }, order: 'canvas', arranged: [], skip: [], tool: 'combine', options: {}, runs: 0, lastRun: null, seen: [] });

describe('saved exports in the file', () => {
  const data = new Map<string, string>();
  let relaunch: Record<string, string> = {};
  beforeEach(() => {
    data.clear();
    relaunch = {};
    vi.stubGlobal('figma', {
      root: {
        getPluginDataKeys: () => Array.from(data.keys()),
        getPluginData: (key: string) => data.get(key) || '',
        setPluginData: (key: string, value: string) => (value === '' ? data.delete(key) : data.set(key, value)),
        setRelaunchData: (value: Record<string, string>) => (relaunch = value),
      },
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('gives each saved export an entry of its own, oldest first', () => {
    data.set('other', 'x');
    savedHandlers['saved.put']({ entry: entry('mb2', 'Second') });
    savedHandlers['saved.put']({ entry: entry('mb1', 'First') });
    expect(Array.from(data.keys()).sort()).toEqual(['other', 'saved-export:mb1', 'saved-export:mb2']);
    expect(savedHandlers['saved.list']().map((e) => e.name)).toEqual(['First', 'Second']);
    expect(relaunch).toEqual({ saved: '' });
  });
  it('replaces and removes one without touching the others', () => {
    savedHandlers['saved.put']({ entry: entry('mb1', 'First') });
    savedHandlers['saved.put']({ entry: entry('mb2', 'Second') });
    expect(savedHandlers['saved.put']({ entry: entry('mb1', 'Renamed') }).map((e) => e.name)).toEqual(['Renamed', 'Second']);
    expect(savedHandlers['saved.remove']({ id: 'mb1' }).map((e) => e.name)).toEqual(['Second']);
    expect(savedHandlers['saved.remove']({ id: 'mb2' })).toEqual([]);
    expect(relaunch).toEqual({});
  });
  it('counts a run in the export as it is now, and brings back none that was deleted', () => {
    const ran: Ran = { id: 'mb1', seen: [['1:2', 10, 10, 'Cover']], missing: [], lastRun: { at: 5, files: 2, size: 10 } };
    savedHandlers['saved.put']({ entry: entry('mb1', 'First') });
    savedHandlers['saved.put']({ entry: { ...entry('mb1', 'Renamed meanwhile'), runs: 3 } });
    expect(savedHandlers['saved.ran'](ran)).toMatchObject([{ name: 'Renamed meanwhile', runs: 4, lastRun: { at: 5, files: 2, size: 10 } }]);
    savedHandlers['saved.remove']({ id: 'mb1' });
    expect(savedHandlers['saved.ran'](ran)).toEqual([]);
    expect(data.size).toBe(0);
  });
  it('skips an entry it cannot read and keeps the rest', () => {
    data.set('saved-export:bad', '{');
    savedHandlers['saved.put']({ entry: entry('mb1', 'First') });
    expect(savedHandlers['saved.list']().map((e) => e.name)).toEqual(['First']);
  });
  it('says so when a set is too long to save', () => {
    const ids = Array.from({ length: 20000 }, (_, i) => `${i}:${i}`);
    expect(() => savedHandlers['saved.put']({ entry: { ...entry('mb1', 'Huge'), scope: { kind: 'picked', ids } } })).toThrow('more frames than one saved export can list');
    expect(data.size).toBe(0);
  });
});

describe('a layer that never finishes', () => {
  afterEach(() => vi.useRealTimers());
  const node = (exportAsync: () => Promise<Uint8Array>) => ({ name: 'Blurry', visible: true, absoluteBoundingBox: { x: 0, y: 0, width: 10, height: 10 }, exportAsync }) as unknown as Exportable;

  it('is given up on after a while, with its name', async () => {
    vi.useFakeTimers();
    const result = exportNode(node(() => new Promise(() => undefined)), { format: 'PDF', bounds: 'box' });
    const caught = expect(result).rejects.toThrow('"Blurry" was still exporting after 90 seconds');
    await vi.advanceTimersByTimeAsync(90000);
    await caught;
  });
  it('leaves no timer behind when it does finish', async () => {
    vi.useFakeTimers();
    await exportNode(node(async () => new Uint8Array(3)), { format: 'PDF', bounds: 'box' });
    expect(vi.getTimerCount()).toBe(0);
    await expect(exportNode(node(() => Promise.reject(new Error('no'))), { format: 'PDF', bounds: 'box' })).rejects.toThrow('Figma could not export "Blurry"');
    expect(vi.getTimerCount()).toBe(0);
  });
});

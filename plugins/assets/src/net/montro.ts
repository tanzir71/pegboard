// The Montro client: its index, word list, drawings and logos, read from the library's own site.
// Only files are asked for. A search runs in the panel over the word list, so what is typed never leaves it.
import { MONTRO_BASE, montroFileUrl, montroLogoUrl, parseMontroIndex, parseMontroLogos, readDrawings, readLogoPaths, type MontroIndex, type MontroLogoGroup, type MontroLook, type MontroPart } from '../lib/montro';
import { prepareSearch, readWords, type SearchIndex } from '../lib/montroSearch';
import { NetError, fetchJson } from './http';

const HOST = 'tanzir71.github.io';
/** Files asked for at once. */
const LANES = 6;

/** Runs `load` once and keeps the answer for the life of the panel. A failure is not kept, so it can be tried again. */
function once<T>(load: () => Promise<T>): () => Promise<T> {
  let running: Promise<T> | null = null;
  return () => {
    if (!running) {
      running = load();
      running.catch(() => (running = null));
    }
    return running;
  };
}

async function read<T>(url: string, parse: (json: unknown) => T): Promise<T> {
  const json = await fetchJson(url, HOST);
  try {
    return parse(json);
  } catch (err) {
    throw new NetError(err instanceof Error ? err.message : `${HOST} sent an answer this plugin cannot read.`, 'format');
  }
}

export const loadMontroIndex: () => Promise<MontroIndex> = once(() => read(`${MONTRO_BASE}/index.json`, parseMontroIndex));

export const loadMontroSearch: () => Promise<SearchIndex> = once(async () => {
  const index = await loadMontroIndex();
  const home = new Map<string, { category: string; made: boolean }>();
  for (const c of index.categories) {
    for (const name of c.drawn) home.set(name, { category: c.title, made: false });
    for (const name of c.made) home.set(name, { category: c.title, made: true });
  }
  return prepareSearch(await read(`${MONTRO_BASE}/words.json`, (json) => readWords(json, (name) => home.get(name) || null)));
});

export const loadMontroLogos: () => Promise<MontroLogoGroup[]> = once(() => read(`${MONTRO_BASE}/logos/index.json`, parseMontroLogos));

/** Files by address: what they hold, once loaded. */
const files = new Map<string, Record<string, unknown>>();
const loading = new Map<string, Promise<void>>();

function loadFile(url: string, parse: (json: unknown) => Record<string, unknown>): Promise<void> {
  if (files.has(url)) return Promise.resolve();
  let running = loading.get(url);
  if (!running) {
    running = read(url, parse).then(
      (held) => {
        files.set(url, held);
        loading.delete(url);
      },
      (err: unknown) => {
        loading.delete(url);
        throw err;
      },
    );
    loading.set(url, running);
  }
  return running;
}

/** Loads several files a few at a time, calling `onLoaded` after each. Rejects with the first failure once the rest are in. */
async function loadAll(urls: ReadonlyArray<string>, parse: (json: unknown) => Record<string, unknown>, onLoaded: () => void): Promise<void> {
  const todo = urls.filter((url, i) => !files.has(url) && urls.indexOf(url) === i);
  let next = 0;
  let failure: unknown = null;
  const lane = async () => {
    while (next < todo.length) {
      try {
        await loadFile(todo[next++], parse);
        onLoaded();
      } catch (err) {
        failure = failure || err;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(LANES, todo.length) }, lane));
  if (failure) throw failure;
}

export function montroDrawing(index: MontroIndex, look: MontroLook, name: string): MontroPart[] | undefined {
  const file = index.file.get(name);
  return file ? (files.get(montroFileUrl(look, file))?.[name] as MontroPart[] | undefined) : undefined;
}

export function loadMontroDrawings(index: MontroIndex, look: MontroLook, names: ReadonlyArray<string>, onLoaded: () => void): Promise<void> {
  const wanted = names.map((name) => index.file.get(name)).filter((file): file is string => file !== undefined);
  return loadAll(wanted.map((file) => montroFileUrl(look, file)), readDrawings, onLoaded);
}

export const montroLogoPath = (group: string, slug: string): string | undefined => files.get(montroLogoUrl(group))?.[slug] as string | undefined;

export const loadMontroLogoPaths = (groups: ReadonlyArray<string>, onLoaded: () => void): Promise<void> => loadAll(groups.map(montroLogoUrl), readLogoPaths, onLoaded);

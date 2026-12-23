// Icon previews for the grids: loaded a page at a time and kept for the life of the panel, so nothing is asked for twice.
import { isAborted, fetchJson } from '../net/http';
import { cachedPreview as cachedSingle, loadPreview } from '../net/iconify';
import { batchIds, batchUrl, readBatch, type Batch } from './iconData';

const HOST = 'api.iconify.design';
/** Batch requests in flight at once. A search over every set makes at most one per set. */
const LANES = 4;

const cache = new Map<string, string | null>();

/** The SVG, null when the service has no such icon, or undefined when it has not been loaded. */
export function cachedPreview(id: string): string | null | undefined {
  const hit = cache.get(id);
  return hit !== undefined ? hit : cachedSingle(id);
}

async function loadBatch(batch: Batch, signal: AbortSignal): Promise<void> {
  const read = readBatch(await fetchJson(batchUrl(batch), HOST, signal), batch);
  for (const name of batch.names) {
    const id = `${batch.prefix}:${name}`;
    if (name in read) cache.set(id, read[name]);
    else await loadPreview(id, signal);
  }
}

/** Loads the previews that are not known yet. Calls `onLoaded` after each batch. Returns how many could not be loaded. */
export async function loadPreviews(ids: ReadonlyArray<string>, signal: AbortSignal, onLoaded: () => void): Promise<number> {
  const batches = batchIds(ids.filter((id) => cachedPreview(id) === undefined));
  let cursor = 0;
  const lane = async () => {
    while (cursor < batches.length && !signal.aborted) {
      const batch = batches[cursor++];
      try {
        await loadBatch(batch, signal);
      } catch (err) {
        if (isAborted(err)) return;
      }
      if (!signal.aborted) onLoaded();
    }
  };
  await Promise.all(Array.from({ length: Math.min(LANES, batches.length) }, lane));
  return ids.filter((id) => cachedPreview(id) === undefined).length;
}

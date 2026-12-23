// The Iconify client: search, set details and SVGs, fetched from the UI. URL building and parsing live in lib/iconify.ts.
import { collectionsUrl, iconSvgUrl, parseCollections, parseSearch, searchUrl, type CollectionInfo, type SearchResult, type SvgOptions } from '../lib/iconify';
import { sanitizeSvg } from '../lib/svg';
import { NetError, fetchJson, fetchText, isMissing } from './http';

const HOST = 'api.iconify.design';

export async function searchIcons(query: string, prefixes: ReadonlyArray<string>, limit: number, signal?: AbortSignal): Promise<SearchResult> {
  const url = searchUrl(query, prefixes, limit);
  if (!url) return { icons: [], total: 0, more: false };
  try {
    return parseSearch(await fetchJson(url, HOST, signal), prefixes);
  } catch (err) {
    if (err instanceof NetError) throw err;
    throw new NetError(err instanceof Error ? err.message : `${HOST} sent an answer this plugin cannot read.`, 'format');
  }
}

/** One icon as cleaned SVG text, at the asked height and colour. */
export async function loadIconSvg(id: string, options: SvgOptions, signal?: AbortSignal): Promise<string> {
  const url = iconSvgUrl(id, options);
  if (!url) throw new NetError('That icon name is not valid.', 'format');
  const svg = sanitizeSvg(await fetchText(url, HOST, signal));
  if (!svg) throw new NetError(`${HOST} sent something that is not an SVG.`, 'format');
  return svg;
}

// Previews are kept for the life of the panel: the same icon is never fetched twice. null means the service has no such icon.
const previews = new Map<string, string | null>();

export function cachedPreview(id: string): string | null | undefined {
  return previews.get(id);
}

/** The icon as the service stores it, with currentColor left in so it takes the panel's text colour. */
export async function loadPreview(id: string, signal?: AbortSignal): Promise<string | null> {
  const hit = previews.get(id);
  if (hit !== undefined) return hit;
  try {
    const svg = await loadIconSvg(id, {}, signal);
    previews.set(id, svg);
    return svg;
  } catch (err) {
    if (!isMissing(err)) throw err;
    previews.set(id, null);
    return null;
  }
}

const collections = new Map<string, Record<string, CollectionInfo>>();

/** Name, size and licence of each set as the service reports them today. */
export async function loadCollections(prefixes: ReadonlyArray<string>, signal?: AbortSignal): Promise<Record<string, CollectionInfo>> {
  const key = prefixes.join(',');
  const hit = collections.get(key);
  if (hit) return hit;
  const url = collectionsUrl(prefixes);
  if (!url) return {};
  const info = parseCollections(await fetchJson(url, HOST, signal), prefixes);
  collections.set(key, info);
  return info;
}

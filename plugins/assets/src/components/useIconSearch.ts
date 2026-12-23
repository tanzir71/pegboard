// Search state for the Iconify panels, kept apart from any markup:
// debounced query, stale requests cancelled, results merged with local matches, previews loaded a page at a time.
import { useEffect, useMemo, useState } from 'preact/hooks';
import { iconTitle } from '../lib/iconify';
import { isAborted } from '../net/http';
import { searchIcons } from '../net/iconify';
import { bodySvg } from './glyph';
import { errorText, useDebounced } from './hooks';
import { cachedPreview, loadPreviews } from './previews';

export interface Hit {
  /** "lucide:arrow-up-right" */
  id: string;
  /** For tooltips: "Arrow up right", or "France" for a flag. */
  title: string;
  /** Set for an icon bundled with the plugin: its SVG body on a square grid. It needs no request to draw or insert. */
  body?: string;
  grid?: number;
}

/** Results known without asking the service: country flags by name, and the bundled starter icons. Listed first. */
export type LocalSearch = (query: string, prefixes: ReadonlyArray<string>, limit: number) => Hit[];

export interface SearchOptions {
  local?: LocalSearch;
  /** Changes when `local` would answer differently for the same query and sets, so the results are worked out again. */
  localKey?: string;
  /** Says which results from the service to keep. */
  keep?: (id: string) => boolean;
}

export interface IconSearch {
  status: 'idle' | 'loading' | 'ok' | 'error';
  /** The query the results are for, after the typing pause. */
  query: string;
  /** Results that can be drawn or are still loading. Icons the service turns out not to have are left out. */
  hits: Hit[];
  /** True when asking for a longer page may find more. */
  more: boolean;
  /** A sentence to show when the search itself failed. Local matches may still be listed. */
  error: string;
  /** Previews the service did not send, for a reason other than "no such icon". */
  failedPreviews: number;
  /** The SVG for a result, 1em tall with currentColor intact. Undefined while it loads. */
  preview: (hit: Hit) => string | undefined;
  showMore: () => void;
  retry: () => void;
}

export const PAGE = 48;
const MAX_RESULTS = 288;
const DEBOUNCE_MS = 300;

interface Found {
  status: IconSearch['status'];
  hits: Hit[];
  more: boolean;
  error: string;
}

const bundled = new Map<string, string>();

function bundledPreview(hit: Hit): string | undefined {
  if (hit.body === undefined) return undefined;
  let svg = bundled.get(hit.id);
  if (svg === undefined) {
    svg = bodySvg(hit.body, hit.grid || 24);
    bundled.set(hit.id, svg);
  }
  return svg;
}

export function useIconSearch(rawQuery: string, prefixes: ReadonlyArray<string>, ready: boolean, options: SearchOptions = {}): IconSearch {
  const query = useDebounced(rawQuery, DEBOUNCE_MS).trim();
  const prefixKey = prefixes.join(',');
  const searchKey = `${query}|${prefixKey}|${options.localKey || ''}`;
  // The page length belongs to one search. A new query or set starts again from the first page.
  const [page, setPage] = useState({ key: '', limit: PAGE });
  const limit = page.key === searchKey ? page.limit : PAGE;
  const [attempt, setAttempt] = useState(0);
  const [found, setFound] = useState<Found>({ status: 'idle', hits: [], more: false, error: '' });

  useEffect(() => {
    if (!ready) return;
    // One more than fits says whether there is a next page.
    const local = options.local ? options.local(query, prefixes, limit + 1) : [];
    const known = local.slice(0, limit);
    if (query === '') {
      setFound({ status: known.length > 0 ? 'ok' : 'idle', hits: known, more: local.length > limit && limit < MAX_RESULTS, error: '' });
      return;
    }
    const ctrl = new AbortController();
    setFound((prev) => ({ status: 'loading', hits: prev.hits, more: false, error: '' }));
    searchIcons(query, prefixes, limit, ctrl.signal).then(
      (res) => {
        const seen = new Set(known.map((h) => h.id));
        const keep = options.keep;
        const remote = res.icons.filter((icon) => !seen.has(icon.id) && (!keep || keep(icon.id))).map((icon) => ({ id: icon.id, title: iconTitle(icon.name) }));
        setFound({ status: 'ok', hits: known.concat(remote), more: res.more && limit < MAX_RESULTS, error: '' });
      },
      (err: unknown) => {
        if (isAborted(err)) return;
        setFound({ status: 'error', hits: known, more: false, error: errorText(err) });
      },
    );
    // A newer query or an unmount cancels this request, so a slow answer can never replace a newer one.
    return () => ctrl.abort();
  }, [ready, searchKey, limit, attempt]);

  const remoteIds = useMemo(() => found.hits.filter((h) => h.body === undefined).map((h) => h.id), [found.hits]);
  const idKey = remoteIds.join('|');
  const [, redraw] = useState(0);
  const [failedPreviews, setFailedPreviews] = useState(0);

  useEffect(() => {
    setFailedPreviews(0);
    if (remoteIds.length === 0) return;
    const ctrl = new AbortController();
    loadPreviews(remoteIds, ctrl.signal, () => redraw((n) => n + 1)).then((failed) => {
      if (!ctrl.signal.aborted) setFailedPreviews(failed);
    });
    return () => ctrl.abort();
  }, [idKey, attempt]);

  return {
    status: found.status,
    query,
    hits: found.hits.filter((h) => h.body !== undefined || cachedPreview(h.id) !== null),
    more: found.more,
    error: found.error,
    failedPreviews,
    preview: (hit) => bundledPreview(hit) || cachedPreview(hit.id) || undefined,
    showMore: () => setPage({ key: searchKey, limit: Math.min(MAX_RESULTS, limit + PAGE) }),
    retry: () => setAttempt((n) => n + 1),
  };
}

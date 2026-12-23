// Pictures of layers, asked for in small batches and kept while the panel is open.
import { useEffect, useRef, useState } from 'preact/hooks';
import { client } from '../../client';

const BATCH = 8;
/** Sharp on a high-density screen at the sizes used here. */
const SIZE = 320;

/** Object URLs by layer id. Layers change when a component is made, so a new `version` starts over. */
export function useThumbs(ids: ReadonlyArray<string>, version: unknown = 0): Record<string, string> {
  const [store, setStore] = useState<{ version: unknown; urls: Record<string, string> }>({ version, urls: {} });
  const urls = store.version === version ? store.urls : {};
  const made = useRef<string[]>([]);
  useEffect(
    () => () => {
      for (const url of made.current) URL.revokeObjectURL(url);
    },
    [],
  );
  const wanted = ids.filter((id) => urls[id] === undefined);

  useEffect(() => {
    if (wanted.length === 0) return;
    let alive = true;
    const batch = wanted.slice(0, BATCH);
    client.call('components.thumbs', { ids: batch, size: SIZE }).then(
      (found) => {
        if (!alive) return;
        const next = { ...urls };
        // '' marks a layer without a picture, so it is not asked for again.
        for (const id of batch) next[id] = '';
        for (const thumb of found) {
          next[thumb.id] = URL.createObjectURL(new Blob([thumb.bytes as unknown as ArrayBuffer]));
          made.current.push(next[thumb.id]);
        }
        setStore({ version, urls: next });
      },
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, [wanted.slice(0, BATCH).join(), version]);

  return urls;
}

/** How sure a match is, in words a badge has room for. */
export const percent = (sure: number): string => `${Math.round(sure * 100)}%`;

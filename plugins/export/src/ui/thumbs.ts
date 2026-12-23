// Small pictures of the listed layers, for the rows of a panel. They load a few at a time, so a long list
// fills in from the top instead of waiting for every export.
import { useEffect, useRef, useState } from 'preact/hooks';
import { client } from '../client';
import { asBytes } from './bytes';

/** Twice the tile, so the picture is sharp on a high-density screen. */
const THUMB_PX = 64;
const PER_CALL = 12;

export interface Sized {
  id: string;
  width: number;
  height: number;
}

const keyOf = (layer: Sized) => `${layer.id}:${layer.width}x${layer.height}`;

/**
 * Object URLs by layer id. `round` is any number: change it to draw the pictures again after the layers were edited.
 * `size` is the longer side in px; a panel uses one size for its whole life.
 */
export function useThumbs(layers: ReadonlyArray<Sized>, round = 0, size = THUMB_PX): Record<string, string> {
  const [urls, setUrls] = useState<Record<string, string>>({});
  const made = useRef(new Map<string, string>());
  const lastRound = useRef(round);
  const key = layers.map(keyOf).join('|');

  useEffect(() => {
    let alive = true;
    if (lastRound.current !== round) {
      lastRound.current = round;
      made.current.forEach((url) => URL.revokeObjectURL(url));
      made.current.clear();
    }
    const publish = () => {
      const next: Record<string, string> = {};
      for (const layer of layers) {
        const url = made.current.get(keyOf(layer));
        if (url) next[layer.id] = url;
      }
      setUrls(next);
    };
    publish();
    const wanted = layers.filter((layer) => !made.current.has(keyOf(layer)));
    (async () => {
      for (let i = 0; i < wanted.length; i += PER_CALL) {
        const group = wanted.slice(i, i + PER_CALL);
        const thumbs = await client.call('layers.thumbs', { ids: group.map((l) => l.id), size });
        if (!alive) return;
        for (const thumb of thumbs) {
          const layer = group.find((l) => l.id === thumb.id);
          if (!layer || made.current.has(keyOf(layer))) continue;
          made.current.set(keyOf(layer), URL.createObjectURL(new Blob([asBytes(thumb.bytes) as BlobPart], { type: 'image/png' })));
        }
        publish();
      }
    })().catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [key, round]);

  useEffect(
    () => () => {
      made.current.forEach((url) => URL.revokeObjectURL(url));
      made.current.clear();
    },
    [],
  );
  return urls;
}

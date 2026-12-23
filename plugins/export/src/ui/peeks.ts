// Small copies of the picked frames for previews. They fill in one by one.
import { useEffect, useMemo, useState } from 'preact/hooks';
import type { LayerInfo } from '../lib/types';
import { agePeeks, loadPeeks, readyPeeks } from './jobs/shots';
import type { Pictures } from './shotart';

export function usePeeks(layers: ReadonlyArray<LayerInfo>): { pictures: Pictures; round: string } {
  const [count, setCount] = useState(0);
  const [visit, setVisit] = useState(0);
  const key = layers.map((l) => `${l.id}:${l.width}x${l.height}`).join('|');
  useEffect(() => {
    // Back from the canvas, the pictures are read again: a screen may have been edited there.
    const back = () => setVisit((n) => n + 1);
    window.addEventListener('blur', agePeeks);
    window.addEventListener('focus', back);
    return () => {
      window.removeEventListener('blur', agePeeks);
      window.removeEventListener('focus', back);
    };
  }, []);
  useEffect(() => {
    let alive = true;
    const more = () => {
      if (alive) setCount((n) => n + 1);
    };
    loadPeeks(layers, { each: more, wanted: () => alive }).then(more);
    return () => {
      alive = false;
    };
  }, [key, visit]);
  /** Changes with every picture that arrives. */
  const round = `${count}|${key}`;
  const pictures = useMemo(() => readyPeeks(layers), [round]);
  return { pictures, round };
}

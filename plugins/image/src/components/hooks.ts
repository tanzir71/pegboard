// Hooks shared by the panels.
import { useEffect, useRef, useState } from 'preact/hooks';
import { useSelection } from '@ofp/kit';
import { client } from '../client';
import type { PixelSource } from '../sandbox/pixels';
import type { ImageLayer } from '../tools/filters.main';
import { decode, errorText } from './canvas';

/** The selected layer, read as pixels and decoded. */
export interface LoadedSource extends Omit<PixelSource, 'bytes'> {
  bytes: Uint8Array;
  mime: string;
  /** The image at its full pixel size. */
  canvas: HTMLCanvasElement;
}

/** The images among the selected layers, the one that is shown, and what is known about it. */
export interface Images {
  state: SourceState;
  list: ImageLayer[];
  /** Selected layers without an image fill. They are left alone when there are images. */
  others: number;
  index: number;
  show: (index: number) => void;
  /** Note that layers now do, or no longer do, show an image this tool made. */
  mark: (nodeIds: ReadonlyArray<string>, filtered: boolean) => void;
}

/**
 * Reads the selected images one at a time: the first, then whichever is asked for. A selection without any image fill
 * is read as a picture of its first layer. While another one loads the last one stays, so the panel does not flash.
 */
export function useImages(): Images {
  const selection = useSelection();
  const [found, setFound] = useState<{ list: ImageLayer[]; others: number }>({ list: [], others: 0 });
  const [index, setIndex] = useState(0);
  const [state, setState] = useState<SourceState>({ status: 'empty' });
  const token = useRef(0);

  const load = async (id: number, nodeId?: string) => {
    try {
      const raw = await (nodeId ? client.call('filters.read', { nodeId }) : client.call('filters.read'));
      const decoded = await decode(raw.bytes);
      if (token.current === id) setState({ status: 'ready', source: { ...raw, bytes: decoded.bytes, mime: decoded.mime, canvas: decoded.canvas } });
    } catch (e) {
      if (token.current === id) setState({ status: 'error', message: errorText(e) });
    }
  };

  useEffect(() => {
    const id = ++token.current;
    setIndex(0);
    if (selection.count === 0) {
      setFound({ list: [], others: 0 });
      setState({ status: 'empty' });
      return;
    }
    setState({ status: 'loading' });
    client.call('filters.list').then(
      (result) => {
        if (token.current !== id) return;
        setFound({ list: result.images, others: result.others });
        void load(id, result.images[0] && result.images[0].nodeId);
      },
      (e: unknown) => token.current === id && setState({ status: 'error', message: errorText(e) }),
    );
  }, [selection]);

  return {
    state,
    list: found.list,
    others: found.others,
    index,
    show: (next) => {
      const layer = found.list[next];
      if (!layer || next === index) return;
      setIndex(next);
      void load(++token.current, layer.nodeId);
    },
    mark: (nodeIds, filtered) => {
      const has = new Set(nodeIds);
      setFound({ ...found, list: found.list.map((layer) => (has.has(layer.nodeId) ? { ...layer, filtered } : layer)) });
    },
  };
}

export type SourceState = { status: 'empty' } | { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; source: LoadedSource };

/** Reads the first selected layer through the given handler, again each time the selection changes. */
export function useSource(method: 'trace.read' | 'filters.read'): SourceState {
  const selection = useSelection();
  const [state, setState] = useState<SourceState>({ status: 'empty' });
  const token = useRef(0);
  useEffect(() => {
    const id = ++token.current;
    if (selection.count === 0) {
      setState({ status: 'empty' });
      return;
    }
    setState({ status: 'loading' });
    const read: Promise<PixelSource> = method === 'trace.read' ? client.call('trace.read') : client.call('filters.read');
    read
      .then(async (raw) => {
        const decoded = await decode(raw.bytes);
        if (token.current === id) setState({ status: 'ready', source: { ...raw, bytes: decoded.bytes, mime: decoded.mime, canvas: decoded.canvas } });
      })
      .catch((e: unknown) => {
        if (token.current === id) setState({ status: 'error', message: errorText(e) });
      });
  }, [selection]);
  return state;
}

/** A blob: address for some data, released when the data changes or the panel closes. Empty while there is no data. */
export function useObjectUrl(data: Uint8Array | string | null, mime: string): string {
  const [url, setUrl] = useState('');
  useEffect(() => {
    if (data === null) {
      setUrl('');
      return;
    }
    const next = URL.createObjectURL(new Blob([data as BlobPart], { type: mime }));
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [data, mime]);
  return url;
}

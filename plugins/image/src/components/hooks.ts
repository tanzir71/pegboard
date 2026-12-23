// Hooks shared by the panels.
import { useEffect, useRef, useState } from 'preact/hooks';
import { useSelection } from '@ofp/kit';
import { client } from '../client';
import type { PixelSource } from '../sandbox/pixels';
import { decode, errorText } from './canvas';

/** The selected layer, read as pixels and decoded. */
export interface LoadedSource extends Omit<PixelSource, 'bytes'> {
  bytes: Uint8Array;
  mime: string;
  /** The image at its full pixel size. */
  canvas: HTMLCanvasElement;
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

// Hooks the panels of this suite share.
import { useSelection } from '@ofp/kit';
import type { SelectionInfo } from '@ofp/shared';
import { useEffect, useRef, useState } from 'preact/hooks';
import { sortPages, type PageOrder } from '../lib/order';
import type { LayerInfo } from '../lib/types';
import { byIds, moveItem } from './logic';

export interface OnSelectionOptions {
  /** Any number. Change it to ask again after the layers were edited, which does not change the selection. */
  round?: number;
  /** Return true for a selection that should not replace the list, such as one this plugin made itself. */
  skip?: (selection: SelectionInfo) => boolean;
}

/** Ask the sandbox again every time the selection changes. Returns null until the first answer. */
export function useOnSelection<T>(load: () => Promise<T>, options: OnSelectionOptions = {}): { value: T | null; error: string } {
  const selection = useSelection();
  const [value, setValue] = useState<T | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (options.skip && options.skip(selection)) return undefined;
    let alive = true;
    load().then(
      (next) => {
        if (!alive) return;
        setValue(next);
        setError('');
      },
      (err: Error) => alive && setError(err.message),
    );
    return () => {
      alive = false;
    };
  }, [selection, options.round]);
  return { value, error };
}

export interface TaskState {
  busy: boolean;
  done: number;
  total: number;
  /** What is being worked on right now, for the readout. */
  label: string;
}

const IDLE: TaskState = { busy: false, done: 0, total: 0, label: '' };

/** Progress and a stop flag for a loop of bridge calls. The loop checks `stopped()` between items. */
export function useTask() {
  const [state, setState] = useState<TaskState>(IDLE);
  const stop = useRef(false);
  // Leaving the panel stops the loop at its next item.
  useEffect(
    () => () => {
      stop.current = true;
    },
    [],
  );
  return {
    state,
    progress: state.total > 0 ? state.done / state.total : 0,
    start(total: number, label = '') {
      stop.current = false;
      setState({ busy: true, done: 0, total, label });
    },
    step(done: number, label: string) {
      setState((s) => ({ busy: true, done, total: s.total, label }));
    },
    finish() {
      setState(IDLE);
    },
    stop() {
      stop.current = true;
    },
    stopped: () => stop.current,
  };
}

/** A blob URL for bytes, for an <img>. Released when the bytes change or the panel closes. */
export function useObjectUrl(bytes: Uint8Array | null, mime: string): string {
  const [url, setUrl] = useState('');
  useEffect(() => {
    if (!bytes) {
      setUrl('');
      return undefined;
    }
    const next = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mime }));
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [bytes, mime]);
  return url;
}

/** Which rows of a list are ticked. Rows start ticked, and a row that joins the list later is ticked too. */
export function usePicked(ids: ReadonlyArray<string>) {
  const [off, setOff] = useState<ReadonlyArray<string>>([]);
  const picked = ids.filter((id) => off.indexOf(id) === -1);
  return {
    picked,
    all: ids.length > 0 && picked.length === ids.length,
    isOn: (id: string) => off.indexOf(id) === -1,
    set(id: string, on: boolean) {
      setOff(on ? off.filter((x) => x !== id) : off.concat(id));
    },
    setAll(on: boolean) {
      setOff(on ? [] : ids.slice());
    },
  };
}

export interface PageOrdering<T> {
  pages: T[];
  /** True when the arrows have changed the order from the sorted one. */
  own: boolean;
  move: (from: number, to: number) => void;
  /** Go back to the sorted order. */
  reset: () => void;
}

/** Pages sorted by canvas position or name, with the moves a person made on top. Pages selected later join at the end. */
export function usePageOrder<T extends LayerInfo>(layers: ReadonlyArray<T>, order: PageOrder): PageOrdering<T> {
  const [moved, setMoved] = useState<ReadonlyArray<string>>([]);
  const sorted = sortPages(layers, order);
  const pages = moved.length > 0 ? byIds(sorted, moved) : sorted;
  return {
    pages,
    own: pages.some((page, i) => page.id !== sorted[i].id),
    move: (from, to) => setMoved(moveItem(pages, from, to).map((page) => page.id)),
    reset: () => setMoved([]),
  };
}

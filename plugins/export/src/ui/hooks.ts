// Hooks the panels of this suite share.
import { useSelection } from '@ofp/kit';
import type { SelectionInfo } from '@ofp/shared';
import { useEffect, useRef, useState } from 'preact/hooks';

export interface OnSelectionOptions {
  /** Any number. Change it to ask again after the layers were edited, which does not change the selection. */
  round?: number;
  /** Return true for a selection that should not replace the list, such as one this plugin made itself. */
  skip?: (selection: SelectionInfo) => boolean;
  /** Keeps the answer it has, during an export for example. What changed meanwhile is asked for afterwards. */
  hold?: boolean;
}

/** Ask the sandbox again every time the selection changes. Returns null until the first answer. */
export function useOnSelection<T>(load: () => Promise<T>, options: OnSelectionOptions = {}): { value: T | null; error: string } {
  const selection = useSelection();
  const [value, setValue] = useState<T | null>(null);
  const [error, setError] = useState('');
  const { round, hold } = options;
  const answered = useRef<{ selection: SelectionInfo; round: number | undefined } | null>(null);
  useEffect(() => {
    if (hold) return undefined;
    // The end of a hold is no reason to ask again when nothing changed.
    if (answered.current && answered.current.selection === selection && answered.current.round === round) return undefined;
    if (options.skip && options.skip(selection)) return undefined;
    let alive = true;
    const answer = (next: T | null, problem: string) => {
      if (!alive) return;
      answered.current = { selection, round };
      if (next !== null) setValue(next);
      setError(problem);
    };
    load().then(
      (next) => answer(next, ''),
      (err: Error) => answer(null, err.message),
    );
    return () => {
      alive = false;
    };
  }, [selection, round, hold]);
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

/**
 * Progress and a stop flag for a loop of bridge calls. The loop checks `stopped()` between items.
 * Everything from the first `start` to `finish` is one task: a job inside it can start again with a count of its own,
 * and a Stop pressed before that still holds.
 */
export function useTask() {
  const [state, setState] = useState<TaskState>(IDLE);
  const stop = useRef(false);
  const running = useRef(false);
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
      if (!running.current) stop.current = false;
      running.current = true;
      setState({ busy: true, done: 0, total, label });
    },
    step(done: number, label: string) {
      setState((s) => ({ busy: true, done, total: s.total, label }));
    },
    finish() {
      running.current = false;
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

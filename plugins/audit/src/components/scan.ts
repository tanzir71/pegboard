// One hook for every scanning panel: runs the scan when the panel opens, remembers what it covered,
// and keeps that scope when a row click moves the selection. Logic only; it draws nothing.
import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { useSelection, useToast } from '@ofp/kit';
import { client } from '../client';
import { nextScope, type ScopeArg, type ScopeInfo } from '../lib/scope';

export interface ScanProgress {
  /** Layers looked at so far. */
  done: number;
  /** 0 to 1. */
  part: number;
}

export interface Scan<T> {
  data: T | null;
  busy: boolean;
  progress: ScanProgress | null;
  /** The last scan's error, shown in the panel when there is nothing else to show. */
  error: string | null;
  /** True once the person has changed the selection themselves since the last scan. */
  moved: boolean;
  /** Scan again: the same scope, or the new selection when the person picked something else. */
  rescan: () => void;
  /** Scan with an explicit scope. */
  run: (scope: ScopeArg) => void;
  /** Select layers on the canvas without that counting as the person changing the selection. */
  focus: (ids: string[]) => void;
}

/** How long after a row click a selection event is taken to be the plugin's own. */
const OWN_WINDOW_MS = 800;

export function useScan<T extends { scope: ScopeInfo }>(scan: (scope: ScopeArg) => Promise<T>): Scan<T> {
  const toast = useToast();
  const selection = useSelection();
  const [data, setData] = useState<T | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<ScanProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [moved, setMoved] = useState(false);
  const ownUntil = useRef(0);
  const mounted = useRef(false);
  const last = useRef<ScopeInfo | null>(null);
  const running = useRef(false);
  const scanRef = useRef(scan);
  scanRef.current = scan;

  // `quiet` is for scans the person did not ask for: a failure is explained in the panel, not in a toast as well.
  const start = useCallback((scope: ScopeArg, quiet: boolean) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setProgress(null);
    scanRef.current(scope).then(
      (next) => {
        running.current = false;
        last.current = next.scope;
        setData(next);
        setError(null);
        setMoved(false);
        setBusy(false);
      },
      (err: Error) => {
        running.current = false;
        setError(err.message);
        setBusy(false);
        if (!quiet) toast(err.message, true);
      },
    );
  }, []);
  const run = useCallback((scope: ScopeArg) => start(scope, false), []);

  useEffect(() => {
    const off = client.on<ScanProgress>('audit.progress', setProgress);
    start('auto', true);
    return off;
  }, []);

  // Every selection event after the first render is either ours (a row click) or the person's.
  useEffect(() => {
    if (!mounted.current) {
      mounted.current = true;
      return;
    }
    if (Date.now() < ownUntil.current) return;
    // Nothing read yet, for example because no frame was selected: try again with the new selection.
    if (last.current === null) start('auto', true);
    else setMoved(true);
  }, [selection]);

  const rescan = useCallback(() => run(nextScope(last.current, moved)), [moved]);

  const focus = useCallback((ids: string[]) => {
    if (ids.length === 0) return;
    ownUntil.current = Date.now() + OWN_WINDOW_MS;
    client.call('audit.focus', { ids }).then(
      (count) => {
        if (count === 0) toast('That layer is no longer in the file. Scan again.', true);
      },
      (err: Error) => toast(err.message, true),
    );
  }, []);

  return { data, busy, progress, error, moved, rescan, run, focus };
}

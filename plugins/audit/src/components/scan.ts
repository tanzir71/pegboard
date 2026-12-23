// One hook for every scanning panel: runs the scan when the panel opens, remembers what it covered,
// and keeps that scope when a row click moves the selection. Logic only; it draws nothing.
import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { useSelection, useToast, useToolStart } from '@ofp/kit';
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

/** What the report hands a tool it opens: the layers it looked at, and which view to show. */
export interface Handover {
  scope?: ScopeArg;
  view?: string;
}

/** A menu command such as "contrast:shapes" arrives as plain text and only names a view. */
export function useHandover(): Handover {
  const start = useToolStart();
  if (typeof start === 'string') return { view: start };
  return start && typeof start === 'object' ? (start as Handover) : {};
}

/** Until when a selection event is the plugin's own. Shared, so a panel with two scans treats its row clicks alike. */
let ownUntil = 0;

/** `active` false holds the first scan back until the view that needs it opens. */
export function useScan<T extends { scope: ScopeInfo }>(scan: (scope: ScopeArg) => Promise<T>, active = true): Scan<T> {
  const toast = useToast();
  const given = useHandover().scope;
  const selection = useSelection();
  const [data, setData] = useState<T | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<ScanProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [moved, setMoved] = useState(false);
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

  useEffect(() => client.on<ScanProgress>('audit.progress', setProgress), []);
  useEffect(() => {
    if (active && last.current === null) start(given || 'auto', true);
  }, [active]);

  // Every selection event after the first render is either ours (a row click) or the person's.
  useEffect(() => {
    if (!mounted.current) {
      mounted.current = true;
      return;
    }
    if (Date.now() < ownUntil) return;
    // Nothing read yet, for example because no frame was selected: try again with the new selection.
    if (last.current !== null) setMoved(true);
    else if (active) start('auto', true);
  }, [selection]);

  const rescan = useCallback(() => run(nextScope(last.current, moved)), [moved]);

  const focus = useCallback((ids: string[]) => {
    if (ids.length === 0) return;
    ownUntil = Date.now() + OWN_WINDOW_MS;
    client.call('audit.focus', { ids }).then(
      (count) => {
        if (count === 0) toast('That layer is no longer in the file. Scan again.', true);
      },
      (err: Error) => toast(err.message, true),
    );
  }, []);

  return { data, busy, progress, error, moved, rescan, run, focus };
}

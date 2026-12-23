// Small hooks shared by this suite's panels.
import { useEffect, useState } from 'preact/hooks';
import { useSelection } from '@ofp/kit';
import { client } from '../client';
import type { Targets } from '../sandbox/targets';

/** The value, once it has stopped changing for `ms`. Used to wait for typing to pause before a request. */
export function useDebounced<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return settled;
}

const NO_TARGETS: Targets = { layers: [], skipped: 0 };

/** The selected layers a tool can fill, read again whenever the selection changes. */
export function useTargets(method: 'avatars.targets' | 'placeholders.targets'): Targets {
  const selection = useSelection();
  const [targets, setTargets] = useState<Targets>(NO_TARGETS);
  useEffect(() => {
    let alive = true;
    client.call(method).then(
      (next) => alive && setTargets(next),
      () => alive && setTargets(NO_TARGETS),
    );
    return () => {
      alive = false;
    };
  }, [selection, method]);
  return targets;
}

export function errorText(err: unknown): string {
  return err instanceof Error ? err.message : 'Something went wrong.';
}

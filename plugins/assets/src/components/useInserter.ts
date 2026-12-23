// Picking items in a grid and placing them on the canvas one after another. Shared by every "search and insert" panel.
import { useMemo, useState } from 'preact/hooks';
import { useStored, useToast } from '@ofp/kit';
import type { InsertParams, InsertResult } from '../sandbox/place';
import { countOf } from './glyph';
import { errorText } from './hooks';

export interface Hit {
  /** "lucide:arrow-up-right" */
  id: string;
  /** For tooltips: "Arrow up right", or "France" for a flag. */
  title: string;
}

export interface InserterOptions {
  /** Where the picks are kept, so they survive closing the panel until they are inserted or cleared. */
  pickKey: string;
  noun: string;
  plural: string;
  /** Height in px of what is inserted. */
  size: number;
  /** The finished SVG and layer name for one item. Throws a readable error when it cannot be had. */
  build: (hit: Hit) => Promise<{ svg: string; name: string }>;
  /** The sandbox call that places one SVG on the canvas. */
  insert: (p: InsertParams) => Promise<InsertResult>;
  /** Changes a stored pick before it is shown or inserted, for example a flag to the shape shown now. */
  resolve?: (hit: Hit) => Hit;
  resolveKey?: string;
}

export interface Inserter {
  picked: Hit[];
  isPicked: (id: string) => boolean;
  toggle: (hit: Hit) => void;
  clear: () => void;
  /** Set while items are being placed. */
  run: { done: number; total: number } | null;
  insertAll: () => Promise<void>;
}

export function useInserter(options: InserterOptions): Inserter {
  const toast = useToast();
  const [stored, setStored] = useStored<Hit[]>(options.pickKey, []);
  const [run, setRun] = useState<Inserter['run']>(null);
  const { resolve, noun, plural } = options;
  const picked = useMemo(() => (resolve ? stored.map(resolve) : stored), [stored, options.resolveKey]);
  const setPicked = (hits: Hit[]) => setStored(hits.map((h) => ({ id: h.id, title: h.title })));
  const isPicked = (id: string) => picked.some((h) => h.id === id);

  const insertAll = async () => {
    if (run || picked.length === 0) return;
    const todo = picked.slice();
    setRun({ done: 0, total: todo.length });
    const left: Hit[] = [];
    let added = 0;
    let reason = '';
    for (let i = 0; i < todo.length; i++) {
      try {
        const { svg, name } = await options.build(todo[i]);
        await options.insert({ svg, name, size: options.size });
        added++;
      } catch (err) {
        left.push(todo[i]);
        reason = reason || errorText(err);
      }
      setRun({ done: i + 1, total: todo.length });
    }
    setRun(null);
    setPicked(left);
    if (added > 0) toast(`Added ${countOf(added, noun, plural)}`);
    if (left.length > 0) toast(`${countOf(left.length, noun, plural)} not added. ${reason}`, true);
  };

  return {
    picked,
    isPicked,
    toggle: (hit) => {
      if (!run) setPicked(isPicked(hit.id) ? picked.filter((h) => h.id !== hit.id) : picked.concat(hit));
    },
    clear: () => setPicked([]),
    run,
    insertAll,
  };
}

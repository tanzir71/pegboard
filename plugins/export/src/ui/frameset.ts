// The set of frames a panel works on: where they come from, their order, and which are left out.
import { useToolStart } from '@ofp/kit';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { client } from '../client';
import { sortPages, type PageOrder } from '../lib/order';
import { byIds, type SavedExport } from '../lib/saved';
import type { Scope } from '../lib/scope';
import type { Bounds, LayerInfo, LayerList } from '../lib/types';
import { useOnSelection } from './hooks';
import { moveItem } from './logic';

/** What Saved exports hands to a tool: open this one for editing. */
export interface EditStart {
  edit: SavedExport;
}

/** The saved export this tool was opened to edit. */
export function useEditing(): SavedExport | null {
  const start = useToolStart();
  return typeof start === 'object' && start !== null && 'edit' in start ? (start as EditStart).edit : null;
}

export interface FrameSet {
  scope: Scope;
  setScope: (scope: Scope) => void;
  /** null until the first answer. */
  list: LayerList | null;
  error: string;
  /** Every frame found, in order, with the ones left out. */
  pages: LayerInfo[];
  /** The frames that go in. */
  picked: LayerInfo[];
  isOut: (id: string) => boolean;
  setOut: (id: string, out: boolean) => void;
  setAllOut: (out: boolean) => void;
  order: PageOrder;
  /** Sorts again and forgets the order made by hand. */
  setOrder: (order: PageOrder) => void;
  /** True when frames were moved by hand. */
  own: boolean;
  move: (from: number, to: number) => void;
  /** The order and the frames left out, as a saved export keeps them. */
  arranged: string[];
  skip: string[];
  /** The frames that go in as they are in the file now: one may be resized, renamed or deleted since the list was read. */
  again: () => Promise<{ layers: LayerInfo[]; lost: string[] }>;
}

export interface FrameSetOptions {
  /** Takes each variant of a component set by itself. */
  variants?: boolean;
  /** Keeps the frames as they are, whatever is selected meanwhile. */
  hold?: boolean;
}

const NONE: LayerInfo[] = [];

export function useFrameSet(bounds: Bounds, options: FrameSetOptions = {}): FrameSet {
  const { variants = false, hold } = options;
  const editing = useEditing();
  const [scope, setScope] = useState<Scope>(editing ? editing.scope : { kind: 'selection' });
  const [order, setOrder] = useState<PageOrder>(editing ? editing.order : 'canvas');
  const [arranged, setArranged] = useState<string[]>(editing ? editing.arranged : []);
  const [skip, setSkip] = useState<string[]>(editing ? editing.skip : []);
  // Typing in the name filter asks again once the typing pauses.
  const [asked, setAsked] = useState(scope);
  useEffect(() => {
    const timer = setTimeout(() => setAsked(scope), 'match' in scope ? 250 : 0);
    return () => clearTimeout(timer);
  }, [scope]);
  const [round, setRound] = useState(0);
  useEffect(() => setRound((n) => n + 1), [asked]);
  const { value: list, error } = useOnSelection<LayerList>(() => client.call('frames.list', { scope: asked, bounds, variants }), { round, hold });

  const layers = list ? list.layers : NONE;
  const sorted = useMemo(() => sortPages(layers, order), [layers, order]);
  const pages = useMemo(() => (arranged.length > 0 ? byIds(sorted, arranged) : sorted), [sorted, arranged]);
  const picked = useMemo(() => pages.filter((p) => skip.indexOf(p.id) === -1), [pages, skip]);
  return {
    scope,
    setScope: (next) => {
      if (next.kind !== scope.kind) {
        setArranged([]);
        setSkip([]);
      }
      setScope(next);
    },
    list,
    error,
    pages,
    picked,
    isOut: (id) => skip.indexOf(id) !== -1,
    setOut: (id, out) => setSkip(out ? skip.concat(id) : skip.filter((x) => x !== id)),
    setAllOut: (out) => setSkip(out ? pages.map((p) => p.id) : []),
    order,
    setOrder: (next) => {
      setArranged([]);
      setOrder(next);
    },
    own: pages.some((page, i) => page.id !== sorted[i].id),
    move: (from, to) => setArranged(moveItem(pages, from, to).map((p) => p.id)),
    arranged,
    skip,
    again: async () => {
      const now = await client.call('frames.list', { scope: { kind: 'picked', ids: picked.map((p) => p.id) }, bounds, variants });
      const found = new Map(now.layers.map((l) => [l.id, l]));
      const layers: LayerInfo[] = [];
      const lost: string[] = [];
      for (const { id, name, section, sectionId } of picked) {
        const layer = found.get(id);
        // The files are grouped the way the panel shows it.
        if (layer) layers.push({ ...layer, section, sectionId });
        else lost.push(name);
      }
      if (layers.length === 0) throw new Error(lost.length === 1 ? `"${lost[0]}" is no longer in this file, or hidden.` : 'These frames are no longer in this file, or hidden.');
      return { layers, lost };
    },
  };
}

// The suite shell: a searchable home list of tools, one tool open at a time, toasts and the live selection.
import { createContext, render, type ComponentType } from 'preact';
import { useCallback, useContext, useEffect, useMemo, useState } from 'preact/hooks';
import type { BootInfo, SelectionInfo } from '@ofp/shared';
import { createClient } from './client';
import { Empty, Icon, IconButton, SearchField, ToolRow, type Tone } from './components';
import type { IconName } from './icons';

export interface ToolDef {
  /** Also the manifest menu command that opens this tool directly. */
  id: string;
  title: string;
  description: string;
  icon: IconName;
  /** Tools with the same group sit under one label on the home list. */
  group?: string;
  view: ComponentType;
}

export interface SuiteDef {
  name: string;
  tagline: string;
  tools: ToolDef[];
  /** Shown above the tool list: a short readout of the file, such as counts. Keep it to one card. */
  home?: ComponentType;
  /** Replaces the list and its search: a start screen the suite draws itself, for a few tools told apart by picture. */
  gallery?: ComponentType<{ tools: ToolDef[]; onOpen: (id: string) => void }>;
}

interface ToastItem {
  id: number;
  message: string;
  error: boolean;
}

interface SuiteContext {
  selection: SelectionInfo;
  boot: BootInfo;
  toast: (message: string, error?: boolean) => void;
  open: (id: string | null, start?: unknown) => void;
  start: unknown;
}

const EMPTY_SELECTION: SelectionInfo = { count: 0, names: [], types: [], pageName: '' };
const EMPTY_BOOT: BootInfo = { command: '', editorType: 'figma', selection: EMPTY_SELECTION, fileName: '' };
const GROUP_TONES: Tone[] = ['brand', 'component', 'success', 'warning'];

const Ctx = createContext<SuiteContext>({ selection: EMPTY_SELECTION, boot: EMPTY_BOOT, toast: () => undefined, open: () => undefined, start: undefined });

export function useSelection(): SelectionInfo {
  return useContext(Ctx).selection;
}

export function useBoot(): BootInfo {
  return useContext(Ctx).boot;
}

/** toast('Exported 12 frames') or toast('Could not read the file', true). */
export function useToast(): (message: string, error?: boolean) => void {
  return useContext(Ctx).toast;
}

/** Opens another tool of the suite and hands it something to start from. null goes back to the list. */
export function useOpenTool(): (id: string | null, start?: unknown) => void {
  return useContext(Ctx).open;
}

/**
 * What the tool was opened with: the value another tool handed over, or the part after the colon of a menu command
 * such as "combine:pdf". undefined when it was opened from the list.
 */
export function useToolStart(): unknown {
  return useContext(Ctx).start;
}

/** "3 layers selected", "Nothing selected", or the single layer name. For the footer readout. */
export function selectionLabel(sel: SelectionInfo): string {
  if (sel.count === 0) return 'Nothing selected';
  if (sel.count === 1) return sel.names[0] ?? '1 layer selected';
  return `${sel.count} layers selected`;
}

/** A value kept in Figma's client storage, per user and per plugin. */
export function useStored<T>(key: string, initial: T): [T, (value: T) => void, boolean] {
  const client = useMemo(() => createClient(), []);
  const [value, setValue] = useState<T>(initial);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let alive = true;
    client.call('storage.get', key).then(
      (stored) => {
        if (!alive) return;
        if (stored !== undefined && stored !== null) setValue(stored as T);
        setReady(true);
      },
      () => alive && setReady(true),
    );
    return () => {
      alive = false;
    };
  }, [key]);
  const set = useCallback(
    (next: T) => {
      setValue(next);
      client.call('storage.set', { key, value: next }).catch(() => undefined);
    },
    [key],
  );
  return [value, set, ready];
}

function Home(props: { def: SuiteDef; onOpen: (id: string) => void }) {
  const { def } = props;
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const shown = q ? def.tools.filter((t) => `${t.title} ${t.description} ${t.group ?? ''}`.toLowerCase().includes(q)) : def.tools;
  const groups: Array<{ name: string; tools: ToolDef[] }> = [];
  for (const tool of shown) {
    const name = tool.group ?? '';
    const last = groups[groups.length - 1];
    if (last && last.name === name) last.tools.push(tool);
    else groups.push({ name, tools: [tool] });
  }
  const allGroups = Array.from(new Set(def.tools.map((t) => t.group ?? '')));
  return (
    <>
      <div class="k-body">
        <div class="k-home-top">
          {def.home && !q && <def.home />}
          <SearchField value={query} onInput={setQuery} placeholder={`Search ${def.tools.length} tools`} onEnter={() => shown[0] && props.onOpen(shown[0].id)} />
        </div>
        {groups.map((g) => (
          <div key={g.name || 'tools'}>
            {g.name ? <div class="k-group">{g.name}</div> : <div style="height:8px" />}
            {g.tools.map((t) => (
              <ToolRow key={t.id} icon={t.icon} title={t.title} description={t.description} tone={GROUP_TONES[Math.max(0, allGroups.indexOf(t.group ?? '')) % GROUP_TONES.length]} onClick={() => props.onOpen(t.id)} />
            ))}
          </div>
        ))}
        {shown.length === 0 && <Empty icon="search" title="No tool matches" hint={`Nothing in ${def.name} is called “${query.trim()}”.`} />}
      </div>
      <div class="k-footer k-muted">{def.tagline}</div>
    </>
  );
}

function Suite(props: { def: SuiteDef }) {
  const { def } = props;
  const client = useMemo(() => createClient(), []);
  const [boot, setBoot] = useState<BootInfo>(EMPTY_BOOT);
  const [selection, setSelection] = useState<SelectionInfo>(EMPTY_SELECTION);
  const [at, setAt] = useState<{ id: string | null; start?: unknown }>({ id: null });
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  useEffect(() => {
    const off = client.on<SelectionInfo>('selection', setSelection);
    client.call('boot').then((info) => {
      setBoot(info);
      setSelection(info.selection);
      const [id, start] = info.command.split(':');
      if (def.tools.some((t) => t.id === id)) setAt({ id, start });
    });
    return off;
  }, []);

  const toast = useCallback((message: string, error = false) => {
    const id = Date.now() + Math.random();
    setToasts((list) => [...list.slice(-2), { id, message, error }]);
    setTimeout(() => setToasts((list) => list.filter((t) => t.id !== id)), error ? 5000 : 2800);
  }, []);

  const open = useCallback((id: string | null, start?: unknown) => setAt({ id, start }), []);
  const ctx = useMemo(() => ({ selection, boot, toast, open, start: at.start }), [selection, boot, toast, at]);
  const tool = def.tools.find((t) => t.id === at.id) ?? null;

  return (
    <Ctx.Provider value={ctx}>
      <div class="k-app">
        {tool ? (
          <>
            <div class="k-header is-tool">
              <IconButton icon="chevron-left" label="All tools" onClick={() => open(null)} />
              <span class="k-heading">{tool.title}</span>
            </div>
            <tool.view />
          </>
        ) : def.gallery ? (
          <def.gallery tools={def.tools} onOpen={open} />
        ) : (
          <Home def={def} onOpen={open} />
        )}
        <div class="k-toasts" aria-live="polite">
          {toasts.map((t) => (
            <div key={t.id} class={t.error ? 'k-toast is-error' : 'k-toast'}>
              <Icon name={t.error ? 'circle-alert' : 'circle-check'} size={14} />
              <span>{t.message}</span>
            </div>
          ))}
        </div>
      </div>
    </Ctx.Provider>
  );
}

export function mountSuite(def: SuiteDef): void {
  const root = document.getElementById('app');
  if (root) render(<Suite def={def} />, root);
}

// Where rows come from, shared by Populate and Tables: files, pasted text, Google Sheets and Airtable.
// Closed, it is one row about the data in use. Open, it is the choice of a source.
// Keys live in Figma's client storage on this machine. Each one is only sent to its own service.
import { useState } from 'preact/hooks';
import { Button, Field, IconButton, IconTile, Notice, Progress, Row, Segmented, Select, TextArea, readBytes, useStored, type IconName, type Option } from '@ofp/kit';
import { pluralize } from '@ofp/shared';
import { currentRows, fetchLinks, fetchSheetTab, maskKey, openAirtable, openFiles, openSheets, parseAirtableLink, parseSheetsLink, type Fetch, type Loaded, type Service, type SourceRef } from '../lib/sources';
import { FileButton, FileDrop } from './FileButton';

export const SOURCE_FILES = '.csv,.tsv,.txt,.json,.xlsx,.xlsm,.zip,image/*';
const TIMEOUT = 30000;

type Place = 'file' | Service;
type Keys = Record<Service, string>;

const PLACES: ReadonlyArray<Option<Place>> = [
  { value: 'file', label: 'File or paste' },
  { value: 'sheets', label: 'Google Sheets' },
  { value: 'airtable', label: 'Airtable' },
];
const NO_KEYS: Keys = { sheets: '', airtable: '' };

interface ServiceText {
  icon: IconName;
  link: string;
  key: string;
  note: string;
  host: string;
}
const SERVICES: Record<Service, ServiceText> = {
  sheets: { icon: 'spreadsheet', link: 'docs.google.com/spreadsheets/d/…', key: 'API key', note: 'The sheet has to be shared so that anyone with the link can view it.', host: 'sheets.googleapis.com' },
  airtable: { icon: 'database', link: 'airtable.com/app…/tbl…', key: 'Token', note: 'The token needs the data.records:read scope and access to the base.', host: 'api.airtable.com' },
};

const get: Fetch = (url, init) => {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), TIMEOUT);
  return fetch(url, { headers: init.headers, credentials: 'omit', referrerPolicy: 'no-referrer', signal: stop.signal }).finally(() => clearTimeout(timer));
};
const getBytes = async (url: string): Promise<Uint8Array> => {
  const res = await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer' });
  if (!res.ok) throw new Error(String(res.status));
  return new Uint8Array(await res.arrayBuffer());
};

export interface SourceLoader {
  /** False for a tool that has no use for pictures, such as Tables. */
  pictures: boolean;
  busy: boolean;
  /** Records read so far, while a long table loads. */
  read: number;
  error: string;
  setError: (message: string) => void;
  keys: Keys;
  setKey: (service: Service, key: string) => void;
  /** Read a sheet or a table again, or for the first time. Null when it failed; the reason is in `error`. */
  load: (ref: SourceRef) => Promise<Loaded | null>;
  openLink: (service: Service, link: string) => Promise<Loaded | null>;
  openFiles: (files: File[], before: Loaded | null) => Promise<Loaded | null>;
  pickTable: (loaded: Loaded, at: number) => Promise<Loaded | null>;
}

export function useSourceLoader(pictures = true): SourceLoader {
  const [stored, setStored] = useStored<Keys>('source.keys', NO_KEYS);
  const keys: Keys = { ...NO_KEYS, ...stored };
  const [busy, setBusy] = useState(false);
  const [read, setRead] = useState(0);
  const [error, setError] = useState('');

  const run = async (job: () => Promise<Loaded>): Promise<Loaded | null> => {
    setBusy(true);
    setRead(0);
    setError('');
    try {
      return await job();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not read that data.');
      return null;
    } finally {
      setBusy(false);
    }
  };
  const key = (service: Service): string => {
    if (keys[service] === '') throw new Error(service === 'sheets' ? 'Add your Google API key first.' : 'Add your Airtable token first.');
    return keys[service];
  };
  const airtable = async (from: { base: string; table: string; view: string; name?: string }): Promise<Loaded> => {
    const loaded = await openAirtable(from, key('airtable'), get, setRead);
    if (loaded.links.length === 0 || !pictures) return loaded;
    const found = await fetchLinks(loaded.links, getBytes);
    if (found.skipped > 0) loaded.notes.push(`${pluralize(found.skipped, 'picture')} left on Airtable. Drop the files here to use them`);
    return { ...loaded, pictures: found.pictures };
  };

  return {
    pictures,
    busy,
    read,
    error,
    setError,
    keys,
    setKey: (service, value) => setStored({ ...keys, [service]: value.trim() }),
    load: (ref) =>
      run(async () => {
        if (ref.kind === 'sheets') return openSheets({ id: ref.id, tab: ref.tab }, key('sheets'), get);
        if (ref.kind === 'airtable') return airtable(ref);
        throw new Error(`Drop ${ref.name} here again to read it.`);
      }),
    openLink: (service, link) => run(async () => (service === 'sheets' ? openSheets(parseSheetsLink(link), key('sheets'), get) : airtable(parseAirtableLink(link)))),
    openFiles: (files, before) => run(async () => openFiles(await Promise.all(files.map(async (file) => ({ name: file.name, bytes: await readBytes(file) }))), before)),
    pickTable: (loaded, at) =>
      run(async () => {
        const { ref } = loaded;
        if (ref.kind !== 'sheets') return { ...loaded, at };
        const tab = loaded.tables[at].name;
        const rows = loaded.tables[at].rows || (await fetchSheetTab(ref.id, tab, key('sheets'), get));
        return { ...loaded, at, ref: { ...ref, tab }, tables: loaded.tables.map((t, i) => (i === at ? { ...t, rows } : t)) };
      }),
  };
}

/** One line for the key of a service: the box to add it, or its last four characters and a way to remove it. */
function KeyLine(props: { service: Service; loader: SourceLoader }) {
  const { service, loader } = props;
  const [typed, setTyped] = useState('');
  const saved = loader.keys[service];
  const label = SERVICES[service].key;
  const save = () => {
    if (typed.trim() === '') return;
    loader.setKey(service, typed);
    loader.setError('');
    setTyped('');
  };
  if (saved !== '') {
    return (
      <div class="k-field">
        <span class="k-label">{label}</span>
        <span class="k-grow k-data">{maskKey(saved)}</span>
        <Button size="s" variant="quiet" onClick={() => loader.setKey(service, '')}>
          Remove
        </Button>
      </div>
    );
  }
  return (
    <div class="k-line">
      <div class="k-grow">
        <Field label={label} type="password" mono value={typed} placeholder="Paste it once" onInput={setTyped} onEnter={save} />
      </div>
      <Button size="s" disabled={typed.trim() === ''} onClick={save}>
        Save
      </Button>
    </div>
  );
}

export function DataSource(props: {
  loader: SourceLoader;
  loaded: Loaded | null;
  onLoad: (loaded: Loaded) => void;
  /** Rows typed or pasted. */
  text: string;
  onText: (text: string) => void;
  open: boolean;
  onOpen: (open: boolean) => void;
  placeholder: string;
  /** What was used last in this file, to start from. */
  last?: SourceRef | null;
}) {
  const { loader, loaded } = props;
  const start: SourceRef | null = (loaded && loaded.ref) || props.last || null;
  const [picked, setPlace] = useState<Place | null>(null);
  const [link, setLink] = useState('');
  const place: Place = picked || (start && start.kind !== 'rows' ? start.kind : 'file');
  const take = (next: Loaded | null) => {
    if (!next) return;
    props.onLoad(next);
    props.onOpen(false);
    setPlace(null);
  };

  if (loaded && !props.open) {
    const { rows } = currentRows(loaded);
    const live = loaded.ref.kind !== 'rows';
    const parts = [pluralize(Math.max(0, rows.length - 1), 'row'), pluralize(rows.length > 0 ? rows[0].length : 0, 'column')];
    if (loader.pictures && loaded.pictures.length > 0) parts.push(pluralize(loaded.pictures.length, 'picture'));
    return (
      <div class="k-stack">
        <Row
          lead={<IconTile icon={loaded.ref.kind === 'rows' ? 'table' : SERVICES[loaded.ref.kind].icon} tone="neutral" />}
          title={loaded.name}
          sub={parts.join(' · ')}
          hint={rows.length > 0 ? rows[0].join(', ') : ''}
          trail={
            <>
              {live && <IconButton icon="refresh" label="Refresh from source" disabled={loader.busy} onClick={() => void loader.load(loaded.ref).then(take)} />}
              <Button size="s" onClick={() => props.onOpen(true)}>
                Change
              </Button>
            </>
          }
        />
        {loaded.tables.length > 1 && <Select label="Sheet" value={String(loaded.at)} options={loaded.tables.map((t, i) => ({ value: String(i), label: t.name }))} onChange={(at) => void loader.pickTable(loaded, Number(at)).then(take)} />}
        {loader.busy && <Progress />}
        {loader.error !== '' && <Notice kind="warn">{loader.error}</Notice>}
        {loaded.notes.map((note) => (
          <Notice key={note}>{note}.</Notice>
        ))}
      </div>
    );
  }

  const files = (list: File[]) => void loader.openFiles(list, loaded).then(take);
  return (
    <div class="k-stack">
      <Segmented
        value={place}
        options={PLACES}
        onChange={(next) => {
          setPlace(next);
          loader.setError('');
        }}
      />
      {place === 'file' ? (
        <FileDrop onFiles={files}>
          <div class="k-stack">
            <TextArea mono rows={5} value={props.text} onInput={props.onText} placeholder={props.placeholder} />
            <div class="k-line k-between">
              <span class="k-muted">{loader.pictures ? 'Excel, CSV, JSON, pictures or a ZIP' : 'Excel, CSV or JSON'}</span>
              <span class="k-line">
                <FileButton accept={SOURCE_FILES} onFiles={files}>
                  Choose files
                </FileButton>
                {loaded && (
                  <Button size="s" onClick={() => props.onOpen(false)}>
                    Done
                  </Button>
                )}
              </span>
            </div>
          </div>
        </FileDrop>
      ) : (
        <>
          {start && start.kind === place && link === '' && (
            <Row
              lead={<IconTile icon={SERVICES[place].icon} tone="neutral" />}
              title={start.name}
              sub={start.kind === 'sheets' ? `${start.tab} · used last` : 'Used last'}
              trail={
                <Button size="s" disabled={loader.busy || loader.keys[place] === ''} onClick={() => void loader.load(start).then(take)}>
                  Read again
                </Button>
              }
            />
          )}
          <Field label="Link" value={link} placeholder={SERVICES[place].link} onInput={setLink} onEnter={() => void loader.openLink(place, link).then(take)} />
          <KeyLine service={place} loader={loader} />
          <div class="k-line k-between">
            {loaded ? (
              <Button size="s" variant="quiet" onClick={() => props.onOpen(false)}>
                Cancel
              </Button>
            ) : (
              <span />
            )}
            <Button size="s" disabled={loader.busy || link.trim() === '' || loader.keys[place] === ''} onClick={() => void loader.openLink(place, link).then(take)}>
              Read rows
            </Button>
          </div>
          <span class="k-muted">
            {SERVICES[place].note} The key is kept on this machine, in Figma's client storage, and goes to {SERVICES[place].host} and nowhere else.
          </span>
        </>
      )}
      {loader.busy && <Progress />}
      {loader.busy && loader.read > 0 && <span class="k-muted">{pluralize(loader.read, 'record')} read</span>}
      {loader.error !== '' && <Notice kind="warn">{loader.error}</Notice>}
    </div>
  );
}

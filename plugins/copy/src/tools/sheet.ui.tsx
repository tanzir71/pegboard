// Text sheet, UI side: every string in the file out to Excel, CSV or JSON, and an edited sheet back in.
import { useEffect, useMemo, useState } from 'preact/hooks';
import { Badge, Body, Button, Chips, DropZone, Empty, Footer, Icon, IconButton, IconTile, Notice, Progress, Row, SectionHeader, Segmented, Select, TextArea, Tabs, copyText, readBytes, safeName, saveFile, useBoot, useSelection, useStored, useToast, type Option } from '@ofp/kit';
import { openTable, pluralize, textToRows, writeXlsx } from '@ofp/shared';
import { client } from '../client';
import { FileDrop } from '../components/FileButton';
import { oneLine } from '../components/Marked';
import { useShow } from '../components/show';
import { UNTIES } from '../components/variables';
import { groupThousands } from '../lib/generate';
import { buildSheetCsv, buildSheetJson, buildSheets, findColumns, jsonStrings, readSheet, readSheetJson, recordsToTable, sheetStats, type JsonKeys, type ParsedSheet, type SheetSplit } from '../lib/sheet';
import type { SheetPreview, SheetRead } from './sheet.main';

type Scope = 'selection' | 'page' | 'file';
type Format = 'xlsx' | 'csv' | 'json';
type Tab = 'export' | 'import';

interface Settings {
  scope: Scope;
  skipHidden: boolean;
  includeInstances: boolean;
  format: Format;
  split: SheetSplit;
  keys: JsonKeys;
}

const DEFAULTS: Settings = { scope: 'page', skipHidden: true, includeInstances: true, format: 'xlsx', split: 'one', keys: 'names' };
const TABS: ReadonlyArray<Option<Tab>> = [
  { value: 'export', label: 'Export' },
  { value: 'import', label: 'Import' },
];
const SCOPES: ReadonlyArray<Option<Scope>> = [
  { value: 'selection', label: 'Selection' },
  { value: 'page', label: 'This page' },
  { value: 'file', label: 'File' },
];
const FORMATS: ReadonlyArray<Option<Format>> = [
  { value: 'xlsx', label: 'Excel' },
  { value: 'csv', label: 'CSV' },
  { value: 'json', label: 'JSON' },
];
const SPLITS: ReadonlyArray<Option<SheetSplit>> = [
  { value: 'one', label: 'One' },
  { value: 'page', label: 'Per page' },
  { value: 'frame', label: 'Per frame' },
];
const KEYS: ReadonlyArray<Option<JsonKeys>> = [
  { value: 'names', label: 'Layer names' },
  { value: 'ids', label: 'Layer ids' },
];
const MIME: Record<Format, string> = { xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', csv: 'text/csv', json: 'application/json' };
const ACCEPT = '.xlsx,.xlsm,.csv,.tsv,.txt,.json';
/** Enough to recognise the text. The file holds every string. */
const LIST_ROWS = 100;

interface Loaded {
  name: string;
  /** The rows of every sheet that holds text, as a table with headings. Null for a JSON file of keys. */
  tables: string[][][] | null;
  strings: Array<[string, string]> | null;
}

/** What was dropped or pasted, before it is compared with the file. Throws a sentence that can be shown. */
function openSheet(name: string, bytes: Uint8Array): Loaded {
  let strings: Array<[string, string]> | null = null;
  const sheets = openTable(name, bytes, (text) => {
    if (/^\s*\{/.test(text.replace(/^\ufeff/, ''))) {
      strings = jsonStrings(text);
      return strings ? [] : recordsToTable(text);
    }
    return textToRows(text);
  });
  if (strings) return { name, tables: null, strings };
  // A workbook can hold other sheets, such as instructions. Those without text columns are left out.
  const tables = sheets.map((s) => s.rows).filter((rows) => rows.length > 0);
  const readable = tables.filter((rows) => {
    try {
      readSheet(rows);
      return true;
    } catch (_err) {
      return false;
    }
  });
  if (tables.length === 0) throw new Error('That file is empty.');
  if (readable.length === 0) readSheet(tables[0]);
  return { name, tables: readable, strings: null };
}

export function TextSheet() {
  const boot = useBoot();
  const selection = useSelection();
  const [settings, setSettings, ready] = useStored<Settings>('sheet.settings', DEFAULTS);
  const options: Settings = { ...DEFAULTS, ...settings };
  const patch = (next: Partial<Settings>) => setSettings({ ...options, ...next });
  const [tab, setTab] = useState<Tab>('export');
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [refused, setRefused] = useState('');
  const [read, setRead] = useState<SheetRead | null>(null);
  const [problem, setProblem] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!ready) return;
    let alive = true;
    setLoading(true);
    client.call('sheet.read', { scope: options.scope, skipHidden: options.skipHidden, includeInstances: options.includeInstances }).then(
      (next) => {
        if (!alive) return;
        setRead(next);
        setProblem('');
        setLoading(false);
      },
      (err: Error) => {
        if (!alive) return;
        setRead(null);
        setProblem(err.message);
        setLoading(false);
      },
    );
    return () => {
      alive = false;
    };
  }, [ready, options.scope, options.skipHidden, options.includeInstances, options.scope === 'selection' ? selection : null]);

  const load = (name: string, bytes: Uint8Array) => {
    setTab('import');
    try {
      setLoaded(openSheet(name, bytes));
      setRefused('');
    } catch (err) {
      setLoaded(null);
      setRefused(err instanceof Error ? err.message : 'Could not read that file.');
    }
  };
  const loadFile = (file: File) =>
    readBytes(file).then(
      (bytes) => load(file.name, bytes),
      () => {
        setTab('import');
        setRefused('Could not read that file.');
      },
    );

  if (loaded) return <Changes loaded={loaded} read={read} onClose={() => setLoaded(null)} />;
  return (
    <>
      <Tabs value={tab} tabs={TABS} onChange={setTab} />
      {tab === 'export' ? (
        <Export options={options} patch={patch} read={read} loading={loading} problem={problem} fileName={boot.fileName} onFile={loadFile} />
      ) : (
        <Import refused={refused} onFile={loadFile} onText={(text) => load(/^\s*[[{]/.test(text) ? 'Pasted JSON' : 'Pasted sheet', new TextEncoder().encode(text))} onType={() => setRefused('')} />
      )}
    </>
  );
}

/** The text in the file now, and the way out. */
function Export(props: { options: Settings; patch: (next: Partial<Settings>) => void; read: SheetRead | null; loading: boolean; problem: string; fileName: string; onFile: (file: File) => void }) {
  const { options, patch, read, loading, problem } = props;
  const toast = useToast();
  const show = useShow();
  const [current, setCurrent] = useState('');
  const stats = useMemo(() => (read ? sheetStats(read.rows) : null), [read]);
  const count = read ? read.rows.length : 0;
  const fileName = `${safeName(props.fileName || 'figma-file', 'figma-file')}-text.${options.format}`;

  const left: string[] = [];
  if (read && read.hidden > 0) left.push(`${pluralize(read.hidden, 'hidden layer')} left out`);
  if (read && read.inInstances > 0) left.push(`${pluralize(read.inInstances, 'layer')} inside instances left out`);

  const copy = () => {
    if (!read) return;
    // Tabs paste into the cells of a spreadsheet; commas would land in one column.
    const ok = copyText(options.format === 'json' ? buildSheetJson(read.rows, options.keys) : buildSheetCsv(read.rows, options.format === 'xlsx' ? '\t' : ','));
    toast(ok ? (options.format === 'xlsx' ? 'Copied. Paste it into a spreadsheet.' : `Copied as ${options.format.toUpperCase()}`) : 'Could not copy. Use Export instead.', !ok);
  };
  const save = () => {
    if (!read) return;
    const data = options.format === 'xlsx' ? writeXlsx(buildSheets(read.rows, options.split)) : options.format === 'json' ? buildSheetJson(read.rows, options.keys) : buildSheetCsv(read.rows);
    saveFile(fileName, data, MIME[options.format]);
    toast(`Saved ${fileName}`);
  };

  return (
    <>
      <div class="copy-top">
        <div class="k-line">
          <Segmented value={options.scope} options={SCOPES} onChange={(scope) => patch({ scope })} />
          <span class="copy-icons">
            <IconButton icon="eye-off" label="Include hidden layers" active={!options.skipHidden} onClick={() => patch({ skipHidden: !options.skipHidden })} />
            <IconButton icon="component" label="Include text inside instances" active={options.includeInstances} onClick={() => patch({ includeInstances: !options.includeInstances })} />
          </span>
        </div>
        <Segmented label="Format" value={options.format} options={FORMATS} onChange={(format) => patch({ format })} />
        {options.format === 'xlsx' && <Segmented label="Sheets" value={options.split} options={SPLITS} onChange={(split) => patch({ split })} />}
        {options.format === 'json' && <Segmented label="Keys" value={options.keys} options={KEYS} onChange={(keys) => patch({ keys })} />}
        {loading && !read && <Progress />}
        {problem !== '' && <Notice kind="warn">{problem}</Notice>}
      </div>
      <Body flush>
        <FileDrop onFile={props.onFile}>
          {read && count === 0 && problem === '' && <Empty icon="text" title="No text layers here" hint="Look on the whole page or in the file, or include hidden layers and instances." />}
          {read && stats && count > 0 && (
            <>
              <SectionHeader inset title={pluralize(count, 'string')} meta={`${pluralize(read.frames, 'frame')}, ${groupThousands(stats.words)} words`} />
              {read.rows.slice(0, LIST_ROWS).map((r) => (
                <Row
                  key={r.id}
                  lead={<Icon name="text" size={14} class="k-muted" />}
                  title={r.text.trim() === '' ? 'Empty' : oneLine(r.text)}
                  sub={read.pages > 1 ? `${r.page} · ${r.path}` : r.path}
                  hint={r.text}
                  selected={current === r.id}
                  onClick={() => {
                    setCurrent(r.id);
                    show([r.id], options.scope === 'selection');
                  }}
                  trail={<span class="k-data">{r.text.length}</span>}
                />
              ))}
              {count > LIST_ROWS && <div class="copy-note">The export holds {pluralize(count - LIST_ROWS, 'more string')}.</div>}
              {left.length > 0 && <div class="copy-note">{left.join(', ')}.</div>}
            </>
          )}
        </FileDrop>
      </Body>
      <Footer meta={loading ? 'Reading' : count > 0 ? fileName : ''}>
        <Button disabled={count === 0 || loading} onClick={copy}>
          Copy
        </Button>
        <Button variant="primary" disabled={count === 0 || loading} onClick={save}>
          {count > 0 ? `Export ${pluralize(count, 'string')}` : 'Export'}
        </Button>
      </Footer>
    </>
  );
}

/** The way back in: a file or pasted rows. */
function Import(props: { refused: string; onFile: (file: File) => void; onText: (text: string) => void; onType: () => void }) {
  const [draft, setDraft] = useState('');
  return (
    <>
      <Body>
        <DropZone accept={ACCEPT} title="Drop the edited sheet" hint="Excel, CSV or JSON" onFiles={(files) => props.onFile(files[0])} />
        {props.refused !== '' && <Notice kind="warn">{props.refused}</Notice>}
        <TextArea
          mono
          rows={12}
          label="Or paste the rows, headings included"
          value={draft}
          onInput={(content) => {
            setDraft(content);
            props.onType();
          }}
          placeholder={'Layer\tCurrent text\tNew text\tID\nHero / Title\tShip faster\tShip today\t12:4'}
        />
      </Body>
      <Footer meta="Nothing changes until you apply it">
        <Button variant="primary" disabled={draft.trim() === ''} onClick={() => props.onText(draft)}>
          Compare
        </Button>
      </Footer>
    </>
  );
}

type Filter = 'all' | 'changed' | 'bound' | 'missing';

function ticks(rows: ReadonlyArray<number>, off: boolean): Record<number, boolean> {
  const out: Record<number, boolean> = {};
  for (const row of rows) out[row] = off;
  return out;
}

/** What an edited sheet would do to the file, row by row, before anything is changed. */
function Changes(props: { loaded: Loaded; read: SheetRead | null; onClose: () => void }) {
  const { name, tables, strings } = props.loaded;
  const toast = useToast();
  const show = useShow();
  // '' lets the headings decide which column holds the new text.
  const [column, setColumn] = useState('');
  const [preview, setPreview] = useState<SheetPreview | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [current, setCurrent] = useState(-1);
  const [off, setOff] = useState<Record<number, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);

  const heads = useMemo(() => (tables && tables[0] ? findColumns(tables[0]) : null), [tables]);
  const picked = column !== '' ? column : heads ? String(heads.at.next !== -1 ? heads.at.next : heads.at.text !== -1 ? heads.at.text : heads.at.current) : '';
  const sheet = useMemo((): ParsedSheet & { unknown: string[]; error: string } => {
    const all: ParsedSheet & { unknown: string[]; error: string } = { rows: [], duplicates: 0, blank: 0, untouched: 0, unknown: [], error: '' };
    if (strings) return { ...all, ...readSheetJson(strings, props.read ? props.read.rows : []) };
    for (const table of tables || []) {
      try {
        const one = readSheet(table, column === '' ? -1 : Number(column));
        for (const row of one.rows) all.rows.push(row);
        all.duplicates += one.duplicates;
        all.blank += one.blank;
        all.untouched += one.untouched;
      } catch (err) {
        all.error = err instanceof Error ? err.message : 'Could not read that file.';
      }
    }
    return all;
  }, [tables, strings, column, props.read]);

  useEffect(() => client.on<{ done: number; total: number }>('sheet.progress', (p) => setProgress(p.total > 0 ? p.done / p.total : 0)), []);

  const check = () => {
    setBusy(true);
    setProgress(0);
    client.call('sheet.preview', { rows: sheet.rows }).then(
      (next) => {
        setPreview(next);
        // A layer only stops following its variable when someone says so.
        setOff(ticks(next.bound, true));
        setFilter((known) => (known === 'bound' && next.bound.length === 0 ? 'all' : known));
        setBusy(false);
      },
      (err: Error) => {
        setBusy(false);
        toast(err.message, true);
      },
    );
  };
  useEffect(check, [sheet]);

  const apply = async () => {
    setBusy(true);
    setProgress(0);
    try {
      const done = await client.call('sheet.apply', { rows: sheet.rows, skip: sheet.rows.map((_r, i) => i).filter((i) => off[i]) });
      const notes: string[] = [];
      if (done.missingFont > 0) notes.push(`${pluralize(done.missingFont, 'layer')} skipped for a missing font`);
      if (done.missing > 0) notes.push(`${pluralize(done.missing, 'row')} had no layer`);
      toast(`Updated ${pluralize(done.changed, 'layer')}${notes.length > 0 ? `. ${notes.join(', ')}.` : ''}`, done.changed === 0 && notes.length > 0);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not apply the sheet.', true);
    }
    check();
  };

  const changed = preview ? preview.changeCount : 0;
  const missing = preview ? preview.missing : 0;
  const bound = preview ? preview.bound : [];
  const ticked = bound.filter((row) => !off[row]).length;
  const kept = changed - Object.keys(off).filter((key) => off[Number(key)]).length;
  const notes: string[] = [];
  if (sheet.untouched > 0) notes.push(`${groupThousands(sheet.untouched)} without new text`);
  if (preview && preview.unchanged > 0) notes.push(`${groupThousands(preview.unchanged)} already the same`);
  if (sheet.duplicates > 0) notes.push(`${sheet.duplicates} repeated, the last one counts`);
  if (sheet.blank > 0) notes.push(`${sheet.blank} without a layer`);
  if (sheet.unknown.length > 0) notes.push(`${pluralize(sheet.unknown.length, 'key')} not in this file`);
  const changes = !preview || filter === 'missing' ? [] : filter === 'bound' ? preview.changes.filter((c) => c.bound) : preview.changes;
  const lost = !preview || filter === 'changed' || filter === 'bound' ? [] : preview.missingRows;
  const all = { all: changed + missing, changed, bound: bound.length, missing }[filter];
  const listed = changes.length + lost.length;

  return (
    <>
      <div class="copy-top">
        <Row
          lead={<IconTile icon={strings ? 'code' : 'spreadsheet'} tone="neutral" />}
          title={name}
          sub={notes.length > 0 ? notes.join(' · ') : pluralize(sheet.rows.length, 'row')}
          hint={notes.concat(sheet.unknown.slice(0, 10)).join('\n')}
          trail={<IconButton icon="x" label="Close this sheet" onClick={props.onClose} />}
        />
        {heads && heads.headers.length > 1 && <Select label="New text from" value={picked} options={heads.headers.map((h, i) => ({ value: String(i), label: h }))} onChange={setColumn} />}
        {sheet.error !== '' && <Notice kind="warn">{sheet.error}</Notice>}
        {busy && <Progress value={progress > 0 ? progress : undefined} />}
        {preview && changed + missing > 0 && (
          <Chips
            value={filter}
            options={[
              { value: 'all', label: 'All', count: changed + missing },
              { value: 'changed', label: 'Changed', count: changed },
              ...(bound.length > 0 ? [{ value: 'bound' as const, label: 'Variables', count: bound.length }] : []),
              { value: 'missing', label: 'Missing', count: missing },
            ]}
            onChange={setFilter}
          />
        )}
        {bound.length > 0 && filter !== 'missing' && (
          <div class="k-line">
            <span class="k-muted k-grow">
              {pluralize(bound.length, 'layer')} {bound.length === 1 ? 'shows' : 'show'} a variable, {ticked === 0 ? 'left unticked' : `${ticked} ticked`}
            </span>
            <Button size="s" variant="quiet" disabled={busy} onClick={() => setOff({ ...off, ...ticks(bound, ticked === bound.length) })}>
              {ticked === bound.length ? 'Untick' : 'Tick'} {bound.length === 1 ? 'it' : 'all'}
            </Button>
          </div>
        )}
      </div>
      <Body flush>
        {preview && changed + missing === 0 && sheet.error === '' && (
          <Empty
            icon="circle-check"
            title="Nothing to change"
            hint={sheet.rows.length === 0 && sheet.untouched > 0 ? 'The new text column is empty. If the edits are in another column, pick it above.' : 'Every row in this sheet already matches its layer.'}
          />
        )}
        {changes.map((c) => (
          <Row
            key={c.row}
            title={c.after === '' ? 'Empty' : oneLine(c.after)}
            sub={
              <>
                {c.before === '' ? 'Was empty' : oneLine(c.before)}
                {c.bound && <span class="copy-why">{UNTIES}</span>}
              </>
            }
            hint={`${c.path}\nNow: ${c.before}\nBecomes: ${c.after}`}
            selected={current === c.row}
            checked={!off[c.row]}
            onCheck={(on) => setOff({ ...off, [c.row]: !on })}
            onClick={() => {
              setCurrent(c.row);
              show([c.id]);
            }}
            trail={c.edited ? <Badge kind="warn">Edited since</Badge> : c.byName ? <Badge kind="info">Found by name</Badge> : undefined}
          />
        ))}
        {lost.map((r) => <Row key={`m${r.row}`} title={oneLine(r.text) || 'Empty'} sub={`Not found: ${r.label}`} trail={<Badge kind="fail">Missing</Badge>} />)}
        {all > listed && <div class="copy-note">And {all - listed} more.</div>}
      </Body>
      <Footer meta={missing > 0 ? `${pluralize(missing, 'row')} skipped, no layer` : ''}>
        <Button variant="primary" disabled={busy || kept <= 0} onClick={apply}>
          {kept > 0 ? `Apply ${pluralize(kept, 'change')}` : 'Apply'}
        </Button>
      </Footer>
    </>
  );
}

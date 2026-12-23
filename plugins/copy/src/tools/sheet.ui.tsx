// Text sheet, UI side: every string in the file, out to CSV, and an edited sheet back in by layer id.
import { useEffect, useMemo, useState } from 'preact/hooks';
import { Badge, Body, Button, Chips, DropZone, Empty, Footer, Icon, IconButton, IconTile, Notice, Progress, Row, SectionHeader, Segmented, Stats, TextArea, copyText, readText, safeName, saveFile, useBoot, useSelection, useStored, useToast, type Option } from '@ofp/kit';
import { pluralize } from '@ofp/shared';
import { client } from '../client';
import { oneLine } from '../components/Marked';
import { useShow } from '../components/show';
import { groupThousands } from '../lib/generate';
import { buildSheetCsv, parseSheet, sheetStats, type ParsedSheet } from '../lib/sheet';
import type { SheetPreview, SheetRead } from './sheet.main';

type Scope = 'selection' | 'page' | 'file';

interface Settings {
  scope: Scope;
  skipHidden: boolean;
  includeInstances: boolean;
}

const DEFAULTS: Settings = { scope: 'page', skipHidden: true, includeInstances: true };
const SCOPES: ReadonlyArray<Option<Scope>> = [
  { value: 'selection', label: 'Selection' },
  { value: 'page', label: 'This page' },
  { value: 'file', label: 'File' },
];
/** Enough to recognise the text. The file holds every string. */
const LIST_ROWS = 100;

interface Loaded {
  name: string;
  sheet: ParsedSheet;
}

export function TextSheet() {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  return loaded ? <Changes loaded={loaded} onClose={() => setLoaded(null)} /> : <Strings onLoad={setLoaded} />;
}

/** The text in the file now: read it, export it, or bring an edited sheet in. */
function Strings(props: { onLoad: (loaded: Loaded) => void }) {
  const toast = useToast();
  const show = useShow();
  const boot = useBoot();
  const selection = useSelection();
  const [settings, setSettings, ready] = useStored<Settings>('sheet.settings', DEFAULTS);
  const [read, setRead] = useState<SheetRead | null>(null);
  const [problem, setProblem] = useState('');
  const [loading, setLoading] = useState(false);
  const [current, setCurrent] = useState('');
  const [pasting, setPasting] = useState(false);
  const [draft, setDraft] = useState('');
  const [refused, setRefused] = useState('');
  const options = { ...DEFAULTS, ...settings };
  const patch = (next: Partial<Settings>) => setSettings({ ...options, ...next });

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

  const stats = useMemo(() => (read ? sheetStats(read.rows) : null), [read]);
  const csv = useMemo(() => (read ? buildSheetCsv(read.rows) : ''), [read]);
  const count = read ? read.rows.length : 0;
  const fileName = `${safeName(boot.fileName || 'figma-file', 'figma-file')}-text.csv`;

  const load = (content: string, name: string) => {
    if (content.trim() === '') return;
    try {
      const sheet = parseSheet(content);
      if (sheet.rows.length === 0) setRefused('That sheet has a header but no rows.');
      else props.onLoad({ name, sheet });
    } catch (err) {
      setRefused(err instanceof Error ? err.message : 'Could not read that file.');
    }
  };

  const left: string[] = [];
  if (read && read.hidden > 0) left.push(`${pluralize(read.hidden, 'hidden layer')} left out`);
  if (read && read.inInstances > 0) left.push(`${pluralize(read.inInstances, 'layer')} inside instances left out`);

  return (
    <>
      <Body flush>
        <div class="copy-top">
          <Stats
            items={[
              { figure: stats ? groupThousands(stats.layers) : '0', label: count === 1 ? 'string' : 'strings' },
              { figure: read ? groupThousands(read.frames) : '0', label: read && read.frames === 1 ? 'frame' : 'frames' },
              { figure: stats ? groupThousands(stats.words) : '0', label: stats && stats.words === 1 ? 'word' : 'words' },
            ]}
          />
          <div class="k-line">
            <Segmented value={options.scope} options={SCOPES} onChange={(scope) => patch({ scope })} />
            <span class="copy-icons">
              <IconButton icon="eye-off" label="Include hidden layers" active={!options.skipHidden} onClick={() => patch({ skipHidden: !options.skipHidden })} />
              <IconButton icon="component" label="Include text inside instances" active={options.includeInstances} onClick={() => patch({ includeInstances: !options.includeInstances })} />
            </span>
          </div>
          {loading && !read && <Progress />}
          {problem !== '' && <Notice kind="warn">{problem}</Notice>}
          {pasting ? (
            <TextArea
              mono
              rows={4}
              value={draft}
              onInput={(content) => {
                setDraft(content);
                setRefused('');
                // One line is still being typed. A pasted sheet has a header and rows.
                if (content.trim().indexOf('\n') !== -1) load(content, 'Pasted sheet');
              }}
              placeholder={'id,page,path,text\n12:34,Home,Hero / Title,Welcome back'}
            />
          ) : (
            <DropZone
              accept=".csv,.txt"
              title="Import an edited sheet"
              hint="Drop the CSV here or click to choose it"
              onFiles={(files) =>
                readText(files[0]).then(
                  (content) => load(content, files[0].name),
                  () => toast('Could not read that file.', true),
                )
              }
            />
          )}
          {refused !== '' && <Notice kind="warn">{refused}</Notice>}
          <div class="k-line k-between">
            <span class="k-muted">Text lands back on its layer by id</span>
            <Button variant="quiet" size="s" onClick={() => setPasting(!pasting)}>
              {pasting ? 'Choose a file' : 'Paste instead'}
            </Button>
          </div>
        </div>
        {read && count === 0 && problem === '' && <Empty icon="text" title="No text layers here" hint="Look on the whole page or in the file, or include hidden layers and instances." />}
        {read && count > 0 && (
          <>
            <SectionHeader inset title="Strings" meta={left.length > 0 ? left.join(', ') : undefined} />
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
              />
            ))}
            {count > LIST_ROWS && <div class="copy-note">The export holds {pluralize(count - LIST_ROWS, 'more string')}.</div>}
          </>
        )}
      </Body>
      <Footer meta={loading ? 'Reading' : count > 0 ? fileName : ''}>
        <Button
          disabled={count === 0 || loading}
          onClick={() => {
            const ok = copyText(csv);
            toast(ok ? 'Copied as CSV' : 'Could not copy. Use Export instead.', !ok);
          }}
        >
          Copy
        </Button>
        <Button
          variant="primary"
          disabled={count === 0 || loading}
          onClick={() => {
            saveFile(fileName, csv, 'text/csv');
            toast(`Saved ${fileName}`);
          }}
        >
          {count > 0 ? `Export ${pluralize(count, 'string')}` : 'Export'}
        </Button>
      </Footer>
    </>
  );
}

type Filter = 'all' | 'changed' | 'missing';

/** What an edited sheet would do to the file, row by row, before anything is changed. */
function Changes(props: { loaded: Loaded; onClose: () => void }) {
  const { name, sheet } = props.loaded;
  const toast = useToast();
  const show = useShow();
  const [preview, setPreview] = useState<SheetPreview | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [current, setCurrent] = useState('');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);

  useEffect(() => client.on<{ done: number; total: number }>('sheet.progress', (p) => setProgress(p.total > 0 ? p.done / p.total : 0)), []);

  const check = () => {
    setBusy(true);
    setProgress(0);
    client.call('sheet.preview', { rows: sheet.rows }).then(
      (next) => {
        setPreview(next);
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
      const done = await client.call('sheet.apply', { rows: sheet.rows });
      const notes: string[] = [];
      if (done.missingFont > 0) notes.push(`${pluralize(done.missingFont, 'layer')} skipped for a missing font`);
      if (done.missing > 0) notes.push(`${pluralize(done.missing, 'row')} had no layer`);
      toast(`Updated ${pluralize(done.changed, 'layer')}${notes.length > 0 ? `. ${notes.join(', ')}.` : ''}`, done.changed === 0 && notes.length > 0);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not apply the sheet.', true);
    }
    check();
  };

  const texts = useMemo(() => {
    const byId: Record<string, string> = {};
    for (const r of sheet.rows) byId[r.id] = r.text;
    return byId;
  }, [sheet]);

  const changed = preview ? preview.changeCount : 0;
  const missing = preview ? preview.missing : 0;
  const notes: string[] = [];
  if (preview) notes.push(`${groupThousands(preview.unchanged)} already the same`);
  if (sheet.duplicates > 0) notes.push(`${sheet.duplicates} repeated, the last one counts`);
  if (sheet.blank > 0) notes.push(`${sheet.blank} without an id`);
  const listed = preview ? (filter === 'missing' ? 0 : preview.changes.length) + (filter === 'changed' ? 0 : preview.missingIds.length) : 0;
  const all = (filter === 'missing' ? 0 : changed) + (filter === 'changed' ? 0 : missing);

  return (
    <>
      <div class="copy-top">
        <Row
          lead={<IconTile icon="file-text" />}
          title={name}
          sub={notes.length > 0 ? notes.join(' · ') : pluralize(sheet.rows.length, 'row')}
          hint={notes.join('\n')}
          trail={<IconButton icon="x" label="Close this sheet" onClick={props.onClose} />}
        />
        {busy && <Progress value={progress > 0 ? progress : undefined} />}
        {preview && changed + missing > 0 && (
          <Chips
            value={filter}
            options={[
              { value: 'all', label: 'All', count: changed + missing },
              { value: 'changed', label: 'Changed', count: changed },
              { value: 'missing', label: 'Missing', count: missing },
            ]}
            onChange={setFilter}
          />
        )}
      </div>
      <Body flush>
        {preview && changed + missing === 0 && <Empty icon="circle-check" title="Nothing to change" hint="Every row in this sheet already matches its layer." />}
        {preview &&
          filter !== 'missing' &&
          preview.changes.map((c) => (
            <Row
              key={c.id}
              title={c.after === '' ? 'Empty' : oneLine(c.after)}
              sub={c.before === '' ? 'Was empty' : oneLine(c.before)}
              hint={`${c.path}\nNow: ${c.before}\nBecomes: ${c.after}`}
              selected={current === c.id}
              onClick={() => {
                setCurrent(c.id);
                show([c.id]);
              }}
              trail={<Badge kind="info">Changed</Badge>}
            />
          ))}
        {preview && filter !== 'changed' && preview.missingIds.map((id) => <Row key={id} title={oneLine(texts[id] ?? '') || 'Empty'} sub={`No text layer has the id ${id}`} trail={<Badge kind="fail">Missing</Badge>} />)}
        {all > listed && <div class="copy-note">And {all - listed} more.</div>}
      </Body>
      <Footer meta={missing > 0 ? `${pluralize(missing, 'row')} skipped, no layer` : ''}>
        <Button variant="primary" disabled={busy || changed === 0} onClick={apply}>
          {changed > 0 ? `Apply ${pluralize(changed, 'change')}` : 'Apply'}
        </Button>
      </Footer>
    </>
  );
}

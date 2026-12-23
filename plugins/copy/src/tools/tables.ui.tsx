// Tables, UI side: paste rows and see the table before it is built, or read a table back out as CSV.
import { useEffect, useMemo, useState } from 'preact/hooks';
import { Body, Button, Footer, IconTile, Notice, NumberField, Progress, PropertyRow, Row, SectionHeader, Segmented, Slider, Stage, Toggle, copyText, safeName, saveFile, useSelection, useStored, useToast, type Option } from '@ofp/kit';
import { pluralize } from '@ofp/shared';
import { client } from '../client';
import { DataSource, useSourceLoader } from '../components/DataSource';
import { TableSketch } from '../components/TableSketch';
import { currentRows, rowsToText, type Loaded, type SourceRef } from '../lib/sources';
import { blankTable, checkTable, columnAlignments, parseTable, tableToCsv } from '../lib/tables';
import type { TableRead } from './tables.main';

type Delimiter = 'comma' | 'tab';

interface Settings {
  header: boolean;
  zebra: boolean;
  padding: number;
  fontSize: number;
  maxWidth: number;
  blankRows: number;
  blankColumns: number;
}

const DEFAULTS: Settings = { header: true, zebra: false, padding: 12, fontSize: 13, maxWidth: 280, blankRows: 4, blankColumns: 3 };
const DELIMITERS: ReadonlyArray<Option<Delimiter>> = [
  { value: 'comma', label: 'CSV' },
  { value: 'tab', label: 'TSV' },
];
/** Rows are kept for the next time the panel opens, up to this many characters. */
const KEEP_CHARS = 50000;

export function Tables() {
  const toast = useToast();
  const selection = useSelection();
  const [stored, setStored] = useStored<Settings>('tables.settings', DEFAULTS);
  const settings = { ...DEFAULTS, ...stored };
  const patch = (next: Partial<Settings>) => setStored({ ...settings, ...next });
  const [kept, setKept] = useStored<string>('tables.rows', '');
  const [typed, setTyped] = useState<string | null>(null);
  const [selected, setSelected] = useState<TableRead | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const loader = useSourceLoader(false);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [picking, setPicking] = useState(false);
  const [last, setLast] = useState<SourceRef | null>(null);

  const text = typed === null ? kept : typed;
  const setText = (next: string) => {
    setTyped(next);
    setKept(next.length <= KEEP_CHARS ? next : '');
  };
  const typeRows = (next: string) => {
    setText(next);
    // Edited rows are the person's own from here on, so they no longer follow the file or the service.
    setLoaded(null);
    setPicking(true);
  };
  const takeSource = (next: Loaded) => {
    setLoaded(next);
    setText(rowsToText(currentRows(next).rows));
    if (next.ref.kind !== 'rows') client.call('source.remember', { tool: 'tables', saved: { ref: next.ref, chosen: {}, uses: {} } }).catch(() => undefined);
  };

  useEffect(() => client.on<{ done: number; total: number }>('tables.progress', (p) => setProgress(p.total > 0 ? p.done / p.total : 0)), []);
  useEffect(() => {
    client.call('source.recall', { tool: 'tables' }).then(
      (saved) => setLast(saved ? saved.ref : null),
      () => undefined,
    );
  }, []);
  useEffect(() => {
    let alive = true;
    client.call('tables.read').then(
      (next) => alive && setSelected(next),
      () => alive && setSelected(null),
    );
    return () => {
      alive = false;
    };
  }, [selection]);

  const pasted = text.trim() !== '';
  const rows = useMemo(() => (pasted ? parseTable(text) : blankTable(settings.blankRows, settings.blankColumns, settings.header)), [pasted, text, settings.blankRows, settings.blankColumns, settings.header]);
  const check = checkTable(rows);
  const aligns = useMemo(() => columnAlignments(rows, settings.header), [rows, settings.header]);
  const numeric = aligns.filter((a) => a === 'right').length;

  const create = async () => {
    setBusy(true);
    setProgress(0);
    try {
      const made = await client.call('tables.create', { rows, header: settings.header, zebra: settings.zebra, padding: settings.padding, fontSize: settings.fontSize, maxWidth: settings.maxWidth });
      toast(`Created a ${made.rows} × ${made.columns} table${made.capped > 0 ? `. Long text wraps in ${pluralize(made.capped, 'column')}.` : ''}`);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not create the table.', true);
    }
    setBusy(false);
  };

  return (
    <>
      <Body>
        {selected && <SelectedTable table={selected} />}
        {check.problem ? <Notice kind="warn">{check.problem}</Notice> : <TableStage rows={rows} aligns={aligns} settings={settings} />}
        {busy && <Progress value={progress} />}

        <div class="k-stack">
          <SectionHeader title="Rows">
            {pasted && (
              <Button
                variant="quiet"
                size="s"
                onClick={() => {
                  setLoaded(null);
                  setText('');
                }}
              >
                Clear
              </Button>
            )}
          </SectionHeader>
          <DataSource loader={loader} loaded={loaded} onLoad={takeSource} text={text} onText={typeRows} open={picking || !loaded} onOpen={setPicking} last={last} placeholder={'Plan\tSeats\tPrice\nStarter\t3\t$12.00\nTeam\t10\t$49.00'} />
          {!pasted && (
            <PropertyRow label="Empty table">
              <NumberField value={settings.blankRows} min={1} max={200} step={1} suffix="rows" onInput={(n) => patch({ blankRows: Math.max(1, Math.round(n)) })} />
              <NumberField value={settings.blankColumns} min={1} max={40} step={1} suffix="columns" onInput={(n) => patch({ blankColumns: Math.max(1, Math.round(n)) })} />
            </PropertyRow>
          )}
        </div>

        <div class="copy-sliders">
          <Toggle label="First row is a header" checked={settings.header} onChange={(header) => patch({ header })} />
          <Toggle label="Shade every other row" checked={settings.zebra} onChange={(zebra) => patch({ zebra })} />
          <Slider label="Cell padding" value={settings.padding} min={0} max={64} suffix=" px" onInput={(padding) => patch({ padding })} />
          <Slider label="Text size" value={settings.fontSize} min={8} max={48} suffix=" px" onInput={(fontSize) => patch({ fontSize })} />
          <Slider label="Widest column" value={settings.maxWidth} min={50} max={1200} step={10} suffix=" px" onInput={(maxWidth) => patch({ maxWidth })} />
        </div>
        {!check.problem && (
          <span class="k-muted">
            Columns fit their text, up to the widest.{numeric > 0 ? ` ${numeric === 1 ? 'One column of numbers is' : `${numeric} columns of numbers are`} aligned right.` : ''} The table is auto layout, so you can restyle it.
          </span>
        )}
      </Body>
      <Footer meta={check.problem ? 'Nothing to build' : pluralize(check.cells, 'cell')}>
        <Button variant="primary" disabled={busy || check.problem !== null} onClick={create}>
          {check.problem ? 'Create table' : `Create ${check.rows} × ${check.columns} table`}
        </Button>
      </Footer>
    </>
  );
}

function TableStage(props: { rows: string[][]; aligns: Array<'left' | 'right'>; settings: Settings }) {
  const { settings } = props;
  return (
    <Stage height={192}>
      <TableSketch rows={props.rows} aligns={props.aligns} header={settings.header} zebra={settings.zebra} padding={settings.padding} fontSize={settings.fontSize} />
    </Stage>
  );
}

/** Shown while a table made here is selected: its text, edits included, goes back out as a file. */
function SelectedTable(props: { table: TableRead }) {
  const toast = useToast();
  const { table } = props;
  const [delimiter, setDelimiter] = useState<Delimiter>('comma');
  const text = tableToCsv(table.rows, delimiter === 'tab' ? '\t' : ',');
  const columns = table.rows.length > 0 ? table.rows[0].length : 0;
  const fileName = `${safeName(table.name, 'table')}.${delimiter === 'tab' ? 'tsv' : 'csv'}`;
  return (
    <div class="k-stack">
      <Row lead={<IconTile icon="table" tone="component" />} title={`${table.name} is selected`} sub={`${table.rows.length} × ${columns} · take its text out as a file`} />
      <div class="k-line">
        <Segmented value={delimiter} options={DELIMITERS} onChange={setDelimiter} />
        <Button
          size="s"
          onClick={() => {
            const ok = copyText(text);
            toast(ok ? 'Copied' : 'Could not copy. Use Save instead.', !ok);
          }}
        >
          Copy
        </Button>
        <Button
          size="s"
          icon="download"
          onClick={() => {
            saveFile(fileName, text, delimiter === 'tab' ? 'text/tab-separated-values' : 'text/csv');
            toast(`Saved ${fileName}`);
          }}
        >
          Save {delimiter === 'tab' ? 'TSV' : 'CSV'}
        </Button>
      </div>
      <div class="k-divider" />
    </div>
  );
}

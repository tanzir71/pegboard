// Asset list, UI side: every layer marked for export with its picture and what is wrong with it, presets for the
// selected layers, and all files in one ZIP.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Badge, Body, Button, Chips, Empty, Field, Footer, Notice, Progress, PropertyRow, Readout, Row, Segmented, Select, Thumb, saveFile, saveZip, safeName, useSelection, useStored, useToast, type ChipOption, type Option } from '@ofp/kit';
import { pluralize } from '@ofp/shared';
import { client } from '../client';
import { assetRows, formatsLabel, type AssetRow } from '../components/assetRows';
import { LayerTile, sizeText } from '../components/parts';
import { ASSET_NAMINGS, ASSET_PRESETS, assetPaths, findIssues, manifestCsv, parseSize, summarize, type AssetFormat, type AssetNaming } from '../lib/assets';
import type { AssetsList } from './assets.main';

type Scope = 'page' | 'selection';
type Filter = 'all' | 'problems' | 'none';

const SCOPES: ReadonlyArray<Option<Scope>> = [
  { value: 'page', label: 'Page' },
  { value: 'selection', label: 'Selection' },
];
const PRESETS: ReadonlyArray<Option<string>> = ASSET_PRESETS.map((p) => ({ value: p.id, label: p.label })).concat([{ value: 'custom', label: 'Another size' }]);
const FORMATS: ReadonlyArray<Option<AssetFormat>> = (['PNG', 'JPG', 'SVG', 'PDF'] as AssetFormat[]).map((f) => ({ value: f, label: f }));
/** Files asked for in one go, and pictures loaded for the list. */
const BATCH = 8;
const THUMBS = 60;
const MAX_ROWS = 200;

const EMPTY: Record<Filter, { title: string; hint: string }> = {
  all: { title: 'Nothing is marked for export', hint: "Select layers and add a preset below, or use Figma's Export panel." },
  problems: { title: 'No problems found', hint: 'File names are safe and different, and every bitmap has a 2x.' },
  none: { title: 'No layers to mark', hint: 'Select layers on the canvas. The ones without export settings are listed here.' },
};

export function Assets() {
  const toast = useToast();
  const selection = useSelection();
  const [scope, setScope] = useStored<Scope>('assets.scope', 'page');
  const [filter, setFilter] = useState<Filter>('all');
  const [list, setList] = useState<AssetsList | null>(null);
  const [tick, setTick] = useState(0);
  const [naming, setNaming] = useStored<AssetNaming>('assets.naming', 'figma');
  const [preset, setPreset] = useStored<string>('assets.preset', 'png-2');
  const [format, setFormat] = useState<AssetFormat>('PNG');
  const [size, setSize] = useState('512w');
  const [suffix, setSuffix] = useState('');
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [progress, setProgress] = useState<number | null>(null);
  const stopped = useRef(false);

  useEffect(() => {
    let alive = true;
    client.call('assets.list', { scope }).then(
      (next) => alive && setList(next),
      (err: Error) => toast(err.message, true),
    );
    return () => {
      alive = false;
    };
  }, [selection, scope, tick]);

  const items = list ? list.items : [];
  const issues = useMemo(() => findIssues(items), [list]);
  const summary = useMemo(() => summarize(items, issues), [list]);
  const rows = useMemo(() => assetRows(items, issues), [list]);
  // Pictures are made for the top of the list only, and given back when the list changes.
  useEffect(() => {
    let alive = true;
    const urls: string[] = [];
    if (list && list.items.length + list.unmarked.length > 0) {
      const ids = list.items.slice(0, THUMBS).concat(list.unmarked.slice(0, 10)).map((i) => i.id);
      client.call('assets.thumbs', { ids }).then(
        (result) => {
          if (!alive) return;
          const next: Record<string, string> = {};
          for (const t of result.thumbs) {
            next[t.id] = URL.createObjectURL(new Blob([t.bytes as BlobPart], { type: 'image/png' }));
            urls.push(next[t.id]);
          }
          setThumbs(next);
        },
        () => undefined,
      );
    }
    return () => {
      alive = false;
      for (const url of urls) URL.revokeObjectURL(url);
    };
  }, [list]);
  const troubled = useMemo(() => rows.filter((r) => r.problems.length > 0), [rows]);

  if (!list) {
    return (
      <Body>
        <Progress />
      </Body>
    );
  }

  const failed = (err: Error) => toast(err.message, true);
  const focus = (id: string) => {
    client.call('assets.focus', { ids: [id] }).then((result) => result.found === 0 && toast('That layer is no longer in the file', true), failed);
  };
  const add = () => {
    client.call('assets.add', preset === 'custom' ? { preset, custom: { format, size, suffix } } : { preset }).then((result) => {
      setTick(tick + 1);
      toast(result.changed > 0 ? `Added ${pluralize(result.added, 'export setting')} to ${pluralize(result.changed, 'layer')}` : 'The selected layers already have these settings');
    }, failed);
  };
  const clear = () => {
    client.call('assets.clear').then((result) => {
      setTick(tick + 1);
      toast(result.cleared > 0 ? `Cleared export settings on ${pluralize(result.cleared, 'layer')}` : 'The selected layers have no export settings');
    }, failed);
  };

  const zip = async () => {
    stopped.current = false;
    setProgress(0);
    const { files, extra } = assetPaths(items, naming);
    const byId = new Map(items.map((i): [string, (typeof items)[number]] => [i.id, i]));
    const out: Array<{ name: string; data: Uint8Array }> = [];
    let skipped = 0;
    let reason = '';
    try {
      for (let i = 0; i < files.length && !stopped.current; i += BATCH) {
        const batch = files.slice(i, i + BATCH);
        const result = await client.call('assets.export', { files: batch.map((f) => ({ id: f.id, setting: (byId.get(f.id) as (typeof items)[number]).settings[f.setting] })) });
        batch.forEach((wanted, at) => {
          const file = result.files[at];
          if (file && file.bytes) out.push({ name: wanted.path, data: file.bytes });
          else {
            skipped++;
            reason = file ? file.reason : 'no answer from Figma';
          }
        });
        setProgress(Math.min(1, (i + BATCH) / files.length));
      }
      if (stopped.current) toast('Stopped. Nothing was saved');
      else if (out.length === 0) toast(`No file could be made: ${reason}`, true);
      else {
        const text = new TextEncoder();
        saveZip(`${safeName(scope === 'selection' ? 'selected assets' : 'assets')}.zip`, out.concat(extra.map((e) => ({ name: e.path, data: text.encode(JSON.stringify(e.json, null, 2) + '\n') }))));
        toast(skipped > 0 ? `Saved ${pluralize(out.length, 'file')}. ${skipped} left out: ${reason}` : `Saved ${pluralize(out.length, 'file')}`, skipped > 0);
      }
    } catch (err) {
      toast((err as Error).message, true);
    }
    setProgress(null);
  };
  const vector = format === 'SVG' || format === 'PDF';

  const shown: AssetRow[] = filter === 'problems' ? troubled : filter === 'none' ? list.unmarked.map((item) => ({ item, problems: [] })) : rows;
  const chips: Array<ChipOption<Filter>> = [
    { value: 'all', label: 'All', count: rows.length },
    { value: 'problems', label: 'Problems', count: troubled.length },
    { value: 'none', label: 'No settings', count: list.unmarked.length },
  ];

  return (
    <>
      <Body flush>
        <div class="k-pad">
          <Readout value={pluralize(rows.length, 'asset')} caption={rows.length === 0 ? 'marked for export' : troubled.length > 0 ? `${troubled.length} with problems` : 'No problems found'}>
            <Segmented value={scope} options={SCOPES} onChange={setScope} />
          </Readout>
          <Chips value={filter} options={chips} onChange={setFilter} />
          {scope === 'selection' && list.scope === 'page' && <Notice>Nothing is selected, so the whole page is listed.</Notice>}
          {list.truncated && <Notice kind="warn">The list stopped at {items.length} layers. Narrow it with a selection.</Notice>}
        </div>
        {shown.length === 0 && <Empty icon={filter === 'problems' ? 'circle-check' : 'image-down'} title={EMPTY[filter].title} hint={EMPTY[filter].hint} />}
        {shown.slice(0, MAX_ROWS).map(({ item, problems }) => (
          <Row
            key={item.id}
            lead={thumbs[item.id] ? <Thumb src={thumbs[item.id]} color="var(--text-onbrand)" contain size={28} /> : <LayerTile type={item.type} />}
            title={item.name || '(no name)'}
            sub={filter === 'problems' ? problems.map((p) => p.detail).join('. ') : formatsLabel(item) || 'No export settings'}
            trail={
              problems.length > 0 ? (
                <Badge kind={problems[0].kind === 'duplicate' ? 'fail' : 'warn'}>{problems.length > 1 ? `${problems.length} problems` : problems[0].label}</Badge>
              ) : (
                <span class="k-data">{sizeText(item.width, item.height)}</span>
              )
            }
            hint={problems.length > 0 ? problems.map((p) => p.detail).join('. ') : 'Select on the canvas'}
            onClick={() => focus(item.id)}
          />
        ))}
        {shown.length > MAX_ROWS && <div class="handoff-end k-muted">And {shown.length - MAX_ROWS} more{filter === 'none' ? '' : ', all in the CSV'}.</div>}
      </Body>
      <div class="handoff-dock">
        {progress !== null && <Progress value={progress} />}
        {list.selected > 0 && (
          <>
            <div class="k-line k-between">
              <span class="k-clip">
                Add to <span class="k-strong">{pluralize(list.selected, 'selected layer')}</span>
              </span>
              <Button variant="quiet" size="s" onClick={clear}>
                Clear settings
              </Button>
            </div>
            <div class="handoff-add">
              <Select hint="Export settings to add" value={preset} options={PRESETS} onChange={setPreset} />
              <Button disabled={preset === 'custom' && !vector && parseSize(size) === null} onClick={add}>
                Add
              </Button>
            </div>
            {preset === 'custom' && (
              <div class="handoff-custom">
                <Select hint="Format" value={format} options={FORMATS} onChange={setFormat} />
                <Field value={vector ? '' : size} disabled={vector} placeholder={vector ? 'Any size' : '2x, 512w, 200h'} onInput={setSize} />
                <Field value={suffix} placeholder="Suffix" onInput={setSuffix} />
              </div>
            )}
          </>
        )}
        <PropertyRow label="Names in ZIP">
          <Select hint="How the files are named and sorted" value={naming} options={ASSET_NAMINGS} onChange={setNaming} />
        </PropertyRow>
        {naming === 'android' && items.some((i) => i.settings.some((f) => f.format === 'SVG')) && <span class="k-muted">SVGs get their own folder. Android Studio turns them into drawables on import.</span>}
      </div>
      <Footer meta={items.length > 0 ? `${pluralize(summary.files, 'file')} from ${pluralize(summary.layers, 'layer')}` : ''}>
        {progress === null ? (
          <Button
            disabled={items.length === 0}
            title="A list of every file, for a sheet or a ticket"
            onClick={() => {
              saveFile('assets.csv', manifestCsv(items), 'text/csv');
              toast('Saved assets.csv');
            }}
          >
            CSV
          </Button>
        ) : (
          <Button onClick={() => (stopped.current = true)}>Stop</Button>
        )}
        <Button variant="primary" disabled={items.length === 0 || progress !== null} onClick={() => void zip()}>
          Download ZIP
        </Button>
      </Footer>
    </>
  );
}

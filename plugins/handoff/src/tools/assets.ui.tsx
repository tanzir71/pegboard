// Asset list, UI side: every layer marked for export with what is wrong with it, and presets for the selected layers.
import { useEffect, useMemo, useState } from 'preact/hooks';
import { Badge, Body, Button, Chips, Empty, Footer, Notice, Progress, Readout, Row, Segmented, saveFile, useSelection, useStored, useToast, type ChipOption, type Option } from '@ofp/kit';
import { pluralize } from '@ofp/shared';
import { client } from '../client';
import { assetRows, formatsLabel, type AssetRow } from '../components/assetRows';
import { LayerTile, sizeText } from '../components/parts';
import { ASSET_PRESETS, findIssues, manifestCsv, summarize } from '../lib/assets';
import type { AssetsList } from './assets.main';

type Scope = 'page' | 'selection';
type Filter = 'all' | 'problems' | 'none';

const SCOPES: ReadonlyArray<Option<Scope>> = [
  { value: 'page', label: 'Page' },
  { value: 'selection', label: 'Selection' },
];
/** Short names for the preset buttons. The full name is the tooltip. */
const PRESET_LABELS: Record<string, string> = { 'png-2': 'PNG 1x 2x', 'png-3': 'PNG 1x 2x 3x', svg: 'SVG', pdf: 'PDF' };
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
  const add = (preset: string) => {
    client.call('assets.add', { preset }).then((result) => {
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
            lead={<LayerTile type={item.type} />}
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
        {list.selected > 0 ? (
          <>
            <div class="k-line k-between">
              <span class="k-clip">
                Add to <span class="k-strong">{pluralize(list.selected, 'selected layer')}</span>
              </span>
              <Button variant="quiet" size="s" onClick={clear}>
                Clear settings
              </Button>
            </div>
            <div class="handoff-presets">
              {ASSET_PRESETS.map((p) => (
                <Button key={p.id} size="s" title={`Add ${p.label}`} onClick={() => add(p.id)}>
                  {PRESET_LABELS[p.id] ?? p.label}
                </Button>
              ))}
            </div>
          </>
        ) : (
          <span class="k-muted">Select layers on the canvas to add or clear export settings.</span>
        )}
      </div>
      <Footer meta={items.length > 0 ? `${pluralize(summary.files, 'file')} from ${pluralize(summary.layers, 'layer')}` : ''}>
        <Button
          variant="primary"
          disabled={items.length === 0}
          onClick={() => {
            saveFile('assets.csv', manifestCsv(items), 'text/csv');
            toast('Saved assets.csv');
          }}
        >
          Download CSV
        </Button>
      </Footer>
    </>
  );
}

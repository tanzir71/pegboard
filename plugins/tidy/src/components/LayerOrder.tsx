// The layer list as it is next to the list in order, for the page and every frame without auto layout.
import { useEffect, useRef, useState } from 'preact/hooks';
import { Badge, Body, Button, Empty, Footer, Icon, Notice, Progress, Row, Segmented, Select, useSelection, useStored, useToast, type Option } from '@ofp/kit';
import { client } from '../client';
import { countOf, dots, formatCount } from '../lib/labels';
import type { StackBy } from '../lib/stack';
import type { CleanScope, StackEntry, StackScan } from '../tools/clean.main';
import { LayerTile, layerVisual } from './LayerTile';

const SCOPES: ReadonlyArray<Option<CleanScope>> = [
  { value: 'page', label: 'Page' },
  { value: 'selection', label: 'Selection' },
];
const ORDERS: ReadonlyArray<Option<StackBy>> = [
  { value: 'position', label: 'By place on the canvas' },
  { value: 'name', label: 'By name' },
];
const LINES = 9;

function Column(props: { title: string; list: ReadonlyArray<StackEntry>; mark?: boolean; more: number }) {
  return (
    <div class="tidy-stack">
      <span class="k-label">{props.title}</span>
      {props.list.map((entry) => (
        <span key={entry.id} class={props.mark && entry.moves ? 'tidy-stack-line is-moved' : 'tidy-stack-line'} title={entry.name}>
          <Icon name={layerVisual(entry.type).icon} size={12} />
          <span class="k-clip">{entry.name}</span>
        </span>
      ))}
      {props.more > 0 && <span class="k-muted">{formatCount(props.more)} more</span>}
    </div>
  );
}

export function LayerOrder() {
  const sel = useSelection();
  const toast = useToast();
  const [scope, setScope] = useStored<CleanScope>('clean.orderScope', 'page');
  const [by, setBy] = useStored<StackBy>('clean.orderBy', 'position');
  const [scan, setScan] = useState<StackScan | null>(null);
  const [out, setOut] = useState<Record<string, true>>({});
  const [shown, setShown] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const turn = useRef(0);

  const rescan = () => {
    const mine = ++turn.current;
    return client.call('clean.order', { scope, by }).then(
      (next) => mine === turn.current && setScan(next),
      (err: Error) => mine === turn.current && toast(err.message, true),
    );
  };
  useEffect(() => {
    setScan(null);
    setOut({});
    rescan();
  }, [scope, by, scope === 'selection' ? sel : null]);

  const rows = scan ? scan.rows : [];
  const row = rows.filter((r) => r.id === shown)[0] || rows[0];
  const picked = rows.filter((r) => !out[r.id]);

  const apply = async () => {
    setBusy(true);
    try {
      const done = await client.call('clean.sort', { parents: picked.map((r) => r.id), by });
      toast(dots([`Sorted ${countOf(done.lists, 'list')}, moved ${countOf(done.moved, 'layer')}`, done.failed > 0 && `${done.failed} could not be sorted`]), done.failed > 0);
      await rescan();
    } catch (err) {
      toast((err as Error).message, true);
    } finally {
      setBusy(false);
    }
  };

  const left = scan ? dots([scan.sorted > 0 && `${formatCount(scan.sorted)} already in order`, scan.autoLayout > 0 && `${formatCount(scan.autoLayout)} with auto layout left alone`, scan.tangled > 0 && `${formatCount(scan.tangled)} overlap too much to sort`]) : '';
  return (
    <>
      <Body flush>
        <div class="k-pad">
          <div class="k-line">
            <Segmented value={scope} options={SCOPES} onChange={setScope} />
            <Select hint="The order the layers panel gets" value={by} options={ORDERS} onChange={setBy} />
          </div>
          {(busy || !scan) && <Progress />}
          {row && (
            <div class="tidy-stacks">
              <Column title="Now" list={row.before.slice(0, LINES)} more={row.total - LINES} />
              <Column title="Sorted" list={row.after.slice(0, LINES)} mark more={row.total - LINES} />
            </div>
          )}
          {row && row.held > 0 && <Notice>{countOf(row.held, 'layer')} {row.held === 1 ? 'keeps its' : 'keep their'} place because {row.held === 1 ? 'it overlaps' : 'they overlap'} others. The design looks the same after.</Notice>}
        </div>
        {scan && rows.length === 0 && (
          <Empty
            icon="sort"
            title={scope === 'selection' && scan.sorted + scan.autoLayout === 0 ? 'Select frames to sort their layers' : 'Every list is in order'}
            hint={left || 'Frames with auto layout keep their order, because it is their layout.'}
          />
        )}
        {rows.map((r) => (
          <Row
            key={r.id}
            lead={<LayerTile type={r.type} />}
            title={r.name}
            sub={dots([countOf(r.total, 'layer'), r.path || 'The page itself'])}
            selected={!!row && r.id === row.id}
            checked={!out[r.id]}
            onCheck={(on) => {
              const next = { ...out };
              if (on) delete next[r.id];
              else next[r.id] = true;
              setOut(next);
            }}
            onClick={() => setShown(r.id)}
            trail={<Badge kind={out[r.id] ? 'neutral' : 'info'}>{formatCount(r.moved)} move</Badge>}
          />
        ))}
        {rows.length > 0 && left && (
          <div class="k-pad">
            <span class="k-muted">{left}.</span>
          </div>
        )}
      </Body>
      <Footer meta="One undo brings the old order back">
        <Button variant="primary" disabled={busy || picked.length === 0} onClick={apply}>
          Sort {picked.length > 0 ? countOf(picked.length, 'list') : ''}
        </Button>
      </Footer>
    </>
  );
}

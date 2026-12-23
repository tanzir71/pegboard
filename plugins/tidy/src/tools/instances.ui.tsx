// Instances, UI side: one row per component in use, and what can be done with all instances of the ticked ones.
import { useEffect, useRef, useState } from 'preact/hooks';
import { Badge, Body, Button, Checkbox, Chips, Empty, Footer, IconButton, IconTile, Notice, Progress, Row, SearchField, Segmented, useSelection, useStored, useToast, type BadgeKind, type ChipOption, type Option } from '@ofp/kit';
import { client } from '../client';
import { LongList } from '../components/LongList';
import { filterUsage, sourceLabel, usageLabel, variantLabel, type UsageRow } from '../lib/instances';
import { countOf, dots, formatCount } from '../lib/labels';
import type { InstanceDone, InstanceScan, InstanceScope, SwapTarget } from './instances.main';

type Action = 'reset' | 'detach' | 'swap';
type Filter = 'all' | 'local' | 'library' | 'missing';

const SCOPES: ReadonlyArray<Option<InstanceScope>> = [
  { value: 'page', label: 'This page' },
  { value: 'file', label: 'Whole file' },
];
const PAST: Record<Action, string> = { reset: 'Reset', detach: 'Detached', swap: 'Swapped' };

function outcome(action: Action, done: InstanceDone): string {
  return dots([
    `${PAST[action]} ${countOf(done.done, 'instance')}`,
    done.nested > 0 && `${formatCount(done.nested)} inside other instances left alone`,
    done.lostText > 0 && `${countOf(done.lostText, 'text')} not put back`,
    done.failed > 0 && `${done.failed} could not be changed`,
  ]);
}

const sourceOf = (row: UsageRow): Exclude<Filter, 'all'> => (row.missing ? 'missing' : row.local ? 'local' : 'library');
const BADGE: Record<Exclude<Filter, 'all'>, BadgeKind> = { missing: 'fail', local: 'neutral', library: 'info' };

export function Instances() {
  const sel = useSelection();
  const toast = useToast();
  const [scope, setScope] = useStored<InstanceScope>('instances.scope', 'page');
  const [keepText, setKeepText] = useStored<boolean>('instances.keepText', true);
  const [scan, setScan] = useState<InstanceScan | null>(null);
  const [target, setTarget] = useState<SwapTarget | null>(null);
  const [ticked, setTicked] = useState<string[]>([]);
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [confirming, setConfirming] = useState<'reset' | 'detach' | null>(null);
  const [busy, setBusy] = useState(true);
  const [progress, setProgress] = useState(0);
  const turn = useRef(0);

  const rescan = async () => {
    const mine = ++turn.current;
    setBusy(true);
    setProgress(0);
    try {
      const next = await client.call('instances.scan', { scope });
      if (mine !== turn.current) return;
      setScan(next);
      setTicked((now) => now.filter((id) => next.rows.some((r) => r.id === id)));
    } catch (err) {
      if (mine === turn.current) toast((err as Error).message, true);
    } finally {
      if (mine === turn.current) setBusy(false);
    }
  };

  useEffect(() => client.on<{ done: number; total: number }>('instances.progress', (p) => setProgress(p.total > 0 ? p.done / p.total : 0)), []);
  useEffect(() => {
    rescan();
  }, [scope]);

  // The swap target is whatever component or instance is selected on the canvas.
  useEffect(() => {
    let alive = true;
    client.call('instances.target').then(
      (next) => alive && setTarget(next),
      () => alive && setTarget(null),
    );
    return () => {
      alive = false;
    };
  }, [sel]);

  const rows = scan ? scan.rows : [];
  const picked = rows.filter((r) => ticked.indexOf(r.id) !== -1);
  const shown = filterUsage(filter === 'all' ? rows : rows.filter((r) => sourceOf(r) === filter), query);
  const tally = (kind: Exclude<Filter, 'all'>) => rows.filter((r) => sourceOf(r) === kind).length;
  const chips: Array<ChipOption<Filter>> = [{ value: 'all', label: 'All', count: rows.length }];
  if (tally('local') > 0) chips.push({ value: 'local', label: 'Local', count: tally('local') });
  if (tally('library') > 0) chips.push({ value: 'library', label: 'Library', count: tally('library') });
  if (tally('missing') > 0) chips.push({ value: 'missing', label: 'Missing', count: tally('missing') });

  const tick = (id: string, on: boolean) => {
    setTicked(on ? ticked.concat(id) : ticked.filter((t) => t !== id));
    setConfirming(null);
  };

  const select = async (r: UsageRow) => {
    try {
      const result = await client.call('instances.select', { componentIds: [r.id], scope });
      toast(dots([`Selected ${countOf(result.selected, 'instance')} of ${r.name}`, result.elsewhere > 0 && `${formatCount(result.elsewhere)} on other pages`]));
    } catch (err) {
      toast((err as Error).message, true);
    }
  };

  const run = async (action: Action) => {
    const request = { componentIds: picked.map((r) => r.id), scope };
    setBusy(true);
    setProgress(0);
    setConfirming(null);
    try {
      let done: InstanceDone;
      if (action === 'reset') done = await client.call('instances.reset', { ...request, keepText });
      else if (action === 'detach') done = await client.call('instances.detach', request);
      else done = await client.call('instances.swap', { ...request, targetId: target ? target.id : '' });
      toast(outcome(action, done), done.failed + done.lostText > 0);
      await rescan();
    } catch (err) {
      toast((err as Error).message, true);
      setBusy(false);
    }
  };

  if (scan && !busy && rows.length === 0 && scope === 'file') {
    return (
      <>
        <Body>
          <Segmented value={scope} options={SCOPES} onChange={setScope} />
          <Empty icon="component" title="No instances in this file" hint="Place a component on a page and it is counted here." />
        </Body>
        <Footer meta="0 instances" />
      </>
    );
  }

  const count = picked.reduce((n, r) => n + r.count, 0);
  const nested = picked.reduce((n, r) => n + r.nested, 0);
  const swappable = target ? picked.filter((r) => r.id !== target.id) : [];
  const swapCount = swappable.reduce((n, r) => n + r.count, 0);
  const ready = !!target && swapCount > 0;
  const what = picked.length === 1 ? usageLabel(picked[0]) : countOf(picked.length, 'component');

  return (
    <>
      <Body flush>
        <div class="k-pad">
          <div class="k-line">
            <div class="k-grow">
              <Segmented value={scope} options={SCOPES} onChange={setScope} />
            </div>
            <IconButton icon="refresh" label="Look again" disabled={busy} onClick={rescan} />
          </div>
          {busy && <Progress value={progress > 0 ? progress : undefined} />}
          {rows.length > 0 && <Chips value={filter} options={chips} onChange={setFilter} />}
          {rows.length > 12 && <SearchField value={query} onInput={setQuery} placeholder="Search components" />}
          {filter === 'library' && <Notice>Figma does not tell plugins which library a component comes from.</Notice>}
        </div>
        {scan && !busy && rows.length === 0 && <Empty icon="component" title="No instances on this page" hint="Place a component here, switch to a page that uses components, or look at the whole file." />}

        <LongList
          items={shown}
          rowHeight={44}
          render={(r) => {
            const variant = variantLabel(r.variant);
            return (
              <Row
                key={r.id}
                lead={<IconTile icon={r.missing ? 'alert' : 'component'} tone={r.missing ? 'danger' : 'component'} />}
                title={
                  variant ? (
                    <>
                      {r.name} <span class="k-muted">{variant}</span>
                    </>
                  ) : (
                    r.name
                  )
                }
                sub={dots([countOf(r.count, 'instance'), r.nested > 0 && `${formatCount(r.nested)} nested`])}
                hint={`Select the instances of ${usageLabel(r)}`}
                checked={ticked.indexOf(r.id) !== -1}
                onCheck={(on) => tick(r.id, on)}
                onClick={() => select(r)}
                trail={<Badge kind={BADGE[sourceOf(r)]}>{sourceLabel(r)}</Badge>}
              />
            );
          }}
        />

        {picked.length > 0 && (
          <div class="tidy-dock">
            {confirming ? (
              <Notice kind="warn">
                {confirming === 'detach'
                  ? `Detach ${countOf(count, 'instance')} of ${what}? They become plain frames and stop following the component. One undo brings them back.`
                  : `Reset ${countOf(count, 'instance')} of ${what}? Changed colours, sizes and layers go back to the component${keepText ? ', and the text stays' : ', the text too'}. One undo brings them back.`}
              </Notice>
            ) : (
              <>
                <Row
                  lead={<IconTile icon={ready ? 'component' : 'pointer'} tone={ready ? 'component' : 'neutral'} />}
                  title={ready && target ? `Swap to ${usageLabel(target)}` : 'Nothing to swap to yet'}
                  sub={target && !ready ? 'The selected layer uses this same component' : target ? 'From your selection, overrides are kept' : 'Select a component or instance on the canvas'}
                />
                <div class="k-line">
                  <div class="k-grow">
                    <Checkbox checked={keepText} onChange={setKeepText}>
                      Keep text on reset
                    </Checkbox>
                  </div>
                  <Button size="s" disabled={busy || count === 0} onClick={() => setConfirming('reset')}>
                    Reset
                  </Button>
                  <Button size="s" disabled={busy || count === 0} onClick={() => setConfirming('detach')}>
                    Detach
                  </Button>
                </div>
              </>
            )}
          </div>
        )}
      </Body>
      {confirming ? (
        <Footer meta={nested > 0 ? `${formatCount(nested)} nested stay as they are` : 'One undo brings them back'}>
          <Button onClick={() => setConfirming(null)}>Cancel</Button>
          <Button variant="danger" disabled={busy} onClick={() => run(confirming)}>
            {confirming === 'detach' ? 'Detach' : 'Reset'} {formatCount(count)}
          </Button>
        </Footer>
      ) : (
        <Footer meta={picked.length > 0 ? dots([what, nested > 0 && `${formatCount(nested)} nested stay`]) : scan ? dots([countOf(scan.totals.components, 'component'), countOf(scan.totals.instances, 'instance')]) : 'Scanning'}>
          <Button variant="primary" disabled={busy || !ready} onClick={() => run('swap')}>
            Swap {ready ? formatCount(swapCount) : ''}
          </Button>
        </Footer>
      )}
    </>
  );
}

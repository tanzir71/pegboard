// Instances, UI side: one row per component used on the page, and what can be done with all instances of the picked one.
import { useEffect, useState } from 'preact/hooks';
import { Badge, Body, Button, Chips, Empty, Footer, IconButton, IconTile, Notice, Progress, Row, useSelection, useToast, type BadgeKind, type ChipOption } from '@ofp/kit';
import { client } from '../client';
import { sourceLabel, usageLabel, variantLabel, type UsageRow } from '../lib/instances';
import { countOf, dots, formatCount } from '../lib/labels';
import type { InstanceDone, InstanceScan, SwapTarget } from './instances.main';

type Action = 'reset' | 'detach' | 'swap';
type Filter = 'all' | 'local' | 'library' | 'missing';

const PAST: Record<Action, string> = { reset: 'Reset overrides on', detach: 'Detached', swap: 'Swapped' };

function outcome(action: Action, done: InstanceDone): string {
  return dots([
    `${PAST[action]} ${countOf(done.done, 'instance')}`,
    done.nested > 0 && `${done.nested} inside other instances left alone`,
    done.failed > 0 && `${done.failed} could not be changed`,
  ]);
}

const sourceOf = (row: UsageRow): Exclude<Filter, 'all'> => (row.missing ? 'missing' : row.local ? 'local' : 'library');
const BADGE: Record<Exclude<Filter, 'all'>, BadgeKind> = { missing: 'fail', local: 'neutral', library: 'info' };

export function Instances() {
  const sel = useSelection();
  const toast = useToast();
  const [scan, setScan] = useState<InstanceScan | null>(null);
  const [target, setTarget] = useState<SwapTarget | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);

  const rescan = async () => {
    setBusy(true);
    setProgress(0);
    try {
      setScan(await client.call('instances.scan'));
    } catch (err) {
      toast((err as Error).message, true);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    rescan();
    return client.on<{ done: number; total: number }>('instances.progress', (p) => setProgress(p.total > 0 ? p.done / p.total : 0));
  }, []);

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
  const row: UsageRow | null = rows.find((r) => r.id === picked) ?? null;
  const shown = filter === 'all' ? rows : rows.filter((r) => sourceOf(r) === filter);
  const tally = (kind: Exclude<Filter, 'all'>) => rows.filter((r) => sourceOf(r) === kind).length;
  const chips: Array<ChipOption<Filter>> = [{ value: 'all', label: 'All', count: rows.length }];
  if (tally('local') > 0) chips.push({ value: 'local', label: 'Local', count: tally('local') });
  if (tally('library') > 0) chips.push({ value: 'library', label: 'Library', count: tally('library') });
  if (tally('missing') > 0) chips.push({ value: 'missing', label: 'Missing', count: tally('missing') });

  const pick = (id: string) => {
    setPicked(id === picked ? null : id);
    setConfirming(false);
  };

  const select = async (r: UsageRow) => {
    try {
      const result = await client.call('instances.select', { componentId: r.id });
      toast(`Selected ${countOf(result.selected, 'instance')} of ${r.name}`);
    } catch (err) {
      toast((err as Error).message, true);
    }
  };

  const run = async (action: Action, r: UsageRow) => {
    setBusy(true);
    setProgress(0);
    setConfirming(false);
    try {
      let done: InstanceDone;
      if (action === 'reset') done = await client.call('instances.reset', { componentId: r.id });
      else if (action === 'detach') done = await client.call('instances.detach', { componentId: r.id });
      else done = await client.call('instances.swap', { componentId: r.id, targetId: target ? target.id : '' });
      toast(outcome(action, done), done.failed > 0);
      setScan(await client.call('instances.scan'));
    } catch (err) {
      toast((err as Error).message, true);
    } finally {
      setBusy(false);
    }
  };

  if (scan && rows.length === 0) {
    return (
      <>
        <Body>
          <Empty icon="component" title="No instances on this page" hint="Place a component here, or switch to a page that uses components.">
            <Button size="s" disabled={busy} onClick={rescan}>
              Scan again
            </Button>
          </Empty>
        </Body>
        <Footer meta="0 instances" />
      </>
    );
  }

  const sameTarget = !!row && !!target && target.id === row.id;
  const canSwap = !!row && !!target && !sameTarget && row.count > 0;

  return (
    <>
      <Body flush>
        <div class="k-pad">
          <div class="k-line">
            <div class="k-grow">
              <Chips value={filter} options={chips} onChange={setFilter} />
            </div>
            <IconButton icon="refresh" label="Scan the page again" disabled={busy} onClick={rescan} />
          </div>
          {busy && <Progress value={progress > 0 ? progress : undefined} />}
        </div>

        {shown.map((r) => {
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
              hint={usageLabel(r)}
              selected={r.id === picked}
              onClick={() => pick(r.id)}
              trail={
                <>
                  <Badge kind={BADGE[sourceOf(r)]}>{sourceLabel(r)}</Badge>
                  <IconButton icon="pointer" size="s" label="Select its instances on the canvas" disabled={busy} onClick={() => select(r)} />
                  <IconButton icon="undo" size="s" label={`Reset the overrides on ${countOf(r.count, 'instance')}`} disabled={busy || r.count === 0} onClick={() => run('reset', r)} />
                </>
              }
            />
          );
        })}

        {row && (
          <div class="tidy-dock">
            {confirming ? (
              <Notice kind="warn">
                Detach {countOf(row.count, 'instance')} of {usageLabel(row)}? They become plain frames and stop following the component. One undo brings them back.
              </Notice>
            ) : (
              <Row
                lead={<IconTile icon={target && !sameTarget ? 'component' : 'pointer'} tone={target && !sameTarget ? 'component' : 'neutral'} />}
                title={target && !sameTarget ? `Swap to ${usageLabel(target)}` : 'Nothing to swap to yet'}
                sub={sameTarget ? 'The selected layer uses this same component' : target ? 'From your selection on the canvas' : 'Select a component or instance on the canvas'}
                trail={
                  <Button size="s" disabled={busy || row.count === 0} onClick={() => setConfirming(true)}>
                    Detach
                  </Button>
                }
              />
            )}
          </div>
        )}
      </Body>
      {row && confirming ? (
        <Footer meta={row.nested > 0 ? `${formatCount(row.nested)} nested stay as they are` : 'One undo brings them back'}>
          <Button onClick={() => setConfirming(false)}>Cancel</Button>
          <Button variant="danger" disabled={busy} onClick={() => run('detach', row)}>
            Detach {formatCount(row.count)}
          </Button>
        </Footer>
      ) : (
        <Footer meta={row ? dots([row.name, row.nested > 0 && `${formatCount(row.nested)} nested stay`]) : scan ? dots([countOf(scan.totals.components, 'component'), countOf(scan.totals.instances, 'instance')]) : 'Scanning'}>
          <Button variant="primary" disabled={busy || !row || !canSwap} onClick={() => row && run('swap', row)}>
            Swap {row ? formatCount(row.count) : ''}
          </Button>
        </Footer>
      )}
    </>
  );
}

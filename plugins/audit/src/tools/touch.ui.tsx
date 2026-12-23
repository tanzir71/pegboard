// Touch targets, UI side: how many targets are too small, then one row per target drawn against the chosen minimum.
import { useMemo, useState } from 'preact/hooks';
import { Badge, Body, Button, Chips, Empty, Footer, Meter, Notice, Progress, PropertyRow, Readout, Row, Segmented, useSelection, useStored, type ChipOption, type Option } from '@ofp/kit';
import { num, pluralize } from '@ofp/shared';
import { client } from '../client';
import { parentPath } from '../components/model';
import { Failed, GapTile, Loading, LongList, SizeTile, Top } from '../components/parts';
import { useScan } from '../components/scan';
import { scanLabel, scopeMeta, thousands } from '../lib/scope';
import { MIN_GAP, MIN_NOTES, assess, formatSize, type MinSize } from '../lib/targets';

type MinKey = '24' | '44' | '48';
type Filter = 'all' | 'small' | 'close' | 'fine';

const SIZES: ReadonlyArray<Option<MinKey>> = [
  { value: '24', label: '24' },
  { value: '44', label: '44' },
  { value: '48', label: '48' },
];
const STANDARD: Record<MinSize, string> = { 24: 'WCAG AA', 44: 'WCAG AAA', 48: 'Material' };

export function Touch() {
  const sel = useSelection();
  const [minKey, setMinKey] = useStored<MinKey>('touch.min', '44');
  const [filter, setFilter] = useState<Filter>('all');
  const [open, setOpen] = useState<string | null>(null);
  const scan = useScan((scope) => client.call('touch.scan', { scope }));
  const data = scan.data;
  const min = (minKey === '24' ? 24 : minKey === '48' ? 48 : 44) as MinSize;
  const result = useMemo(() => (data ? assess(data.targets, min) : null), [data, min]);

  if (!data || !result) {
    return (
      <>
        <Body flush>{scan.error && !scan.busy ? <Failed title="Could not read the targets" error={scan.error} onRetry={scan.rescan} /> : <Loading text="Looking for buttons, links and fields" part={scan.progress ? scan.progress.part : undefined} />}</Body>
        <Footer meta={scan.progress ? `${thousands(scan.progress.done)} layers checked` : ''} />
      </>
    );
  }

  const total = data.targets.length;
  const small = result.small.length;
  const chips: Array<ChipOption<Filter>> = [
    { value: 'all', label: 'All', count: total },
    { value: 'small', label: 'Too small', count: small },
    { value: 'close', label: 'Too close', count: result.pairs.length },
    { value: 'fine', label: 'Pass', count: result.fine.length },
  ];
  const pick = (key: string, ids: string[]) => {
    setOpen(key);
    scan.focus(ids);
  };
  const showSmall = filter === 'all' || filter === 'small';
  // Every target is listed once under All. A crowded pair is made of two of them, so pairs have their own chip.
  const showClose = filter === 'close';
  const showFine = filter === 'all' || filter === 'fine';
  const nothing = (filter === 'small' && small === 0) || (filter === 'close' && result.pairs.length === 0) || (filter === 'fine' && result.fine.length === 0);

  return (
    <>
      <Body flush>
        <Top>
          <Readout
            value={small > 0 ? `${thousands(small)} of ${thousands(total)}` : thousands(total)}
            caption={small > 0 ? `${total === 1 ? 'target' : 'targets'} too small` : total > 0 ? `${total === 1 ? 'target' : 'targets'}, all at least ${min} × ${min} px` : 'targets found'}
            tone={small === 0 && total > 0 ? 'success' : undefined}
          />
          {scan.busy ? (
            <Progress value={scan.progress ? scan.progress.part : undefined} />
          ) : (
            <Meter
              parts={[
                { value: small, kind: 'fail', label: 'too small' },
                { value: result.fine.length, kind: 'pass', label: 'large enough' },
              ]}
            />
          )}
          <div title={MIN_NOTES[min]}>
            <PropertyRow label="Minimum size" value={STANDARD[min]}>
              <div class="audit-fill">
                <Segmented value={minKey} options={SIZES} onChange={setMinKey} />
              </div>
            </PropertyRow>
          </div>
          {total > 0 && <Chips value={filter} options={chips} onChange={setFilter} />}
        </Top>
        {total === 0 && <Empty icon="touch" title="No targets found" hint="Nothing here has a prototype interaction or a name such as button, link, tab, input or toggle. Name your controls or add interactions, then scan again." />}
        {total > 0 && nothing && <Empty icon="circle-check" title="Nothing in this group" hint={filter === 'close' ? `No two small targets are less than ${MIN_GAP} px apart.` : filter === 'small' ? `Every target is at least ${min} px on both sides.` : `No target reaches ${min} px on both sides yet.`} />}
        {showSmall && (
          <LongList
            key={`small-${min}`}
            items={result.small}
            row={(t) => (
              <Row
                key={t.id}
                lead={<SizeTile width={t.width} height={t.height} min={min} ok={false} />}
                title={t.name}
                sub={`${formatSize(t.width, t.height)}, needs ${min}`}
                hint={`${t.path}\n${t.why}`}
                selected={open === t.id}
                trail={<Badge kind="fail">Too small</Badge>}
                onClick={() => pick(t.id, [t.id])}
              />
            )}
          />
        )}
        {showClose && (
          <LongList
            key={`close-${min}`}
            items={result.pairs}
            row={(pair) => {
              const key = `${pair.a.id}|${pair.b.id}`;
              return (
                <Row
                  key={key}
                  lead={<GapTile />}
                  title={`${pair.a.name} and ${pair.b.name}`}
                  sub={`${num(pair.gap, 1)} px apart, needs ${MIN_GAP}`}
                  hint={`${pair.a.path}\n${pair.b.path}`}
                  selected={open === key}
                  trail={<Badge kind="warn">Too close</Badge>}
                  onClick={() => pick(key, [pair.a.id, pair.b.id])}
                />
              );
            }}
          />
        )}
        {showFine && (
          <LongList
            key={`fine-${min}`}
            items={result.fine}
            row={(t) => (
              <Row
                key={t.id}
                lead={<SizeTile width={t.width} height={t.height} min={min} ok />}
                title={t.name}
                sub={`${formatSize(t.width, t.height)} · ${parentPath(t.path, t.name) || t.why}`}
                hint={`${t.path}\n${t.why}`}
                selected={open === t.id}
                trail={<Badge kind="pass">Pass</Badge>}
                onClick={() => pick(t.id, [t.id])}
              />
            )}
          />
        )}
        {total > 0 && (
          <div class="audit-end">
            <Notice>
              A target is any layer with a prototype interaction, and any frame, component or instance named like a control. Its size is the layer's own box: padding added by a parent does not count.
              {data.hidden > 0 ? ` ${pluralize(data.hidden, 'hidden layer')} left out.` : ''}
            </Notice>
          </div>
        )}
      </Body>
      <Footer meta={scan.busy && scan.progress ? `${thousands(scan.progress.done)} layers checked` : scopeMeta(data.scope, total, 'target')}>
        <Button disabled={scan.busy} onClick={scan.rescan}>
          {scanLabel(scan.moved, sel.count)}
        </Button>
        <Button variant="primary" title="Select every target that is too small" disabled={scan.busy || small === 0} onClick={() => pick('', result.small.map((t) => t.id))}>
          {small > 0 ? `Select ${thousands(small)}` : 'Select'}
        </Button>
      </Footer>
    </>
  );
}

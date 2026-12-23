// Contrast, the view for icons and control borders: everything that has to reach 3 to 1 without being text.
import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useMemo, useState } from 'preact/hooks';
import { Badge, Body, Button, Card, Chips, Empty, Footer, IconTile, Meter, Notice, Progress, Readout, Row, SectionHeader, Swatch, useSelection, useToast, type ChipOption } from '@ofp/kit';
import { pluralize } from '@ofp/shared';
import { client } from '../client';
import { parentPath, shortRatio } from '../components/model';
import { Failed, Loading, LongList, ShapeTile, Top } from '../components/parts';
import { MeasuredDetail, useSamples } from '../components/sampling';
import type { Scan } from '../components/scan';
import { readMeasured, type Measured } from '../lib/measured';
import { NONTEXT_RATIO, sortShapes, type ShapeResult, type ShapeRow } from '../lib/nontext';
import { nextScope, scanLabel, thousands } from '../lib/scope';

type Filter = 'all' | 'fail' | ShapeRow['kind'];
type Item = ShapeRow & { measured?: Measured };

const matches = (row: ShapeRow, filter: Filter) => filter === 'all' || (filter === 'fail' ? !row.ok : row.kind === filter);

export function ShapeContrast(props: { scan: Scan<ShapeResult>; tabs: ComponentChildren }) {
  const { scan } = props;
  const toast = useToast();
  const sel = useSelection();
  const [filter, setFilter] = useState<Filter>('all');
  const [open, setOpen] = useState<string | null>(null);
  const [applying, setApplying] = useState(false);
  const data = scan.data;
  const busy = scan.busy || applying;

  const over = useMemo(() => (data ? data.unmeasured : []), [data]);
  const samples = useSamples(over);
  const rows = useMemo(() => {
    const all: Item[] = data ? data.rows.slice() : [];
    for (const row of over) {
      const s = samples.found[row.id];
      if (!s) continue;
      const r = readMeasured(s.measured);
      all.push({ id: row.id, name: row.name, path: row.path, kind: 'icon', part: 'fill', fg: r.fg, bg: r.bg, ratio: r.low, ok: r.low >= NONTEXT_RATIO, fix: null, measured: s.measured });
    }
    return sortShapes(all) as Item[];
  }, [data, samples.found]);
  const rest = over.filter((row) => !samples.found[row.id]);
  const failing = rows.filter((r) => !r.ok);
  const fixable = failing.filter((r) => r.fix).map((r) => r.id);
  const shown = rows.filter((r) => matches(r, filter));

  useLayoutEffect(() => {
    const worst = rows.find((r) => !r.ok);
    setOpen(worst ? worst.id : null);
  }, [data]);

  const apply = (ids: string[]) => {
    if (!data || busy || ids.length === 0) return;
    const scope = nextScope(data.scope, false);
    setApplying(true);
    client.call('contrast.fixShapes', { ids }).then(
      (res) => {
        setApplying(false);
        if (res.applied === 0) toast(`Nothing changed. ${res.reason}`, true);
        else toast(`Recoloured ${pluralize(res.applied, 'layer')}${res.skipped > 0 ? `. ${res.skipped} skipped: ${res.reason}` : ''}`);
        scan.run(scope);
      },
      (err: Error) => {
        setApplying(false);
        toast(err.message, true);
      },
    );
  };

  if (!data) {
    return (
      <>
        <Body flush>
          <Top>{props.tabs}</Top>
          {scan.error && !scan.busy ? <Failed title="Could not read the layers" error={scan.error} onRetry={scan.rescan} /> : <Loading text="Reading icons and controls" part={scan.progress ? scan.progress.part : undefined} />}
        </Body>
        <Footer meta={scan.progress ? `${thousands(scan.progress.done)} layers checked` : ''} />
      </>
    );
  }

  const icons = rows.filter((r) => r.kind === 'icon').length;
  const chips: Array<ChipOption<Filter>> = [
    { value: 'all', label: 'All', count: rows.length },
    { value: 'fail', label: 'Fail', count: failing.length },
    { value: 'icon', label: 'Icons', count: icons },
    { value: 'edge', label: 'Borders', count: rows.length - icons },
  ];

  return (
    <>
      <Body flush>
        <Top>
          {props.tabs}
          <Readout
            value={failing.length > 0 ? `${thousands(failing.length)} of ${thousands(rows.length)}` : thousands(rows.length)}
            caption={failing.length > 0 ? 'icons and borders under 3 to 1' : rows.length > 0 ? 'icons and borders, all reach 3 to 1' : 'icons and borders'}
            tone={failing.length === 0 && rows.length > 0 ? 'success' : undefined}
          />
          {busy ? (
            <Progress value={applying || !scan.progress ? undefined : scan.progress.part} />
          ) : (
            <Meter
              parts={[
                { value: failing.length, kind: 'fail', label: 'fail' },
                { value: rows.length - failing.length, kind: 'pass', label: 'pass' },
              ]}
            />
          )}
          {rows.length > 0 && <Chips value={filter} options={chips} onChange={setFilter} />}
        </Top>
        {rows.length === 0 && rest.length === 0 && <Empty icon="square" title="No icons or controls here" hint="Icons are small vector layers. Controls are found by name, such as Input, Checkbox or Switch." />}
        {rows.length > 0 && shown.length === 0 && <Empty icon="circle-check" title="Nothing in this group" hint={filter === 'fail' ? 'Every icon and border reaches 3 to 1.' : 'None of these in this scope.'} />}
        <LongList
          key={filter}
          items={shown}
          row={(row) => {
            const isOpen = row.id === open;
            const where = parentPath(row.path, row.name);
            return (
              <div key={row.id} class={isOpen ? 'audit-open' : undefined}>
                <Row
                  lead={<ShapeTile kind={row.kind} fg={row.fg} bg={row.bg} />}
                  title={row.name}
                  sub={row.measured ? 'Icon, measured at its weakest part' : `${row.kind === 'icon' ? 'Icon' : row.part === 'stroke' ? 'Border' : 'Fill, no border'} ${row.fg} on ${row.bg}`}
                  hint={row.path}
                  selected={isOpen}
                  trail={
                    <>
                      <span class="k-strong">{shortRatio(row.ratio)}</span>
                      <Badge kind={row.ok ? 'pass' : 'fail'}>{row.ok ? 'Pass' : 'Fail'}</Badge>
                    </>
                  }
                  onClick={() => {
                    setOpen(row.id);
                    scan.focus([row.id]);
                  }}
                />
                {isOpen && row.measured && <MeasuredDetail sample={samples.found[row.id]} need={NONTEXT_RATIO} where={where} />}
                {isOpen && !row.measured && (
                  <div class="audit-detail">
                    {!row.ok &&
                      (row.fix ? (
                        <Card outline>
                          <Row
                            compact
                            lead={<Swatch color={row.fix.hex} size={20} />}
                            title={row.fix.adds ? 'Add a border' : 'Nearest passing colour'}
                            sub={`${row.fix.hex} · ${shortRatio(row.fix.ratio)}`}
                            trail={
                              <Button size="s" disabled={busy} onClick={() => apply([row.id])}>
                                Apply
                              </Button>
                            }
                          />
                        </Card>
                      ) : (
                        <span class="k-muted">No shade of this colour reaches 3 here. Change the background instead.</span>
                      ))}
                    {where && (
                      <span class="k-muted k-clip" title={row.path}>
                        {where}
                      </span>
                    )}
                  </div>
                )}
              </div>
            );
          }}
        />
        {filter === 'all' && rest.length > 0 && (
          <>
            <SectionHeader inset title={samples.busy ? 'Measuring' : 'Not measured'} meta={thousands(rest.length)}>
              {!samples.busy && samples.left > 0 && (
                <Button size="s" onClick={samples.more}>
                  Measure {thousands(samples.left)}
                </Button>
              )}
            </SectionHeader>
            {rest.slice(0, 60).map((row) => (
              <Row key={row.id} lead={<IconTile icon="image" tone="neutral" />} title={row.name} sub={samples.failed[row.id] ? `${row.reason}. ${samples.failed[row.id]}` : row.reason} hint={row.path} onClick={() => scan.focus([row.id])} />
            ))}
          </>
        )}
        {rows.length > 0 && (
          <div class="audit-end">
            <Notice>
              An icon that only repeats the text beside it does not have to pass. An icon is judged by its strongest colour, a control by its border or its fill. A fix sets a plain colour, so it detaches a colour style or variable.
              {data.disabled > 0 ? ` ${pluralize(data.disabled, 'disabled control')} left out.` : ''}
            </Notice>
          </div>
        )}
      </Body>
      <Footer meta={scan.busy && scan.progress ? `${thousands(scan.progress.done)} layers checked` : `${data.scope.label} · ${pluralize(rows.length, 'layer')}`}>
        <Button disabled={busy} onClick={scan.rescan}>
          {scanLabel(scan.moved, sel.count)}
        </Button>
        <Button variant="primary" disabled={busy || fixable.length === 0} onClick={() => apply(fixable)}>
          {fixable.length > 0 ? `Fix ${thousands(fixable.length)}` : 'Fix'}
        </Button>
      </Footer>
    </>
  );
}

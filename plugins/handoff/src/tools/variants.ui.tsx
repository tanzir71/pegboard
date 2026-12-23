// Variants, UI side: the sheet as it will be built, which property runs across and which runs down, then build it.
import { useEffect, useMemo, useState } from 'preact/hooks';
import { Badge, Body, Button, Empty, Footer, Notice, Progress, PropertyRow, Readout, Segmented, Select, Slider, useSelection, useStored, useToast, type Option } from '@ofp/kit';
import { pluralize } from '@ofp/shared';
import { client } from '../client';
import { SheetStage } from '../components/SheetStage';
import { defaultAxes, planSheet, sheetSummary } from '../lib/variants';
import type { VariantsRead } from './variants.main';

interface SheetOptions {
  padding: number;
  labelSize: number;
  theme: 'light' | 'dark';
}

const DEFAULTS: SheetOptions = { padding: 24, labelSize: 12, theme: 'light' };
const NONE = '__none__';
const THEMES: ReadonlyArray<Option<SheetOptions['theme']>> = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

export function Variants() {
  const toast = useToast();
  const selection = useSelection();
  const [options, setOptions] = useStored<SheetOptions>('variants.options', DEFAULTS);
  const [read, setRead] = useState<VariantsRead | null>(null);
  const [columns, setColumns] = useState<string>(NONE);
  const [rows, setRows] = useState<string>(NONE);
  const [progress, setProgress] = useState<number | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let alive = true;
    client.call('variants.read').then(
      (next) => {
        if (!alive) return;
        setRead(next);
        // Keep the person's axes when the same set is read again; pick sensible ones for a new set.
        const names = next.set ? next.set.props.map((p) => p.name) : [];
        const keep = (value: string) => value !== NONE && names.indexOf(value) !== -1;
        if (next.set && !(keep(columns) || keep(rows))) {
          const axes = defaultAxes(next.set.props);
          setColumns(axes.columns === null ? NONE : axes.columns);
          setRows(axes.rows === null ? NONE : axes.rows);
        }
      },
      (err: Error) => toast(err.message, true),
    );
    return () => {
      alive = false;
    };
  }, [selection, tick]);

  useEffect(() => client.on<{ done: number; total: number }>('variants.progress', (p) => setProgress(p.total > 0 ? p.done / p.total : 1)), []);

  const set = read ? read.set : null;
  const plan = useMemo(() => (set ? planSheet(set, columns === NONE ? null : columns, rows === NONE ? null : rows) : null), [set, columns, rows]);
  const patch = (next: Partial<SheetOptions>) => setOptions({ ...options, ...next });

  if (!read) {
    return (
      <Body>
        <Progress />
      </Body>
    );
  }
  if (!set || !plan) {
    return (
      <Body>
        <Empty icon="boxes" title="Select a component set" hint={read.reason || 'Its variants are laid out as a labelled table on a sheet beside it.'} />
      </Body>
    );
  }

  const axis: Array<Option<string>> = set.props.map((p) => ({ value: p.name, label: `${p.name} · ${pluralize(p.values.length, 'value')}` })).concat([{ value: NONE, label: 'None' }]);
  const build = () => {
    setProgress(0);
    client.call('variants.build', { columns: plan.columnProp, rows: plan.rowProp, padding: options.padding, labelSize: options.labelSize, theme: options.theme }).then(
      (result) => {
        setProgress(null);
        setTick(tick + 1);
        toast(`${result.replaced ? 'Rebuilt' : 'Built'} the sheet: ${pluralize(result.filled, 'variant')}${result.empty > 0 ? `, ${pluralize(result.empty, 'empty cell')}` : ''}`);
      },
      (err: Error) => {
        setProgress(null);
        toast(err.message, true);
      },
    );
  };

  return (
    <>
      <Body>
        <SheetStage plan={plan} items={set.items} />
        {progress !== null && <Progress value={progress} />}
        <Readout value={pluralize(plan.filled, 'variant')} caption={`${set.name} · ${sheetSummary(plan)}`}>
          {plan.empty > 0 && <Badge>{pluralize(plan.empty, 'empty cell')}</Badge>}
        </Readout>
        <div class="k-stack">
          <Select
            label="Columns"
            value={columns}
            options={axis}
            onChange={(value) => {
              // Picking the property the other axis has swaps the two.
              if (value !== NONE && value === rows) setRows(columns);
              setColumns(value);
            }}
          />
          <Select
            label="Rows"
            value={rows}
            options={axis}
            onChange={(value) => {
              if (value !== NONE && value === columns) setColumns(rows);
              setRows(value);
            }}
          />
        </div>
        {plan.unplaced > 0 && <Notice kind="warn">{pluralize(plan.unplaced, 'variant')} will be left out: they repeat a combination that is already on the sheet, or lack a property.</Notice>}
        <div>
          <Slider label="Cell padding" value={options.padding} min={0} max={200} step={2} suffix=" px" onInput={(padding) => patch({ padding })} />
          <Slider label="Label size" value={options.labelSize} min={8} max={32} suffix=" px" onInput={(labelSize) => patch({ labelSize })} />
          <PropertyRow label="Sheet">
            <Segmented value={options.theme} options={THEMES} onChange={(theme) => patch({ theme })} />
          </PropertyRow>
        </div>
      </Body>
      <Footer meta={read.hasSheet ? 'Replaces the sheet beside it' : 'On a sheet beside the set'}>
        <Button variant="primary" disabled={progress !== null || plan.filled === 0} onClick={build}>
          Build {pluralize(plan.filled, 'variant')}
        </Button>
      </Footer>
    </>
  );
}

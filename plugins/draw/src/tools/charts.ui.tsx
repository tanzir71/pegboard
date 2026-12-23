// Charts, UI side: the live chart on top, the chart type as tiles, the data as rows you can type into, then options.
// The rows edit the same CSV text that pasting and importing do; the chart is always drawn from that text.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Body, Button, Chip, DropZone, Field, Footer, Icon, IconButton, Notice, NumberField, PropertyRow, SectionHeader, Segmented, Stage, TextArea, TilePicker, Toggle, readText, useStored, useToast, type Option, type TileOption } from '@ofp/kit';
import { pluralize } from '@ofp/shared';
import { client } from '../client';
import { addRow, addSeries, readTable, removeRow, setCell, setLabel, setName, writeTable, type Table } from '../components/chartTable';
import { ChartGlyph, PaletteDots, type ChartKind } from '../components/glyphs';
import { CHART_PALETTES, FIGMA_PALETTE } from '../components/palettes';
import { parseChartData, parseNumber, sampleCsv, type SampleKind } from '../lib/chartData';
import { DEFAULT_CHART, layoutChart, type ChartOptions, type ChartTheme } from '../lib/chartLayout';
import { chartSvg } from '../lib/chartSvg';
import { fluidSvg } from '../lib/previews';

const KIND_LABELS: Record<ChartKind, string> = { column: 'Column', bar: 'Bar', line: 'Line', area: 'Area', scatter: 'Scatter', donut: 'Donut' };
const KINDS: ReadonlyArray<TileOption<ChartKind>> = (Object.keys(KIND_LABELS) as ChartKind[]).map((kind) => ({ value: kind, label: KIND_LABELS[kind], preview: <ChartGlyph kind={kind} /> }));
const THEMES: ReadonlyArray<Option<ChartTheme>> = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];
const SAMPLE: Record<ChartKind, SampleKind> = { column: 'series', bar: 'series', line: 'series', area: 'series', scatter: 'scatter', donut: 'parts' };
const DEFAULTS: ChartOptions = { ...DEFAULT_CHART, width: 480, height: 320, grid: false, valueLabels: true, background: false, palette: FIGMA_PALETTE.colors };
// What a new chart starts from, so the panel opens on a chart and rows to edit rather than on nothing.
const STARTER = ',Revenue\nJan,42\nFeb,58\nMar,51\nApr,67\nMay,74\nJun,63';
const STAGE = 192;
/** The room for a chart inside the stage. */
const ROOM = { w: 312, h: STAGE - 24 };
/** How far the 11px labels may shrink there. Several series need more room between labels, so theirs may get smaller. */
const MIN_SCALE = { one: 0.85, several: 0.7 };
/** Rows and value columns the editor shows. The rest stays in the CSV. */
const MAX_ROWS_SHOWN = 24;
const MAX_COLUMNS_SHOWN = 3;

/**
 * The size to lay the preview out at. A large chart shrunk into the panel would have labels of 4 or 5px, so it is laid
 * out smaller instead, in the same proportions. The canvas always gets the layout at the full size.
 */
function previewSize(width: number, height: number, several: boolean): { width: number; height: number } {
  const scale = Math.min(1, ROOM.w / width, ROOM.h / height);
  const by = Math.min(1, scale / (several ? MIN_SCALE.several : MIN_SCALE.one));
  return { width: Math.max(120, Math.round(width * by)), height: Math.max(80, Math.round(height * by)) };
}

export function Charts() {
  const toast = useToast();
  const [options, setOptions] = useStored<ChartOptions>('charts.options', DEFAULTS);
  const [csv, setCsv] = useStored<string>('charts.csv', STARTER);
  const [table, setTable] = useState<Table>(() => readTable(STARTER));
  const [csvOpen, setCsvOpen] = useState(false);
  const [seed, setSeed] = useState(1);
  const [busy, setBusy] = useState(false);
  const patch = (next: Partial<ChartOptions>) => setOptions({ ...options, ...next });

  // The rows keep their own copy of the cells, so a half-typed number or an empty new row is not lost while typing.
  // It is read again only when the text changes from somewhere else: storage, the CSV box, an import or a sample.
  const written = useRef(STARTER);
  useEffect(() => {
    if (csv === written.current) return;
    written.current = csv;
    setTable(readTable(csv));
  }, [csv]);
  const edit = (next: Table) => {
    const text = writeTable(next);
    written.current = text;
    setTable(next);
    setCsv(text);
  };

  const kind: ChartKind = options.type === 'bar' ? (options.horizontal ? 'bar' : 'column') : options.type;
  const parsed = useMemo(() => parseChartData(csv), [csv]);
  const hasData = parsed.data.series.length > 0 && parsed.data.labels.length > 0;
  const layout = useMemo(() => (hasData ? layoutChart(parsed.data, options) : null), [parsed, options, hasData]);
  const svg = useMemo(
    () => (hasData ? fluidSvg(chartSvg(layoutChart(parsed.data, { ...options, ...previewSize(options.width, options.height, parsed.data.series.length > 1) })), ROOM.h) : ''),
    [parsed, options, hasData],
  );

  const palette = CHART_PALETTES.filter((p) => p.colors.join() === options.palette.join())[0];
  const colorOf = (j: number) => options.palette[j % Math.max(1, options.palette.length)] || '';
  const columns = table.names.slice(0, MAX_COLUMNS_SHOWN).map((_, j) => j);
  const multi = table.names.length > 1;
  // One dot per row: the slice colour on a donut, the series colour on a chart with one series.
  const slices = layout && layout.type === 'donut' ? layout.series[0].arcs.slice() : [];
  const dotOf = (cells: string[]): string | undefined => {
    if (kind === 'donut') {
      const value = parseNumber(cells[0] ?? '');
      return value !== null && value > 0 && slices.length > 0 ? (slices.shift() as { color: string }).color : undefined;
    }
    return multi ? undefined : colorOf(0);
  };

  let marks = '';
  if (layout) {
    const series = layout.series;
    const points = parsed.data.series.reduce((sum, s) => sum + s.values.filter((v) => v !== null).length, 0);
    if (layout.type === 'donut') marks = pluralize(series.reduce((sum, s) => sum + s.arcs.length, 0), 'slice');
    else if (layout.type === 'bar') marks = pluralize(series.reduce((sum, s) => sum + s.bars.length, 0), 'bar');
    else marks = pluralize(points, 'point');
  }

  // A sample replaces the whole table, so it is only offered while there is nothing of the person's own to lose.
  const [sampled, setSampled] = useState(STARTER);
  const canSample = csv === sampled || table.rows.length === 0;
  const sample = () => {
    const text = sampleCsv(SAMPLE[kind], seed);
    setCsv(text);
    setSampled(text);
    setSeed(seed + 1);
  };
  const fromSelection = () => {
    client.call('charts.palette').then(
      (colors) => {
        patch({ palette: colors });
        toast(`Using ${pluralize(colors.length, 'colour')} from the selection`);
      },
      (err: Error) => toast(err.message, true),
    );
  };
  const draw = () => {
    if (!layout) return;
    setBusy(true);
    client.call('charts.draw', { layout }).then(
      (res) => {
        setBusy(false);
        toast(`Inserted the chart as ${pluralize(res.layers, 'layer')}`);
      },
      (err: Error) => {
        setBusy(false);
        toast(err.message, true);
      },
    );
  };

  return (
    <>
      <Body>
        <div class={`draw-stage draw-chart is-${options.theme}`}>
          <Stage svg={layout ? svg : undefined} height={STAGE}>
            {!layout && (
              <div class="draw-hint">
                <span class="k-strong">No data yet</span>
                <span>Add a row below, or paste a table.</span>
              </div>
            )}
          </Stage>
        </div>
        <div class="draw-kinds">
          <TilePicker value={kind} options={KINDS} columns={6} onChange={(next) => patch({ type: next === 'column' || next === 'bar' ? 'bar' : next, horizontal: next === 'bar' })} />
        </div>
        {parsed.issues.concat(layout ? layout.notes : []).map((line) => (
          <Notice key={line} kind="warn">
            {line}
          </Notice>
        ))}

        <div class="k-stack">
          <SectionHeader title="Data" meta={pluralize(parsed.data.labels.length, 'row')}>
            {canSample && (
              <Button size="s" variant="quiet" icon="dice" title="Replace the data with a sample table" onClick={sample}>
                Sample
              </Button>
            )}
            <Button size="s" variant="quiet" icon={csvOpen ? 'rows' : 'file-text'} onClick={() => setCsvOpen(!csvOpen)}>
              {csvOpen ? 'Rows' : 'Paste CSV'}
            </Button>
          </SectionHeader>
          {csvOpen ? (
            <>
              <TextArea value={csv} onInput={setCsv} rows={7} mono placeholder={'month,revenue,costs\nJul,42,30\nAug,48,31'} />
              <DropZone
                accept=".csv,.tsv,.txt,text/csv,text/plain"
                title="Import a CSV or TSV file"
                hint="First column labels, one column per series."
                onFiles={(files) => {
                  readText(files[0]).then(setCsv, () => toast('Could not read that file', true));
                }}
              />
            </>
          ) : (
            <>
              <div class="draw-rows">
                {multi && (
                  <div class="draw-row is-plain" style={{ '--n': String(columns.length) }}>
                    <span class="draw-corner-label">Label</span>
                    {columns.map((j) => (
                      <div key={j} class="draw-colhead" style={{ '--c': colorOf(j) }}>
                        <Field value={table.names[j]} placeholder={`Series ${j + 1}`} onInput={(name) => edit(setName(table, j, name))} />
                      </div>
                    ))}
                    <span />
                  </div>
                )}
                {table.rows.slice(0, MAX_ROWS_SHOWN).map((row, i) => {
                  const dot = dotOf(row.cells);
                  return (
                    <div key={i} class={multi && kind !== 'donut' ? 'draw-row is-plain' : 'draw-row'} style={{ '--n': String(columns.length) }}>
                      {(!multi || kind === 'donut') && <span class="draw-dot" style={dot ? { '--c': dot } : undefined} />}
                      <Field value={row.label} placeholder="Label" onInput={(label) => edit(setLabel(table, i, label))} />
                      {columns.map((j) => (
                        <div key={j} class="draw-num">
                          <Field value={row.cells[j]} placeholder="0" onInput={(value) => edit(setCell(table, i, j, value))} />
                        </div>
                      ))}
                      <IconButton icon="x" size="s" label="Remove row" onClick={() => edit(removeRow(table, i))} />
                    </div>
                  );
                })}
              </div>
              {(table.rows.length > MAX_ROWS_SHOWN || table.names.length > MAX_COLUMNS_SHOWN) && (
                <span class="k-muted">
                  {table.rows.length > MAX_ROWS_SHOWN ? `${table.rows.length - MAX_ROWS_SHOWN} more rows` : ''}
                  {table.rows.length > MAX_ROWS_SHOWN && table.names.length > MAX_COLUMNS_SHOWN ? ' and ' : ''}
                  {table.names.length > MAX_COLUMNS_SHOWN ? `${table.names.length - MAX_COLUMNS_SHOWN} more series` : ''} are in the chart. Edit them under Paste CSV.
                </span>
              )}
              <div class="k-line">
                <Button size="s" variant="quiet" icon="plus" onClick={() => edit(addRow(table))}>
                  Add row
                </Button>
                {table.names.length < MAX_COLUMNS_SHOWN && (
                  <Button size="s" variant="quiet" icon="columns" onClick={() => edit(addSeries(table))}>
                    Add series
                  </Button>
                )}
              </div>
            </>
          )}
        </div>

        <div class="k-stack">
          <SectionHeader title="Palette" meta={palette ? palette.label : 'From selection'} />
          <div class="k-chips">
            {CHART_PALETTES.map((p) => (
              <Chip key={p.id} selected={palette === p} title={p.label} onClick={() => patch({ palette: p.colors })}>
                <PaletteDots colors={p.colors} />
              </Chip>
            ))}
            <Chip selected={!palette} title="Use the fills of the selected layers" onClick={fromSelection}>
              {!palette && <PaletteDots colors={options.palette} />}
              <Icon name="pipette" size={12} />
            </Chip>
          </div>
        </div>

        <div class="draw-props">
          <div class="draw-pairs">
            <Toggle label="Legend" checked={options.legend} onChange={(legend) => patch({ legend })} />
            <Toggle label="Value labels" checked={options.valueLabels} onChange={(valueLabels) => patch({ valueLabels })} />
            {kind !== 'donut' && <Toggle label="Grid" checked={options.grid} onChange={(grid) => patch({ grid })} />}
            {kind !== 'donut' && <Toggle label="Axis" checked={options.axis} onChange={(axis) => patch({ axis })} />}
            <Toggle label="Background" checked={options.background} onChange={(background) => patch({ background })} />
            {options.type === 'bar' && multi && <Toggle label="Stacked" checked={options.stacked} onChange={(stacked) => patch({ stacked })} />}
          </div>
          <Segmented label="Chart theme" value={options.theme} options={THEMES} onChange={(theme) => patch({ theme })} />
          <PropertyRow label="Size">
            <NumberField value={options.width} min={120} max={4000} suffix="W" onInput={(width) => patch({ width })} />
            <NumberField value={options.height} min={120} max={4000} suffix="H" onInput={(height) => patch({ height })} />
          </PropertyRow>
        </div>
      </Body>
      <Footer meta={layout ? `${marks} · ${layout.width} × ${layout.height}` : 'No data'}>
        <Button variant="primary" disabled={!layout || busy} onClick={draw}>
          Insert chart
        </Button>
      </Footer>
    </>
  );
}

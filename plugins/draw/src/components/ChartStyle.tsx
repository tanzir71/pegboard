// The Style tab: colours, then the settings this type of chart has, then how numbers are written, then the frame.
import { useEffect, useState } from 'preact/hooks';
import { Field, NumberField, PropertyRow, SectionHeader, Segmented, Select, Slider, Toggle, type Option } from '@ofp/kit';
import { SYMBOLS, type NumberStyle } from '../lib/charts/format';
import { optionsOf, setOptions, type ChartState } from '../lib/charts/state';
import { columnCells, parseNumber } from '../lib/charts/table';
import { typeOf, type ChartId, type ChartOptions, type ControlId, type LegendPlace, type SliceNumbers, type SortOrder, type ValueLabels } from '../lib/charts/types';
import { ChartPalette } from './ChartPalette';

const LEGENDS: Record<LegendPlace, string> = { direct: 'Beside the data', top: 'Top', right: 'Right', bottom: 'Bottom', none: 'None' };
const PLACES: LegendPlace[] = ['top', 'right', 'bottom', 'none'];
const SORTS: ReadonlyArray<Option<SortOrder>> = [
  { value: 'data', label: 'As in the table' },
  { value: 'high', label: 'Highest first' },
  { value: 'low', label: 'Lowest first' },
  { value: 'name', label: 'By name' },
];
const SLICES: ReadonlyArray<Option<SliceNumbers>> = [
  { value: 'none', label: 'None' },
  { value: 'share', label: 'Share' },
  { value: 'value', label: 'Value' },
];
/** What the middle choice between no labels and all of them shows. Types without one have only the two ends. */
const KEY_WORDS: Partial<Record<ChartId, string>> = {
  column: 'High, low',
  bar: 'High, low',
  grouped: 'High, low',
  lollipop: 'High, low',
  heatmap: 'High, low',
  stacked: 'Totals',
  waterfall: 'Totals',
  combined: 'Line end',
  line: 'Last',
  smooth: 'Last',
  step: 'Last',
  area: 'Last',
  sparkline: 'Last',
  histogram: 'Tallest',
  scatter: 'Top 5',
  bubble: 'Top 5',
};
const ALL_WORDS: Partial<Record<ChartId, string>> = { sparkline: 'And change' };
const STYLES: ReadonlyArray<Option<NumberStyle>> = [
  { value: 'auto', label: 'As in the table' },
  { value: 'full', label: '12,400' },
  { value: 'short', label: '12.4k' },
  { value: 'percent', label: '12%' },
  { value: 'money', label: 'Money, 12,400' },
  { value: 'moneyShort', label: 'Money, 12.4k' },
];
const DECIMALS: ReadonlyArray<Option> = [
  { value: '', label: 'Auto' },
  { value: '0', label: '0' },
  { value: '1', label: '1' },
  { value: '2', label: '2' },
  { value: '3', label: '3' },
];
const THEMES: ReadonlyArray<Option<'light' | 'dark'>> = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];
const TOGGLES: ReadonlyArray<{ id: ControlId; label: string }> = [
  { id: 'horizontal', label: 'Horizontal' },
  { id: 'second', label: 'Second axis' },
  { id: 'axis', label: 'Axis' },
  { id: 'grid', label: 'Grid' },
  { id: 'titles', label: 'Axis titles' },
  { id: 'points', label: 'Points' },
  { id: 'trend', label: 'Trend line' },
  { id: 'total', label: 'Total' },
  { id: 'closing', label: 'End total' },
];

/** A number that can be left blank for "work it out". */
function MaybeNumber(props: { value: number | null; suffix: string; label: string; onChange: (value: number | null) => void }) {
  const [text, setText] = useState(props.value === null ? '' : String(props.value));
  useEffect(() => {
    if ((text.trim() === '' ? null : parseNumber(text)) !== props.value) setText(props.value === null ? '' : String(props.value));
  }, [props.value]);
  return (
    <span class="chart-maybe" title={props.label}>
      <Field
        value={text}
        placeholder="Auto"
        suffix={props.suffix}
        onInput={(raw) => {
          setText(raw);
          const v = parseNumber(raw);
          if (raw.trim() === '' || v !== null) props.onChange(raw.trim() === '' ? null : v);
        }}
      />
    </span>
  );
}

export function ChartStyle(props: { state: ChartState; onChange: (state: ChartState) => void }) {
  const { state } = props;
  const type = typeOf(state.type);
  const o = optionsOf(state);
  const set = (next: Partial<ChartOptions>) => props.onChange(setOptions(state, next));
  const has = (id: ControlId) => type.controls.indexOf(id) !== -1;
  const toggles = TOGGLES.filter((t) => has(t.id));
  const middle = KEY_WORDS[state.type];
  const labels: Array<Option<ValueLabels>> = [{ value: 'none', label: 'None' }];
  if (middle) labels.push({ value: 'key', label: middle });
  labels.push({ value: 'all', label: ALL_WORDS[state.type] || 'All' });
  const names = columnCells(state.table, (state.roles.label || [])[0] ?? 0)
    .map((c) => c.trim())
    .filter((c, i, all) => c !== '' && all.indexOf(c) === i)
    .slice(0, 100);
  const points = state.type === 'bubble' ? { label: 'Largest', max: 100 } : { label: 'Point size', max: 32 };
  const money = o.format.style === 'money' || o.format.style === 'moneyShort';

  return (
    <>
      <div class="k-stack">
        <SectionHeader title="Colours" />
        <ChartPalette value={o.palette} theme={o.theme} onChange={(palette) => set({ palette })} />
      </div>

      <div class="draw-props">
        <SectionHeader title={type.label} />
        {has('legend') && <Select label="Legend" value={o.legend} options={(type.legends || PLACES).map((value) => ({ value, label: LEGENDS[value] }))} onChange={(legend) => set({ legend })} />}
        {has('values') && <Segmented label="Labels" value={!middle && o.values === 'key' ? 'all' : o.values} options={labels} onChange={(values) => set({ values })} />}
        {has('numbers') && <Segmented label="Numbers" value={o.numbers} options={SLICES} onChange={(numbers) => set({ numbers })} />}
        {has('sort') && <Select label="Order" value={o.sort} options={SORTS} onChange={(sort) => set({ sort })} />}
        {has('highlight') && names.length > 1 && (
          <Select label="Pick out" value={names.indexOf(o.highlight) === -1 ? '' : o.highlight} options={[{ value: '', label: 'Nothing' }].concat(names.map((n) => ({ value: n, label: n })))} onChange={(highlight) => set({ highlight })} />
        )}
        {toggles.length > 0 && (
          <div class="draw-pairs">
            {toggles.map((t) => (
              <Toggle key={t.id} label={t.label} checked={o[t.id as 'grid']} onChange={(on) => set({ [t.id]: on })} />
            ))}
          </div>
        )}
        {has('range') && (
          <PropertyRow label="Axis range">
            <MaybeNumber label="Where the axis starts" value={o.min} suffix="from" onChange={(min) => set({ min })} />
            <MaybeNumber label="Where the axis ends" value={o.max} suffix="to" onChange={(max) => set({ max })} />
            {state.type !== 'progress' && <MaybeNumber label="Space between two lines of the grid" value={o.step} suffix="step" onChange={(step) => set({ step: step !== null && step <= 0 ? null : step })} />}
          </PropertyRow>
        )}
        {has('bins') && <Slider label={o.bins === 0 ? 'Bins, auto' : 'Bins'} value={o.bins} min={0} max={40} onInput={(bins) => set({ bins })} />}
        {has('gap') && <Slider label="Gap" value={o.gap} min={0} max={90} suffix="%" onInput={(gap) => set({ gap })} />}
        {has('radius') && <Slider label="Corners" value={o.radius} min={0} max={24} suffix=" px" onInput={(radius) => set({ radius })} />}
        {has('stroke') && <Slider label="Line width" value={o.stroke} min={0.5} max={8} step={0.5} suffix=" px" onInput={(stroke) => set({ stroke })} />}
        {(has('pointSize') || (has('points') && o.points)) && <Slider label={points.label} value={o.pointSize} min={4} max={points.max} suffix=" px" onInput={(pointSize) => set({ pointSize })} />}
        {has('inner') && <Slider label="Hole" value={o.inner} min={20} max={92} suffix="%" onInput={(inner) => set({ inner })} />}
      </div>

      <div class="draw-props">
        <SectionHeader title="Numbers" />
        <PropertyRow label="Format">
          <Select value={o.format.style} hint="Number format" options={STYLES} onChange={(style) => set({ format: { ...o.format, style } })} />
          {money && <Select value={o.format.symbol} hint="Currency" options={SYMBOLS.map((s) => ({ value: s, label: s }))} onChange={(symbol) => set({ format: { ...o.format, symbol } })} />}
        </PropertyRow>
        <Segmented label="Decimals" value={o.format.decimals === null ? '' : String(o.format.decimals)} options={DECIMALS} onChange={(raw) => set({ format: { ...o.format, decimals: raw === '' ? null : parseInt(raw, 10) } })} />
      </div>

      <div class="draw-props">
        <SectionHeader title="Frame" />
        <Field label="Title" value={o.title} placeholder="None" onInput={(title) => set({ title })} />
        <PropertyRow label="Size">
          <NumberField value={o.width} min={80} max={4000} suffix="W" onInput={(width) => set({ width })} />
          <NumberField value={o.height} min={60} max={4000} suffix="H" onInput={(height) => set({ height })} />
        </PropertyRow>
        <Slider label="Text size" value={o.textSize} min={8} max={32} suffix=" px" onInput={(textSize) => set({ textSize })} />
        <Segmented label="Theme" value={o.theme} options={THEMES} onChange={(theme) => set({ theme })} />
        <Toggle label="Background" checked={o.background} onChange={(background) => set({ background })} />
      </div>
    </>
  );
}

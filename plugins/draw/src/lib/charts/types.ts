// Every chart type the tool knows: its name, the group it is picked from, the columns it needs and the settings it takes.
import type { ChartTheme, PaletteChoice } from './color';
import { DEFAULT_FORMAT, type NumberFormat } from './format';

export type ChartId =
  | 'column'
  | 'bar'
  | 'grouped'
  | 'stacked'
  | 'percent'
  | 'combined'
  | 'lollipop'
  | 'dumbbell'
  | 'radar'
  | 'progress'
  | 'bullet'
  | 'line'
  | 'smooth'
  | 'step'
  | 'area'
  | 'stackedArea'
  | 'sparkline'
  | 'candlestick'
  | 'pie'
  | 'donut'
  | 'halfDonut'
  | 'gauge'
  | 'polar'
  | 'treemap'
  | 'scatter'
  | 'bubble'
  | 'histogram'
  | 'box'
  | 'heatmap'
  | 'funnel'
  | 'waterfall'
  | 'sankey';

export type GroupId = 'compare' | 'trend' | 'part' | 'spread' | 'flow';

export const GROUPS: ReadonlyArray<{ id: GroupId; label: string }> = [
  { id: 'compare', label: 'Compare' },
  { id: 'trend', label: 'Trend' },
  { id: 'part', label: 'Part of a whole' },
  { id: 'spread', label: 'Spread' },
  { id: 'flow', label: 'Flow' },
];

/** A column, or several, that a chart type reads. */
export interface Slot {
  id: string;
  label: string;
  numeric: boolean;
  many?: boolean;
  optional?: boolean;
  /** The fewest and most columns a slot that takes several can hold. */
  min?: number;
  max?: number;
  /** Headings that point at this slot, in lower case. */
  words?: string[];
  /** What to say when the table has nothing for it. */
  need?: string;
}

export type ControlId =
  | 'horizontal'
  | 'legend'
  | 'values'
  | 'numbers'
  | 'grid'
  | 'axis'
  | 'titles'
  | 'range'
  | 'radius'
  | 'gap'
  | 'sort'
  | 'stroke'
  | 'points'
  | 'pointSize'
  | 'inner'
  | 'total'
  | 'bins'
  | 'closing'
  | 'trend'
  | 'highlight'
  | 'second';

export type LegendPlace = 'none' | 'top' | 'right' | 'bottom' | 'direct';
export type ValueLabels = 'none' | 'key' | 'all';
export type SortOrder = 'data' | 'high' | 'low' | 'name';
/** What a slice says: its share, its value or nothing. */
export type SliceNumbers = 'share' | 'value' | 'none';

export interface ChartOptions {
  width: number;
  height: number;
  theme: ChartTheme;
  background: boolean;
  palette: PaletteChoice;
  textSize: number;
  title: string;
  format: NumberFormat;
  legend: LegendPlace;
  values: ValueLabels;
  numbers: SliceNumbers;
  grid: boolean;
  axis: boolean;
  titles: boolean;
  /** Ends and step of the value axis. null works them out from the data. */
  min: number | null;
  max: number | null;
  step: number | null;
  horizontal: boolean;
  radius: number;
  /** Space between bars, as a percentage of the room each one has. */
  gap: number;
  sort: SortOrder;
  stroke: number;
  points: boolean;
  pointSize: number;
  /** Hole of a donut, as a percentage of its radius. */
  inner: number;
  total: boolean;
  /** 0 picks a number of bins that suits the data. */
  bins: number;
  closing: boolean;
  trend: boolean;
  /** The label to colour while the rest turns grey. Blank for none. */
  highlight: string;
  second: boolean;
}

/** Settings that stay the same when the type changes. Everything else is remembered per type. */
export const SHARED: ReadonlyArray<keyof ChartOptions> = ['width', 'height', 'theme', 'background', 'palette', 'textSize', 'title', 'format'];

export const BASE: ChartOptions = {
  width: 480,
  height: 320,
  theme: 'light',
  background: true,
  palette: { kind: 'set', id: 'clear' },
  textSize: 11,
  title: '',
  format: DEFAULT_FORMAT,
  legend: 'top',
  values: 'none',
  numbers: 'share',
  grid: true,
  axis: true,
  titles: true,
  min: null,
  max: null,
  step: null,
  horizontal: false,
  radius: 4,
  gap: 40,
  sort: 'data',
  stroke: 2,
  points: false,
  pointSize: 8,
  inner: 62,
  total: true,
  bins: 0,
  closing: true,
  trend: false,
  highlight: '',
  second: true,
};

export interface ChartType {
  id: ChartId;
  label: string;
  /** The name on its tile, where the full one does not fit. */
  short?: string;
  group: GroupId;
  slots: Slot[];
  controls: ControlId[];
  defaults: Partial<ChartOptions>;
  /** The legend places that make sense. */
  legends?: LegendPlace[];
}

const LABEL: Slot = { id: 'label', label: 'Labels', numeric: false, need: 'Choose a column of labels.' };
const VALUE: Slot = { id: 'values', label: 'Values', numeric: true, need: 'Add a column of numbers.' };
const SERIES: Slot = { id: 'values', label: 'Series', numeric: true, many: true, max: 12, need: 'Add at least one column of numbers.' };
const NAME: Slot = { id: 'label', label: 'Names', numeric: false, optional: true, words: ['name', 'label', 'title', 'country', 'city', 'product'] };
const GROUP: Slot = { id: 'group', label: 'Groups', numeric: false, optional: true, words: ['group', 'category', 'type', 'segment', 'region', 'plan', 'team', 'class'] };

const BARS: ControlId[] = ['highlight', 'sort', 'values', 'grid', 'axis', 'titles', 'range', 'gap', 'radius'];
const MANY_BARS: ControlId[] = ['horizontal', 'legend', 'sort', 'values', 'grid', 'axis', 'titles', 'range', 'gap', 'radius'];
const LINES: ControlId[] = ['legend', 'values', 'points', 'grid', 'axis', 'titles', 'range', 'stroke'];
const LINE_LEGENDS: LegendPlace[] = ['direct', 'top', 'right', 'bottom', 'none'];
const SLICES: ControlId[] = ['legend', 'numbers', 'highlight', 'sort'];
const SLICE_LEGENDS: LegendPlace[] = ['right', 'direct', 'top', 'bottom', 'none'];

export const CHART_TYPES: ReadonlyArray<ChartType> = [
  { id: 'column', label: 'Column', group: 'compare', slots: [LABEL, VALUE], controls: BARS, defaults: { values: 'all' } },
  { id: 'bar', label: 'Bar', group: 'compare', slots: [LABEL, VALUE], controls: BARS, defaults: { horizontal: true, values: 'all', sort: 'high', axis: false, grid: false } },
  { id: 'grouped', label: 'Grouped', group: 'compare', slots: [LABEL, SERIES], controls: MANY_BARS, defaults: { gap: 30 } },
  { id: 'stacked', label: 'Stacked', group: 'compare', slots: [LABEL, SERIES], controls: MANY_BARS, defaults: { values: 'key' } },
  { id: 'percent', label: '100% stacked', short: '100%', group: 'compare', slots: [LABEL, SERIES], controls: MANY_BARS.filter((c) => c !== 'range'), defaults: { values: 'all', horizontal: true, grid: false, gap: 34 } },
  {
    id: 'combined',
    label: 'Combined',
    group: 'compare',
    slots: [
      LABEL,
      { id: 'bars', label: 'As columns', numeric: true, many: true, max: 6, need: 'Choose at least one column of numbers for the columns.' },
      { id: 'lines', label: 'As lines', numeric: true, many: true, max: 4, need: 'Choose at least one column of numbers for the line.' },
    ],
    controls: ['second', 'legend', 'values', 'points', 'grid', 'axis', 'range', 'stroke', 'gap', 'radius'],
    defaults: { points: true },
  },
  { id: 'lollipop', label: 'Lollipop', group: 'compare', slots: [LABEL, VALUE], controls: ['horizontal', 'highlight', 'sort', 'values', 'grid', 'axis', 'titles', 'range', 'pointSize', 'stroke'], defaults: { horizontal: true, sort: 'high', pointSize: 12, values: 'all', axis: false, grid: false } },
  {
    id: 'dumbbell',
    label: 'Dumbbell',
    group: 'compare',
    slots: [LABEL, { ...SERIES, label: 'Ends', min: 2, max: 4, need: 'A dumbbell needs two columns of numbers, such as before and after.' }],
    controls: ['horizontal', 'legend', 'sort', 'values', 'grid', 'axis', 'range', 'pointSize', 'stroke'],
    defaults: { horizontal: true, pointSize: 12, values: 'all' },
  },
  { id: 'radar', label: 'Radar', group: 'compare', slots: [LABEL, SERIES], controls: ['legend', 'values', 'points', 'grid', 'axis', 'range', 'stroke'], defaults: { points: true } },
  {
    id: 'progress',
    label: 'Progress',
    group: 'compare',
    slots: [LABEL, VALUE, { id: 'goal', label: 'Out of', numeric: true, optional: true, words: ['goal', 'target', 'total', 'max', 'capacity', 'budget', 'of'] }],
    controls: ['numbers', 'sort', 'highlight', 'range', 'gap', 'radius'],
    defaults: { gap: 78, radius: 8 },
  },
  {
    id: 'bullet',
    label: 'Bullet',
    group: 'compare',
    slots: [LABEL, VALUE, { id: 'goal', label: 'Target', numeric: true, words: ['goal', 'target', 'plan', 'budget', 'quota', 'forecast'], need: 'Choose a column with the target of each row.' }],
    controls: ['legend', 'sort', 'values', 'grid', 'axis', 'range', 'gap', 'radius'],
    defaults: { values: 'all', gap: 60, radius: 2 },
  },

  { id: 'line', label: 'Line', group: 'trend', slots: [LABEL, SERIES], controls: LINES, defaults: { legend: 'direct' }, legends: LINE_LEGENDS },
  { id: 'smooth', label: 'Smooth line', group: 'trend', slots: [LABEL, SERIES], controls: LINES, defaults: { legend: 'direct' }, legends: LINE_LEGENDS },
  { id: 'step', label: 'Step line', group: 'trend', slots: [LABEL, SERIES], controls: LINES, defaults: { legend: 'direct' }, legends: LINE_LEGENDS },
  { id: 'area', label: 'Area', group: 'trend', slots: [LABEL, SERIES], controls: LINES, defaults: { legend: 'direct' }, legends: LINE_LEGENDS },
  { id: 'stackedArea', label: 'Stacked area', group: 'trend', slots: [LABEL, SERIES], controls: ['legend', 'grid', 'axis', 'range'], defaults: { legend: 'direct' }, legends: LINE_LEGENDS },
  { id: 'sparkline', label: 'Sparkline', group: 'trend', slots: [{ ...LABEL, optional: true }, SERIES], controls: ['values', 'points', 'stroke'], defaults: { values: 'key', points: true, height: 160 } },
  {
    id: 'candlestick',
    label: 'Candlestick',
    group: 'trend',
    slots: [
      { ...LABEL, label: 'Dates', words: ['date', 'day', 'week', 'month', 'time'] },
      { id: 'open', label: 'Open', numeric: true, words: ['open', 'o'], need: 'Choose the column with the opening price.' },
      { id: 'high', label: 'High', numeric: true, words: ['high', 'h', 'max'], need: 'Choose the column with the highest price.' },
      { id: 'low', label: 'Low', numeric: true, words: ['low', 'l', 'min'], need: 'Choose the column with the lowest price.' },
      { id: 'close', label: 'Close', numeric: true, words: ['close', 'c', 'last'], need: 'Choose the column with the closing price.' },
    ],
    controls: ['legend', 'grid', 'axis', 'range', 'gap', 'radius'],
    defaults: { gap: 36, radius: 1 },
  },

  { id: 'pie', label: 'Pie', group: 'part', slots: [LABEL, VALUE], controls: SLICES, defaults: { legend: 'right', sort: 'high' }, legends: SLICE_LEGENDS },
  { id: 'donut', label: 'Donut', group: 'part', slots: [LABEL, VALUE], controls: SLICES.concat(['inner', 'total']), defaults: { legend: 'right', sort: 'high' }, legends: SLICE_LEGENDS },
  { id: 'halfDonut', label: 'Half donut', group: 'part', slots: [LABEL, VALUE], controls: SLICES.concat(['inner', 'total']), defaults: { legend: 'bottom', sort: 'high', inner: 66 }, legends: SLICE_LEGENDS },
  {
    id: 'gauge',
    label: 'Gauge',
    group: 'part',
    slots: [LABEL, VALUE, { id: 'goal', label: 'Out of', numeric: true, optional: true, words: ['goal', 'target', 'total', 'max', 'capacity', 'budget', 'of'] }],
    controls: ['axis', 'range', 'inner'],
    defaults: { inner: 80 },
  },
  { id: 'polar', label: 'Polar area', group: 'part', slots: [LABEL, VALUE], controls: ['legend', 'numbers', 'grid', 'axis', 'sort'], defaults: { legend: 'right', numbers: 'value' }, legends: SLICE_LEGENDS },
  { id: 'treemap', label: 'Treemap', group: 'part', slots: [{ ...LABEL, words: ['name', 'label', 'item', 'product'] }, VALUE, GROUP], controls: ['legend', 'numbers', 'radius'], defaults: { numbers: 'value', radius: 2 } },

  {
    id: 'scatter',
    label: 'Scatter',
    group: 'spread',
    slots: [
      { id: 'x', label: 'Across', numeric: true, words: ['x'], need: 'Choose a column of numbers for the horizontal axis.' },
      { id: 'y', label: 'Up', numeric: true, words: ['y'], need: 'Choose a second column of numbers for the vertical axis.' },
      GROUP,
      NAME,
    ],
    controls: ['trend', 'legend', 'values', 'grid', 'axis', 'titles', 'range', 'pointSize'],
    defaults: { pointSize: 8 },
  },
  {
    id: 'bubble',
    label: 'Bubble',
    group: 'spread',
    slots: [
      { id: 'x', label: 'Across', numeric: true, words: ['x'], need: 'Choose a column of numbers for the horizontal axis.' },
      { id: 'y', label: 'Up', numeric: true, words: ['y'], need: 'Choose a second column of numbers for the vertical axis.' },
      { id: 'size', label: 'Size', numeric: true, words: ['size', 'population', 'users', 'customers', 'weight', 'count'], need: 'Choose a third column of numbers for the size of each bubble.' },
      GROUP,
      NAME,
    ],
    controls: ['legend', 'values', 'grid', 'axis', 'titles', 'range', 'pointSize'],
    defaults: { pointSize: 44, values: 'all' },
  },
  { id: 'histogram', label: 'Histogram', group: 'spread', slots: [VALUE], controls: ['bins', 'values', 'grid', 'axis', 'titles', 'radius'], defaults: { radius: 2 } },
  {
    id: 'box',
    label: 'Box plot',
    group: 'spread',
    slots: [{ ...SERIES, label: 'Values', max: 12 }, { ...GROUP, words: ['group', 'category', 'type', 'segment', 'region', 'plan', 'team', 'class', 'variant'] }],
    controls: ['horizontal', 'grid', 'axis', 'titles', 'range', 'gap', 'radius'],
    defaults: { gap: 50, radius: 3 },
  },
  { id: 'heatmap', label: 'Heatmap', group: 'spread', slots: [{ ...LABEL, label: 'Rows' }, { ...SERIES, label: 'Columns', max: 24 }], controls: ['legend', 'values', 'radius'], defaults: { values: 'all', radius: 2 }, legends: ['top', 'bottom', 'none'] },

  { id: 'funnel', label: 'Funnel', group: 'flow', slots: [LABEL, VALUE], controls: ['numbers', 'gap', 'radius'], defaults: { gap: 32 } },
  { id: 'waterfall', label: 'Waterfall', group: 'flow', slots: [LABEL, VALUE], controls: ['closing', 'legend', 'values', 'grid', 'axis', 'titles', 'range', 'gap', 'radius'], defaults: { values: 'all', radius: 2, gap: 34, legend: 'top' } },
  {
    id: 'sankey',
    label: 'Sankey',
    group: 'flow',
    slots: [
      { id: 'from', label: 'From', numeric: false, words: ['from', 'source', 'start'], need: 'Choose the column that says where each flow starts.' },
      { id: 'to', label: 'To', numeric: false, words: ['to', 'target', 'destination', 'end'], need: 'Choose the column that says where each flow ends.' },
      { ...VALUE, label: 'Amount' },
    ],
    controls: ['values', 'gap', 'radius'],
    defaults: { values: 'all', gap: 40, radius: 2 },
  },
];


const BY_ID: Record<string, ChartType> = {};
for (const type of CHART_TYPES) BY_ID[type.id] = type;

export const typeOf = (id: string): ChartType => BY_ID[id] || CHART_TYPES[0];

/** The settings a type starts with, under what the person has set for all types and for this one. */
export function optionsFor(id: ChartId, shared: Partial<ChartOptions>, own: Partial<ChartOptions> = {}): ChartOptions {
  return { ...BASE, ...typeOf(id).defaults, ...shared, ...own };
}

// The layout model of a chart: where every mark and label goes, as plain data.
// The UI renders this model as an SVG preview and the sandbox builds it as native layers, so both always agree.
import { contrastRatio, hexToRgb, pluralize, type RGB } from '@ofp/shared';
import { numericLabels, type ChartData } from './chartData';
import type { Rect } from './geometry';
import { bandScale, formatNumber, formatTick, formatValue, linearScale, niceTicks } from './scale';
import { fitText, textWidth } from './textMetrics';

export type ChartType = 'bar' | 'line' | 'area' | 'scatter' | 'donut';
export type ChartTheme = 'light' | 'dark';

export interface ChartOptions {
  type: ChartType;
  width: number;
  height: number;
  /** Bars only: stack the series instead of grouping them side by side. */
  stacked: boolean;
  /** Bars only: draw bars left to right. */
  horizontal: boolean;
  /** Axis line, tick labels and category labels. */
  axis: boolean;
  grid: boolean;
  valueLabels: boolean;
  legend: boolean;
  /** Fill the frame with the theme's background colour. */
  background: boolean;
  theme: ChartTheme;
  /** Hex colours, one per series, repeated when there are more series than colours. */
  palette: string[];
}

export interface Palette {
  id: string;
  label: string;
  colors: string[];
}

// Colours here are content drawn on the canvas, not plugin UI.
export const PALETTES: Palette[] = [
  { id: 'plum', label: 'Plum', colors: ['#6A4366', '#5A6E8C', '#C99BB7', '#5F8C8F', '#D9B45F', '#B8434F', '#8A93A3', '#2E7A5A'] },
  { id: 'ocean', label: 'Ocean', colors: ['#1F4E79', '#2E86AB', '#56B4D3', '#7FD1B9', '#F2C14E', '#F78154', '#5D576B', '#9AD1D4'] },
  { id: 'ember', label: 'Ember', colors: ['#B23A48', '#E07A5F', '#F2A65A', '#F4D35E', '#7A9E7E', '#3D5A80', '#8D5B4C', '#C9ADA7'] },
  { id: 'bright', label: 'Bright', colors: ['#3D5AFE', '#00B894', '#FF7043', '#FFC107', '#AB47BC', '#26C6DA', '#EC407A', '#7CB342'] },
  { id: 'mono', label: 'Mono', colors: ['#12181F', '#4A525E', '#79818D', '#A4ACB7', '#C8CED6', '#E3E6EB'] },
];

export interface Chrome {
  background: string;
  text: string;
  muted: string;
  grid: string;
  axis: string;
}

export const CHROME: Record<ChartTheme, Chrome> = {
  light: { background: '#FFFFFF', text: '#12181F', muted: '#4A525E', grid: '#E3E6EB', axis: '#79818D' },
  dark: { background: '#12151A', text: '#EFF1F4', muted: '#C2C8D1', grid: '#262C36', axis: '#79818D' },
};

export const DEFAULT_CHART: ChartOptions = {
  type: 'bar',
  width: 640,
  height: 360,
  stacked: false,
  horizontal: false,
  axis: true,
  grid: true,
  valueLabels: false,
  legend: true,
  background: true,
  theme: 'light',
  palette: PALETTES[0].colors,
};

export interface TextMark {
  x: number;
  y: number;
  text: string;
  size: number;
  /** Which side of the text sits on x. */
  anchor: 'start' | 'middle' | 'end';
  /** Which side of the text sits on y. */
  baseline: 'top' | 'middle' | 'bottom';
  color: string;
  weight: 400 | 500;
}

export interface LineMark {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
}

export interface RectMark {
  x: number;
  y: number;
  w: number;
  h: number;
  /** The category this bar belongs to. Becomes the layer name. */
  name: string;
  value: number;
}

export interface DotMark {
  cx: number;
  cy: number;
  r: number;
  name: string;
  value: number;
}

export interface ArcMark {
  cx: number;
  cy: number;
  r: number;
  /** Inner radius as a share of r, 0 to 1. */
  inner: number;
  /** Radians, clockwise from 3 o'clock. */
  start: number;
  end: number;
  name: string;
  value: number;
  color: string;
}

export interface SeriesLayout {
  name: string;
  color: string;
  bars: RectMark[];
  /** Open polylines as flat [x, y, ...] lists. A gap in the data starts a new one. */
  lines: number[][];
  /** Closed polygons under each line, down to the zero line. */
  areas: number[][];
  dots: DotMark[];
  arcs: ArcMark[];
}

export interface LegendItem {
  x: number;
  y: number;
  size: number;
  color: string;
  label: TextMark;
}

export interface ChartLayout {
  type: ChartType;
  width: number;
  height: number;
  /** Frame fill, or null for a clear frame. */
  background: string | null;
  /** The colour the chart is designed to sit on. The preview uses it when the frame is clear. */
  backdrop: string;
  plot: Rect;
  grid: LineMark[];
  axis: LineMark[];
  ticks: TextMark[];
  categories: TextMark[];
  series: SeriesLayout[];
  values: TextMark[];
  legend: LegendItem[];
  /** Plain sentences about how the data was read. */
  notes: string[];
}

export const LABEL_SIZE = 11;
export const AREA_OPACITY = 0.22;
export const LINE_WEIGHT = 2;
const PAD = 16;
const GAP = 8;
const LEGEND_ROW = 18;
const LEGEND_SWATCH = 10;
const LINE_HEIGHT = 1.2;
const MAX_DOTS_ON_LINE = 30;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

const LIGHT_TEXT = '#FFFFFF';
const DARK_TEXT = '#12181F';

/** Dark or light text, whichever has the higher contrast on the fill. */
export function textOn(fill: string): string {
  const rgb = hexToRgb(fill);
  if (!rgb) return DARK_TEXT;
  const ratio = (text: string) => contrastRatio(hexToRgb(text) as RGB, rgb);
  return ratio(LIGHT_TEXT) > ratio(DARK_TEXT) ? LIGHT_TEXT : DARK_TEXT;
}

function label(x: number, y: number, text: string, anchor: TextMark['anchor'], baseline: TextMark['baseline'], color: string, weight: 400 | 500 = 400): TextMark {
  return { x, y, text, size: LABEL_SIZE, anchor, baseline, color, weight };
}

function layoutLegend(names: string[], colors: string[], x0: number, y0: number, maxWidth: number, color: string): { items: LegendItem[]; height: number } {
  const items: LegendItem[] = [];
  let x = x0;
  let y = y0;
  names.forEach((name, i) => {
    const text = fitText(name, LABEL_SIZE, Math.max(20, maxWidth - LEGEND_SWATCH - 6));
    const width = LEGEND_SWATCH + 6 + textWidth(text, LABEL_SIZE);
    if (x > x0 && x + width > x0 + maxWidth) {
      x = x0;
      y += LEGEND_ROW;
    }
    items.push({
      x,
      y: y + (LEGEND_ROW - LEGEND_SWATCH) / 2,
      size: LEGEND_SWATCH,
      color: colors[i],
      label: label(x + LEGEND_SWATCH + 6, y + LEGEND_ROW / 2, text, 'start', 'middle', color),
    });
    x += width + 16;
  });
  return { items, height: items.length === 0 ? 0 : y - y0 + LEGEND_ROW + GAP };
}

function blank(o: ChartOptions): ChartLayout {
  const chrome = CHROME[o.theme];
  return {
    type: o.type,
    width: o.width,
    height: o.height,
    background: o.background ? chrome.background : null,
    backdrop: chrome.background,
    plot: { x: PAD, y: PAD, w: Math.max(10, o.width - PAD * 2), h: Math.max(10, o.height - PAD * 2) },
    grid: [],
    axis: [],
    ticks: [],
    categories: [],
    series: [],
    values: [],
    legend: [],
    notes: [],
  };
}

function tidy(options: ChartOptions): ChartOptions {
  return {
    ...options,
    width: clamp(Math.round(options.width) || DEFAULT_CHART.width, 120, 4000),
    height: clamp(Math.round(options.height) || DEFAULT_CHART.height, 80, 4000),
    palette: options.palette.length > 0 ? options.palette : DEFAULT_CHART.palette,
  };
}

/** The smallest and largest value the value axis has to cover. Bars and areas always include zero. */
export function valueExtent(data: ChartData, type: ChartType, stacked: boolean): { min: number; max: number } {
  let min = Infinity;
  let max = -Infinity;
  if (type === 'bar' && stacked) {
    for (let i = 0; i < data.labels.length; i++) {
      let up = 0;
      let down = 0;
      for (const s of data.series) {
        const v = s.values[i];
        if (v === null || v === undefined) continue;
        if (v >= 0) up += v;
        else down += v;
      }
      min = Math.min(min, down);
      max = Math.max(max, up);
    }
  } else {
    for (const s of data.series) {
      for (const v of s.values) {
        if (v === null || v === undefined) continue;
        min = Math.min(min, v);
        max = Math.max(max, v);
      }
    }
  }
  if (min === Infinity) return { min: 0, max: 1 };
  if (type === 'bar' || type === 'area') return { min: Math.min(0, min), max: Math.max(0, max) };
  return { min, max };
}

/** Show every k-th label so neighbours do not run into each other. */
function labelStride(widest: number, step: number): number {
  if (step <= 0) return 1;
  return Math.max(1, Math.ceil((widest + 6) / step));
}

function seriesShell(name: string, color: string): SeriesLayout {
  return { name, color, bars: [], lines: [], areas: [], dots: [], arcs: [] };
}

function layoutHorizontalBars(data: ChartData, o: ChartOptions): ChartLayout {
  const chrome = CHROME[o.theme];
  const out = blank(o);
  const n = data.labels.length;
  const m = data.series.length;
  const colors = data.series.map((_, j) => o.palette[j % o.palette.length]);

  let top = PAD;
  if (o.legend && m > 0) {
    const legend = layoutLegend(data.series.map((s) => s.name), colors, PAD, top, o.width - PAD * 2, chrome.text);
    out.legend = legend.items;
    top += legend.height;
  }

  const extent = valueExtent(data, 'bar', o.stacked);
  const labelRoom = o.axis ? Math.min(o.width * 0.3, data.labels.reduce((w, l) => Math.max(w, textWidth(l, LABEL_SIZE)), 0)) : 0;
  const left = PAD + (o.axis ? labelRoom + GAP : 0);
  const bottom = PAD + (o.axis ? LABEL_SIZE * LINE_HEIGHT + GAP : 0);
  const roughWidth = Math.max(10, o.width - left - PAD);
  const ticks = niceTicks(extent.min, extent.max, clamp(Math.round(roughWidth / 80), 2, 8));
  const tickText = ticks.values.map((v) => formatTick(v, ticks));
  let right = PAD;
  if (o.valueLabels && !o.stacked) {
    const widest = data.series.reduce((w, s) => s.values.reduce<number>((w2, v) => (v === null ? w2 : Math.max(w2, textWidth(formatValue(v), LABEL_SIZE))), w), 0);
    right = PAD + widest + 6;
  } else if (o.axis && tickText.length > 0) {
    right = Math.max(PAD, textWidth(tickText[tickText.length - 1], LABEL_SIZE) / 2 + 4);
  }
  const plot: Rect = { x: left, y: top, w: Math.max(10, o.width - left - right), h: Math.max(10, o.height - top - bottom) };
  out.plot = plot;

  const x = linearScale(ticks.min, ticks.max, plot.x, plot.x + plot.w);
  const zero = x(clamp(0, ticks.min, ticks.max));
  const band = bandScale(n, plot.y, plot.y + plot.h, 0.24, 0.12);

  ticks.values.forEach((v, i) => {
    if (o.grid) out.grid.push({ x1: x(v), y1: plot.y, x2: x(v), y2: plot.y + plot.h, color: chrome.grid });
    if (o.axis) out.ticks.push(label(x(v), plot.y + plot.h + GAP, tickText[i], 'middle', 'top', chrome.muted));
  });
  if (o.axis) {
    out.axis.push({ x1: zero, y1: plot.y, x2: zero, y2: plot.y + plot.h, color: chrome.axis });
    const stride = labelStride(LABEL_SIZE * LINE_HEIGHT - 4, band.step);
    data.labels.forEach((text, i) => {
      if (i % stride === 0) out.categories.push(label(plot.x - GAP, band.centre(i), fitText(text, LABEL_SIZE, labelRoom), 'end', 'middle', chrome.muted));
    });
  }

  const gap = !o.stacked && m > 1 && band.width / m > 6 ? 2 : 0;
  const barH = o.stacked ? band.width : (band.width - gap * (m - 1)) / Math.max(1, m);
  const up = data.labels.map(() => 0);
  const down = data.labels.map(() => 0);
  data.series.forEach((s, j) => {
    const series = seriesShell(s.name, colors[j]);
    for (let i = 0; i < n; i++) {
      const v = s.values[i];
      if (v === null || v === undefined) continue;
      const from = o.stacked ? (v >= 0 ? up[i] : down[i]) : 0;
      const to = from + v;
      if (o.stacked) {
        if (v >= 0) up[i] = to;
        else down[i] = to;
      }
      const a = x(from);
      const b = x(to);
      const rect: RectMark = { x: Math.min(a, b), y: band.position(i) + (o.stacked ? 0 : j * (barH + gap)), w: Math.abs(b - a), h: barH, name: data.labels[i], value: v };
      if (rect.w >= 0.01) series.bars.push(rect);
      if (!o.valueLabels) continue;
      const text = formatValue(v);
      const cy = rect.y + rect.h / 2;
      if (o.stacked) {
        if (rect.w >= textWidth(text, LABEL_SIZE) + 6 && rect.h >= LABEL_SIZE) out.values.push(label(rect.x + rect.w / 2, cy, text, 'middle', 'middle', textOn(colors[j]), 500));
      } else if (v >= 0) {
        out.values.push(label(rect.x + rect.w + 4, cy, text, 'start', 'middle', chrome.text, 500));
      } else {
        out.values.push(label(rect.x - 4, cy, text, 'end', 'middle', chrome.text, 500));
      }
    }
    out.series.push(series);
  });
  return out;
}

function layoutCartesian(data: ChartData, o: ChartOptions): ChartLayout {
  const chrome = CHROME[o.theme];
  const out = blank(o);
  const n = data.labels.length;
  const m = data.series.length;
  const colors = data.series.map((_, j) => o.palette[j % o.palette.length]);
  const bars = o.type === 'bar';
  const stacked = bars && o.stacked;

  let top = PAD;
  if (o.legend && m > 0) {
    const legend = layoutLegend(data.series.map((s) => s.name), colors, PAD, top, o.width - PAD * 2, chrome.text);
    out.legend = legend.items;
    top += legend.height;
  }
  // Room above the tallest mark for its value label.
  if (o.valueLabels && !stacked) top += LABEL_SIZE + 4;

  const bottom = PAD + (o.axis ? LABEL_SIZE * LINE_HEIGHT + GAP : 0);
  const plotH = Math.max(10, o.height - top - bottom);
  const extent = valueExtent(data, o.type, stacked);
  const ticks = niceTicks(extent.min, extent.max, clamp(Math.round(plotH / 48), 2, 8));
  const tickText = ticks.values.map((v) => formatTick(v, ticks));
  const left = PAD + (o.axis ? tickText.reduce((w, t) => Math.max(w, textWidth(t, LABEL_SIZE)), 0) + GAP : 0);

  // A scatter chart with numbers in the first column gets a real x axis.
  const xs = o.type === 'scatter' ? numericLabels(data.labels) : null;
  if (o.type === 'scatter' && !xs && n > 0) out.notes.push('The first column is not all numbers, so the points are spaced evenly.');
  const xTicks = xs ? niceTicks(Math.min.apply(null, xs), Math.max.apply(null, xs), clamp(Math.round((o.width - left - PAD) / 90), 2, 10)) : null;
  const xTickText = xTicks ? xTicks.values.map((v) => formatTick(v, xTicks)) : [];
  const right = xTicks && o.axis ? Math.max(PAD, textWidth(xTickText[xTickText.length - 1], LABEL_SIZE) / 2 + 4) : PAD;

  const plot: Rect = { x: left, y: top, w: Math.max(10, o.width - left - right), h: plotH };
  out.plot = plot;
  const y = linearScale(ticks.min, ticks.max, plot.y + plot.h, plot.y);
  const zero = y(clamp(0, ticks.min, ticks.max));
  const band = bars ? bandScale(n, plot.x, plot.x + plot.w, 0.24, 0.12) : bandScale(n, plot.x, plot.x + plot.w, 0, 0);
  const xScale = xTicks ? linearScale(xTicks.min, xTicks.max, plot.x, plot.x + plot.w) : null;
  const xAt = (i: number) => (xScale && xs ? xScale(xs[i]) : band.centre(i));

  ticks.values.forEach((v, i) => {
    if (o.grid) out.grid.push({ x1: plot.x, y1: y(v), x2: plot.x + plot.w, y2: y(v), color: chrome.grid });
    if (o.axis) out.ticks.push(label(plot.x - GAP, y(v), tickText[i], 'end', 'middle', chrome.muted));
  });
  if (o.axis) {
    out.axis.push({ x1: plot.x, y1: zero, x2: plot.x + plot.w, y2: zero, color: chrome.axis });
    const labelY = plot.y + plot.h + GAP;
    if (xTicks && xScale) {
      xTicks.values.forEach((v, i) => out.categories.push(label(xScale(v), labelY, xTickText[i], 'middle', 'top', chrome.muted)));
    } else {
      const widest = data.labels.reduce((w, l) => Math.max(w, textWidth(l, LABEL_SIZE)), 0);
      const stride = labelStride(Math.min(widest, 120), band.step);
      data.labels.forEach((text, i) => {
        if (i % stride === 0) out.categories.push(label(band.centre(i), labelY, fitText(text, LABEL_SIZE, 120), 'middle', 'top', chrome.muted));
      });
    }
  }

  const gap = !stacked && m > 1 && band.width / m > 6 ? 2 : 0;
  const barW = stacked ? band.width : (band.width - gap * (m - 1)) / Math.max(1, m);
  const up = data.labels.map(() => 0);
  const down = data.labels.map(() => 0);

  data.series.forEach((s, j) => {
    const series = seriesShell(s.name, colors[j]);
    if (bars) {
      for (let i = 0; i < n; i++) {
        const v = s.values[i];
        if (v === null || v === undefined) continue;
        const from = stacked ? (v >= 0 ? up[i] : down[i]) : 0;
        const to = from + v;
        if (stacked) {
          if (v >= 0) up[i] = to;
          else down[i] = to;
        }
        const a = y(from);
        const b = y(to);
        const rect: RectMark = { x: band.position(i) + (stacked ? 0 : j * (barW + gap)), y: Math.min(a, b), w: barW, h: Math.abs(b - a), name: data.labels[i], value: v };
        if (rect.h >= 0.01) series.bars.push(rect);
        if (!o.valueLabels) continue;
        const text = formatValue(v);
        const cx = rect.x + rect.w / 2;
        if (stacked) {
          if (rect.h >= LABEL_SIZE + 4) out.values.push(label(cx, rect.y + rect.h / 2, text, 'middle', 'middle', textOn(colors[j]), 500));
        } else if (v >= 0) {
          out.values.push(label(cx, rect.y - 3, text, 'middle', 'bottom', chrome.text, 500));
        } else {
          out.values.push(label(cx, rect.y + rect.h + 3, text, 'middle', 'top', chrome.text, 500));
        }
      }
    } else {
      // Split the series into runs of neighbouring points; an empty cell breaks the line.
      const runs: Array<Array<{ x: number; y: number; i: number; v: number }>> = [];
      let run: Array<{ x: number; y: number; i: number; v: number }> = [];
      for (let i = 0; i < n; i++) {
        const v = s.values[i];
        if (v === null || v === undefined) {
          if (run.length > 0) runs.push(run);
          run = [];
          continue;
        }
        run.push({ x: xAt(i), y: y(v), i, v });
      }
      if (run.length > 0) runs.push(run);

      const dotRadius = o.type === 'scatter' ? 4 : 3;
      for (const points of runs) {
        const flat: number[] = [];
        for (const p of points) flat.push(p.x, p.y);
        const joined = o.type !== 'scatter' && points.length > 1;
        if (joined) series.lines.push(flat);
        if (joined && o.type === 'area') series.areas.push(flat.concat([points[points.length - 1].x, zero, points[0].x, zero]));
        const dotted = o.type === 'scatter' || !joined || (o.type === 'line' && n <= MAX_DOTS_ON_LINE);
        for (const p of points) {
          if (dotted) series.dots.push({ cx: p.x, cy: p.y, r: dotRadius, name: data.labels[p.i], value: p.v });
          if (o.valueLabels) out.values.push(label(p.x, p.y - dotRadius - 3, formatValue(p.v), 'middle', 'bottom', chrome.text, 500));
        }
      }
    }
    out.series.push(series);
  });
  return out;
}

function layoutDonut(data: ChartData, o: ChartOptions): ChartLayout {
  const chrome = CHROME[o.theme];
  const out = blank(o);
  const first = data.series[0];
  if (!first) return out;
  if (data.series.length > 1) out.notes.push(`A donut shows one series. This one uses "${first.name}".`);

  const slices: Array<{ name: string; value: number; color: string }> = [];
  let left = 0;
  first.values.forEach((v, i) => {
    if (v === null || v === undefined) return;
    if (v <= 0) {
      left++;
      return;
    }
    slices.push({ name: data.labels[i], value: v, color: o.palette[slices.length % o.palette.length] });
  });
  if (left > 0) out.notes.push(`${pluralize(left, 'value')} at or below zero left out: a donut can only show positive parts.`);

  let top = PAD;
  if (o.legend && slices.length > 0) {
    const legend = layoutLegend(slices.map((s) => s.name), slices.map((s) => s.color), PAD, top, o.width - PAD * 2, chrome.text);
    out.legend = legend.items;
    top += legend.height;
  }
  const room = Math.max(10, Math.min(o.width - PAD * 2, o.height - top - PAD));
  const r = room / 2;
  const cx = o.width / 2;
  const cy = top + (o.height - top - PAD) / 2;
  out.plot = { x: cx - r, y: cy - r, w: r * 2, h: r * 2 };

  const inner = 0.6;
  const total = slices.reduce((sum, s) => sum + s.value, 0);
  const series = seriesShell(first.name, o.palette[0]);
  let angle = -Math.PI / 2;
  for (const s of slices) {
    const sweep = (s.value / total) * Math.PI * 2;
    series.arcs.push({ cx, cy, r, inner, start: angle, end: angle + sweep, name: s.name, value: s.value, color: s.color });
    if (o.valueLabels) {
      const share = (s.value / total) * 100;
      const text = `${formatNumber(share, share < 10 && Math.round(share) !== share ? 1 : 0)}%`;
      const mid = angle + sweep / 2;
      const at = (r * (1 + inner)) / 2;
      // Only label slices wide enough to hold the text.
      if (sweep * at >= textWidth(text, LABEL_SIZE) + 4) out.values.push(label(cx + at * Math.cos(mid), cy + at * Math.sin(mid), text, 'middle', 'middle', textOn(s.color), 500));
    }
    angle += sweep;
  }
  out.series.push(series);
  return out;
}

/** Lay out a chart. Pure: the same data and options always give the same model. */
export function layoutChart(data: ChartData, options: ChartOptions): ChartLayout {
  const o = tidy(options);
  if (o.type === 'donut') return layoutDonut(data, o);
  if (o.type === 'bar' && o.horizontal) return layoutHorizontalBars(data, o);
  return layoutCartesian(data, o);
}

/** How many layers the chart becomes on the canvas, not counting groups. */
export function countMarks(layout: ChartLayout): number {
  let count = layout.grid.length + layout.axis.length + layout.ticks.length + layout.categories.length + layout.values.length + layout.legend.length * 2;
  for (const s of layout.series) count += s.bars.length + s.lines.length + s.areas.length + s.dots.length + s.arcs.length;
  return count;
}

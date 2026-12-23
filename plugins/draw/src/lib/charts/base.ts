// The parts every chart shares: the room left on the sheet, the title and legend, axes with their labels, and bars.
import { fitText, textWidth, wrapText } from '../textMetrics';
import { bandScale, linearScale, niceStep, niceTicks, type Ticks } from '../scale';
import { polylinePath, type Point, type Rect } from '../geometry';
import { assignColors, CHROME, MAX_COLORS, paletteSize, textOn, type Chrome } from './color';
import { writeTick, writeValue, type Unit } from './format';
import type { Anchor, Baseline, Mark, MarkGroup, RectMark, TextMark } from './scene';
import type { ChartOptions, LegendPlace, SortOrder } from './types';

/** The gap in px that keeps two touching fills apart. */
export const SEAM = 2;

export interface Sheet {
  o: ChartOptions;
  ink: Chrome;
  /** Size of ordinary labels. */
  fs: number;
  /** What is left of the sheet to draw in. */
  box: Rect;
  unit: Unit;
  groups: MarkGroup[];
  /** Drawn last, over everything: title and legend. */
  top: MarkGroup[];
  notes: string[];
  hints: string[];
  count: string;
}

export function newSheet(o: ChartOptions, unit: Unit): Sheet {
  const ink = CHROME[o.theme];
  const pad = o.background ? Math.round(Math.min(24, Math.max(6, Math.min(o.width, o.height) * 0.055))) : 0;
  const sheet: Sheet = { o, ink, fs: o.textSize, box: { x: pad, y: pad, w: Math.max(1, o.width - pad * 2), h: Math.max(1, o.height - pad * 2) }, unit, groups: [], top: [], notes: [], hints: [], count: '' };
  if (o.title.trim() !== '') {
    const size = Math.round(sheet.fs * 1.35);
    const lines = wrapText(o.title.trim(), size, sheet.box.w, 2);
    sheet.top.push({ name: 'Title', marks: lines.map((l, i) => text(l, sheet.box.x, sheet.box.y + i * size * 1.3, sheet.ink.text, size, 'start', 'top', 500)) });
    takeTop(sheet, lines.length * size * 1.3 + sheet.fs * 0.9);
  }
  return sheet;
}

export function takeTop(s: Sheet, h: number): void {
  s.box = { x: s.box.x, y: s.box.y + h, w: s.box.w, h: Math.max(1, s.box.h - h) };
}

export function add(s: Sheet, name: string, marks: Mark[]): void {
  if (marks.length > 0) s.groups.push({ name, marks });
}

export function text(value: string, x: number, y: number, color: string, size: number, anchor: Anchor = 'start', baseline: Baseline = 'top', weight: 400 | 500 = 400): TextMark {
  return { kind: 'text', text: value, x, y, size, weight, color, anchor, baseline };
}

export const value = (s: Sheet, v: number): string => writeValue(v, s.o.format, s.unit);

/** One colour per series. A series keeps its colour when another one is taken away. */
export function seriesColors(s: Sheet, places: ReadonlyArray<number>): string[] {
  const size = paletteSize(s.o.palette);
  const fits = places.every((p) => p < size);
  const at = fits ? places.slice() : places.map((_, i) => i);
  const all = assignColors(s.o.palette, Math.max.apply(null, at.concat([0])) + 1, s.o.theme);
  if (at.some((p) => p >= size)) s.notes.push(`There are more series than the palette has colours, so ${at.filter((p) => p >= size).length === 1 ? 'the last one is' : 'the last ones are'} grey.`);
  return at.map((p) => all[p]);
}

/** The colour of one bar when a label is picked out: that one keeps its colour, the rest step back. */
export function pickOut(s: Sheet, label: string, color: string): string {
  const wanted = s.o.highlight.trim().toLowerCase();
  return wanted === '' || label.trim().toLowerCase() === wanted ? color : s.ink.rest;
}

/** The order to draw rows in. Ties keep the order of the table. */
export function sortRows(sort: SortOrder, labels: ReadonlyArray<string>, size: (row: number) => number): number[] {
  const order = labels.map((_, i) => i);
  if (sort === 'name') order.sort((a, b) => (labels[a].toLowerCase() < labels[b].toLowerCase() ? -1 : labels[a].toLowerCase() > labels[b].toLowerCase() ? 1 : a - b));
  if (sort === 'high') order.sort((a, b) => size(b) - size(a) || a - b);
  if (sort === 'low') order.sort((a, b) => size(a) - size(b) || a - b);
  return order;
}

// ---- Legend ----

export interface LegendItem {
  label: string;
  color: string;
  shape?: 'square' | 'line' | 'dot' | 'tick' | 'none';
  /** A number set at the right edge of the row, when the legend is a list at the side. */
  value?: string;
}

function swatch(s: Sheet, item: LegendItem, x: number, middle: number): Mark[] {
  const size = Math.round(s.fs * 0.9);
  const name = item.label;
  if (item.shape === 'none') return [];
  if (item.shape === 'line') return [{ kind: 'line', name, x1: x, y1: middle, x2: x + size + 2, y2: middle, color: item.color, weight: Math.max(2, s.o.stroke), cap: 'round' }];
  if (item.shape === 'tick') return [{ kind: 'line', name, x1: x + size / 2, y1: middle - size / 2, x2: x + size / 2, y2: middle + size / 2, color: item.color, weight: 2 }];
  if (item.shape === 'dot') return [{ kind: 'dot', name, cx: x + size / 2, cy: middle, r: size / 2, fill: item.color }];
  return [{ kind: 'rect', name, x, y: middle - size / 2, w: size, h: size, fill: item.color, r: [2, 2, 2, 2] }];
}

const markWidth = (s: Sheet, item: LegendItem): number => (item.shape === 'none' ? 0 : Math.round(s.fs * 0.9) + (item.shape === 'line' ? 8 : 6));

/** Put the legend at its place and take that room off the sheet. */
export function legend(s: Sheet, items: ReadonlyArray<LegendItem>, place: LegendPlace, centred = false): void {
  if (place === 'none' || place === 'direct' || items.length === 0) return;
  const row = Math.round(s.fs * 1.65);
  const marks: Mark[] = [];
  if (place === 'right') {
    const numbers = items.some((i) => i.value !== undefined);
    const wide = items.reduce((m, i) => Math.max(m, textWidth(i.value || '', s.fs, 500)), 0);
    const names = items.reduce((m, i) => Math.max(m, markWidth(s, i) + textWidth(i.label, s.fs)), 0);
    const w = Math.min(s.box.w * 0.46, names + (numbers ? wide + 16 : 0) + 2);
    const line = Math.min(numbers ? row * 1.15 : row, s.box.h / items.length);
    const x = s.box.x + s.box.w - w;
    const from = centred ? s.box.y + (s.box.h - line * items.length) / 2 : s.box.y;
    items.forEach((item, i) => {
      const middle = from + line * (i + 0.5);
      marks.push(...swatch(s, item, x, middle));
      const room = w - markWidth(s, item) - (numbers ? wide + 10 : 0);
      marks.push(text(fitText(item.label, s.fs, room), x + markWidth(s, item), middle, s.ink.muted, s.fs, 'start', 'middle'));
      if (item.value) marks.push(text(item.value, x + w, middle, s.ink.text, s.fs, 'end', 'middle', 500));
    });
    s.box = { x: s.box.x, y: s.box.y, w: Math.max(1, s.box.w - w - s.fs * 2), h: s.box.h };
    s.top.push({ name: 'Legend', marks });
    return;
  }
  // Rows of items from the left, as many as it takes.
  const rows: Array<Array<{ item: LegendItem; label: string; w: number }>> = [[]];
  let used = 0;
  for (const item of items) {
    const words = item.value ? `${item.label} ${item.value}` : item.label;
    const label = fitText(words, s.fs, Math.min(s.box.w - markWidth(s, item), s.fs * 18));
    const w = markWidth(s, item) + textWidth(label, s.fs);
    if (used > 0 && used + w > s.box.w) {
      rows.push([]);
      used = 0;
    }
    rows[rows.length - 1].push({ item, label, w });
    used += w + s.fs * 1.5;
  }
  const h = rows.length * row;
  const y = place === 'top' ? s.box.y : s.box.y + s.box.h - h;
  rows.forEach((list, r) => {
    const full = list.reduce((sum, e) => sum + e.w, 0) + (list.length - 1) * s.fs * 1.5;
    let x = s.box.x + (centred ? Math.max(0, (s.box.w - full) / 2) : 0);
    const middle = y + row * (r + 0.5);
    for (const e of list) {
      marks.push(...swatch(s, e.item, x, middle));
      marks.push(text(e.label, x + markWidth(s, e.item), middle, s.ink.muted, s.fs, 'start', 'middle'));
      x += e.w + s.fs * 1.5;
    }
  });
  const gap = Math.round(s.fs * 0.9);
  s.box = { x: s.box.x, y: place === 'top' ? s.box.y + h + gap : s.box.y, w: s.box.w, h: Math.max(1, s.box.h - h - gap) };
  s.top.push({ name: 'Legend', marks });
}

/** Bring a legend at the right closer to a round chart that is narrower than the room it was given. */
export function pullLegend(s: Sheet, by: number): void {
  const shift = Math.floor(by);
  if (s.o.legend !== 'right' || shift <= 0) return;
  for (const g of s.top) {
    if (g.name !== 'Legend') continue;
    for (const m of g.marks) {
      if (m.kind === 'line') {
        m.x1 -= shift;
        m.x2 -= shift;
      } else if (m.kind === 'dot') m.cx -= shift;
      else if (m.kind === 'rect' || m.kind === 'text') m.x -= shift;
    }
  }
}

// ---- Axes ----

export interface Axis {
  ticks: Ticks;
  write: (v: number) => string;
  /** What is measured, written above the axis. */
  title?: string;
  /** Colour and shape of the marks that belong to this axis, when there are two. */
  mark?: LegendItem;
}

/** The value axis of a chart. Bars grow from zero, so theirs always holds zero unless the person says otherwise. */
export function valueAxis(s: Sheet, low: number, high: number, zero: boolean, room: number, title?: string, unit: Unit = s.unit): Axis {
  const o = s.o;
  let lo = isFinite(low) ? low : 0;
  let hi = isFinite(high) ? high : 1;
  // A line whose lowest value is near zero reads better from zero too.
  if (zero || (lo > 0 && lo < hi * 0.35)) lo = Math.min(0, lo);
  if (zero || (hi < 0 && hi > lo * 0.35)) hi = Math.max(0, hi);
  if (o.min !== null) lo = o.min;
  if (o.max !== null) hi = o.max;
  if (lo >= hi) hi = lo + (o.step || 1);
  const target = Math.max(2, Math.min(6, Math.round(room / (s.fs * 4.4))));
  let ticks = niceTicks(lo, hi, target);
  // Round steps can come out finer than asked for. A wider one keeps the gridlines quiet, as long as a few are left.
  for (let fewer = target - 1; fewer > 1 && ticks.values.length > target + 1; fewer--) {
    const wider = niceTicks(lo, hi, fewer);
    if (wider.values.length < 4) break;
    ticks = wider;
  }
  if (o.min !== null || o.max !== null || o.step !== null) {
    // Set ends are kept to the digit; the steps between them start at the lower end.
    let step = o.step !== null && o.step > 0 ? o.step : niceStep(hi - lo, target);
    while ((hi - lo) / step > 40) step *= 2;
    const from = o.min !== null ? o.min : Math.floor(lo / step + 1e-9) * step;
    const to = o.max !== null ? o.max : from + Math.ceil((hi - from) / step - 1e-9) * step;
    const decimals = Math.min(6, Math.max(places(step), places(from), 0));
    const values: number[] = [];
    for (let i = 0; from + i * step <= to + step * 1e-6; i++) values.push(Number((from + i * step).toFixed(decimals)));
    if (values[values.length - 1] < to - step * 0.45) values.push(to);
    ticks = { min: from, max: to, step, decimals, values };
  }
  return { ticks, write: (v) => writeTick(v, ticks, o.format, unit), title };
}

/** How many decimals a number is written with, up to six. */
function places(v: number): number {
  const t = String(Number(v.toFixed(6)));
  const dot = t.indexOf('.');
  return dot === -1 ? 0 : t.length - dot - 1;
}

export interface Plot {
  /** The rectangle the marks are drawn in. */
  area: Rect;
  /** Px along the value axis. */
  v: (value: number) => number;
  v2: (value: number) => number;
  /** Px of the middle of row or column i. */
  c: (i: number) => number;
  /** Px along the other axis when it holds numbers too. */
  x: (value: number) => number;
  step: number;
  /** Values outside the axis are held at its edge. */
  clip: (value: number) => number;
}

export interface PlotSpec {
  horizontal?: boolean;
  value: Axis;
  second?: Axis;
  labels?: string[];
  /** Labels in a sequence, such as dates, may be thinned out. Names may not. */
  sequence?: boolean;
  /** Points sit on the ends of the axis, as in a line chart, rather than in the middle of a band. */
  edges?: boolean;
  x?: Axis;
  /** Extra room beyond the end of the longest bar, for its number. */
  head?: { value: number; low?: number; px: number };
  /** Room kept free on the right, for names at the end of lines. */
  right?: number;
  hideZeroLine?: boolean;
}

const MONTHS = /^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/i;

/** Dates, years, hours and running numbers: labels a reader can fill in when some are left out. */
export function isSequence(labels: ReadonlyArray<string>): boolean {
  if (labels.length < 4) return false;
  const hits = labels.filter((l) => /\d/.test(l) || MONTHS.test(l.trim()) || /^(mon|tue|wed|thu|fri|sat|sun)/i.test(l.trim())).length;
  return hits >= labels.length * 0.8;
}

/** Whether any label ends in an ellipsis. */
const shortened = (lines: string[][]): boolean => lines.some((l) => l[l.length - 1].slice(-1) === '\u2026');

/** How to set labels under columns `step` px apart: on one line, on several, thinned out or shortened. None gets wider than `cap`. */
export function fitLabels(labels: ReadonlyArray<string>, step: number, fs: number, sequence: boolean, most = 2, cap = Infinity): { lines: string[][]; every: number; cut: boolean } {
  const gap = fs * (sequence ? 0.75 : 0.5);
  const widest = labels.reduce((m, l) => Math.max(m, textWidth(l, fs)), 0);
  if (widest + gap <= step && widest <= cap) return { lines: labels.map((l) => [l]), every: 1, cut: false };
  if (sequence) {
    const lines = labels.map((l) => wrapText(l, fs, cap, most));
    return { lines, every: Math.max(1, Math.ceil((Math.min(widest, cap) + gap) / Math.max(0.01, step))), cut: shortened(lines) };
  }
  const room = Math.min(cap, step - gap);
  if (room >= fs * 2.6) {
    const lines = labels.map((l) => wrapText(l, fs, room, most));
    return { lines, every: 1, cut: shortened(lines) };
  }
  return { lines: labels.map((l) => [fitText(l, fs, fs * 6)]), every: Math.max(1, Math.ceil((Math.min(widest, fs * 6) + gap) / Math.max(0.01, step))), cut: true };
}

/** Lay out the axes, draw gridlines and labels, and hand back the scales. */
export function plot(s: Sheet, spec: PlotSpec): Plot {
  const { fs, ink, o } = s;
  const box = s.box;
  const axisOn = o.axis;
  const ticks = spec.value.ticks;
  const written = ticks.values.map(spec.value.write);
  const widest = written.reduce((m, t) => Math.max(m, textWidth(t, fs)), 0);
  const pad = Math.round(fs * 0.7);
  // The widest a label on the end of a line may get. Half of it needs room beside the plot.
  const endWidth = fs * 8;
  const labels = spec.labels || [];
  const n = labels.length;
  const grid: Mark[] = [];
  const axis: Mark[] = [];
  const words: Mark[] = [];
  const titles: Mark[] = [];

  let titleRoom = 0;
  const wantTitles = spec.value.title || (spec.second && spec.second.title);
  if (wantTitles) titleRoom = Math.round(fs * 1.9);

  if (!spec.horizontal) {
    const second = spec.second ? spec.second.ticks.values.map(spec.second.write) : [];
    const secondWide = second.reduce((m, t) => Math.max(m, textWidth(t, fs)), 0);
    const left = axisOn ? widest + pad : 0;
    let right = Math.max(spec.right || 0, axisOn && spec.second ? secondWide + pad : 0);
    const xWritten = spec.x ? spec.x.ticks.values.map(spec.x.write) : [];
    if (spec.x && xWritten.length > 0) right = Math.max(right, textWidth(xWritten[xWritten.length - 1], fs) / 2);
    // The last label of a line sits under the last point, so half of it reaches past the plot.
    if (spec.edges && n > 1) right = Math.max(right, Math.min(textWidth(labels[n - 1], fs), endWidth) / 2);
    let leftRoom = left;
    if (spec.edges && n > 1) leftRoom = Math.max(left, Math.min(textWidth(labels[0], fs), endWidth) / 2);
    const wide = Math.max(1, box.w - leftRoom - right);
    const step = spec.edges ? wide / Math.max(1, n - 1) : wide / Math.max(1, n);
    const fitted = fitLabels(labels, step, fs, spec.sequence === true, box.h > fs * 16 ? 3 : 2, spec.edges ? endWidth : Infinity);
    if (fitted.cut) s.hints.push('Some labels were shortened to fit. A wider chart gives them more room.');
    const tall = fitted.lines.reduce((m, l) => Math.max(m, l.length), 0);
    const xTitle = spec.x && spec.x.title ? Math.round(fs * 1.7) : 0;
    const bottom = (n > 0 ? pad + tall * fs * 1.3 : spec.x && axisOn ? pad + fs * 1.3 : axisOn ? fs * 0.6 : 0) + xTitle;
    let headroom = axisOn ? fs * 0.6 : 0;
    const height = Math.max(1, box.h - titleRoom - bottom);
    let foot = 0;
    if (spec.head) {
      const span = ticks.max - ticks.min || 1;
      const over = ((ticks.max - Math.min(ticks.max, spec.head.value)) / span) * height;
      headroom = Math.max(headroom, spec.head.px - over);
      if (spec.head.low !== undefined && spec.head.low < 0) foot = Math.max(0, spec.head.px - ((Math.max(ticks.min, spec.head.low) - ticks.min) / span) * height);
    }
    const area: Rect = { x: box.x + leftRoom, y: box.y + titleRoom + headroom, w: wide, h: Math.max(1, height - headroom - foot) };
    const v = linearScale(ticks.min, ticks.max, area.y + area.h, area.y);
    const v2 = spec.second ? linearScale(spec.second.ticks.min, spec.second.ticks.max, area.y + area.h, area.y) : v;
    const band = bandScale(n, area.x, area.x + area.w, 0, 0);
    const c = spec.edges ? (i: number) => (n > 1 ? area.x + (i * area.w) / (n - 1) : area.x + area.w / 2) : band.centre;
    const x = spec.x ? linearScale(spec.x.ticks.min, spec.x.ticks.max, area.x, area.x + area.w) : (q: number) => q;

    const zero = Math.min(ticks.max, Math.max(ticks.min, 0));
    // On a very flat chart only every second or third number has the height it needs.
    const rise = ticks.values.length > 1 ? Math.abs(v(ticks.values[1]) - v(ticks.values[0])) : Infinity;
    const skip = Math.max(1, Math.ceil((fs * 1.15) / Math.max(0.01, rise)));
    ticks.values.forEach((t, i) => {
      if (i % skip !== 0) return;
      const y = v(t);
      if (o.grid && Math.abs(t - zero) > 1e-12) grid.push({ kind: 'line', name: 'Gridline', x1: area.x, y1: y, x2: area.x + area.w, y2: y, color: ink.grid, weight: 1 });
      if (axisOn) words.push(text(written[i], area.x - pad - (leftRoom - left), y, ink.muted, fs, 'end', 'middle'));
    });
    if (axisOn && spec.second) spec.second.ticks.values.forEach((t, i) => i % skip === 0 && words.push(text(second[i], area.x + area.w + pad, v2(t), ink.muted, fs, 'start', 'middle')));
    if (spec.x) {
      const xWide = xWritten.reduce((m, t) => Math.max(m, textWidth(t, fs)), 0);
      const pitch = xWritten.length > 1 ? Math.abs(x(spec.x.ticks.values[1]) - x(spec.x.ticks.values[0])) : Infinity;
      const every = Math.max(1, Math.ceil((xWide + fs * 0.5) / Math.max(0.01, pitch)));
      spec.x.ticks.values.forEach((t, i) => {
        const at = x(t);
        if (o.grid) grid.push({ kind: 'line', name: 'Gridline', x1: at, y1: area.y, x2: at, y2: area.y + area.h, color: ink.grid, weight: 1 });
        if (axisOn && i % every === 0) words.push(text(xWritten[i], at, area.y + area.h + pad, ink.muted, fs, 'middle', 'top'));
      });
      if (spec.x.title) titles.push(text(fitText(spec.x.title, fs, area.w), area.x + area.w, box.y + box.h, ink.muted, fs, 'end', 'bottom'));
    }
    if (!spec.hideZeroLine) axis.push({ kind: 'line', name: 'Axis', x1: area.x, y1: v(zero), x2: area.x + area.w, y2: v(zero), color: ink.axis, weight: 1 });
    fitted.lines.forEach((lines, i) => {
      if (i % fitted.every !== 0) return;
      lines.forEach((l, k) => words.push(text(l, c(i), area.y + area.h + foot + pad + k * fs * 1.3, ink.muted, fs, 'middle', 'top')));
    });
    const titled = (a: Axis, at: number, end: boolean) => {
      if (!a.title) return;
      const mark = a.mark ? markWidth(s, a.mark) : 0;
      const label = fitText(a.title, fs, box.w * 0.46);
      const from = end ? at - mark - textWidth(label, fs) : at;
      const middle = box.y + fs * 0.65;
      if (a.mark) titles.push(...swatch(s, a.mark, from, middle));
      titles.push(text(label, end ? at : from + mark, middle, ink.muted, fs, end ? 'end' : 'start', 'middle'));
    };
    if (titleRoom > 0) {
      titled(spec.value, box.x, false);
      if (spec.second) titled(spec.second, box.x + box.w, true);
    }
    flush();
    return { area, v, v2, c, x, step, clip };
  }

  // Bars that run to the right: names in a column on the left, numbers along the bottom.
  const rowRoom = (box.h - titleRoom) / Math.max(1, n);
  const cap = Math.min(box.w * 0.4, fs * 16);
  const lines = labels.map((l) => (textWidth(l, fs) <= cap ? [l] : wrapText(l, fs, cap, rowRoom >= fs * 3.2 ? 2 : 1)));
  if (lines.some((l) => l[l.length - 1].charAt(l[l.length - 1].length - 1) === '\u2026')) s.hints.push('Some labels were shortened to fit.');
  const names = lines.reduce((m, l) => l.reduce((k, t) => Math.max(k, textWidth(t, fs)), m), 0);
  const left = n > 0 ? names + pad * 1.4 : 0;
  const bottom = axisOn ? pad + fs * 1.3 : 0;
  const rightWords = axisOn ? textWidth(written[written.length - 1] || '', fs) / 2 : 0;
  const wide = Math.max(1, box.w - left - rightWords);
  let over = 0;
  let under = 0;
  if (spec.head) {
    const span = ticks.max - ticks.min || 1;
    over = Math.max(0, spec.head.px - rightWords - ((ticks.max - Math.min(ticks.max, spec.head.value)) / span) * wide);
    if (spec.head.low !== undefined && spec.head.low < 0) under = Math.max(0, spec.head.px - ((Math.max(ticks.min, spec.head.low) - ticks.min) / span) * wide);
  }
  const area: Rect = { x: box.x + left + under, y: box.y + titleRoom, w: Math.max(1, wide - over - under), h: Math.max(1, box.h - titleRoom - bottom) };
  const v = linearScale(ticks.min, ticks.max, area.x, area.x + area.w);
  const band = bandScale(n, area.y, area.y + area.h, 0, 0);
  const zero = Math.min(ticks.max, Math.max(ticks.min, 0));
  // Numbers along the bottom that would touch are thinned out evenly.
  const pitch = ticks.values.length > 1 ? Math.abs(v(ticks.values[1]) - v(ticks.values[0])) : Infinity;
  const every = Math.max(1, Math.ceil((widest + fs) / Math.max(0.01, pitch)));
  ticks.values.forEach((t, i) => {
    const at = v(t);
    if (o.grid && Math.abs(t - zero) > 1e-12) grid.push({ kind: 'line', name: 'Gridline', x1: at, y1: area.y, x2: at, y2: area.y + area.h, color: ink.grid, weight: 1 });
    if (axisOn && i % every === 0) words.push(text(written[i], at, area.y + area.h + pad, ink.muted, fs, 'middle', 'top'));
  });
  axis.push({ kind: 'line', name: 'Axis', x1: v(zero), y1: area.y, x2: v(zero), y2: area.y + area.h, color: ink.axis, weight: 1 });
  const thin = Math.max(1, Math.ceil((fs * 1.25) / band.step));
  if (thin > 1) s.hints.push('Not every label fits. A taller chart shows them all.');
  lines.forEach((list, i) => {
    if (i % thin !== 0) return;
    list.forEach((l, k) => words.push(text(l, box.x + names, band.centre(i) + (k - (list.length - 1) / 2) * fs * 1.25, ink.text, fs, 'end', 'middle')));
  });
  if (titleRoom > 0 && spec.value.title) titles.push(text(fitText(spec.value.title, fs, area.w), v(zero), box.y + fs * 0.65, ink.muted, fs, 'start', 'middle'));
  flush();
  return { area, v, v2: v, c: band.centre, x: (q) => q, step: band.step, clip };

  function clip(q: number): number {
    return Math.min(ticks.max, Math.max(ticks.min, q));
  }
  function flush(): void {
    add(s, 'Gridlines', grid);
    s.top.unshift({ name: 'Axis titles', marks: titles }, { name: 'Axis labels', marks: words });
    s.top.unshift({ name: 'Axis', marks: axis });
  }
}

/** Say so when values reach past an axis the person has set. */
export function noteCut(s: Sheet, p: Axis, values: ReadonlyArray<number | null>): void {
  const out = values.filter((v) => v !== null && (v > p.ticks.max + 1e-9 || v < p.ticks.min - 1e-9)).length;
  if (out > 0) s.notes.push(`${out === 1 ? '1 value reaches' : `${out} values reach`} past the end of the axis and ${out === 1 ? 'is' : 'are'} cut off there.`);
}

export function noteZero(s: Sheet, p: Axis): void {
  if (p.ticks.min > 0) s.notes.push('The axis does not start at zero, so the lengths of the bars exaggerate the differences.');
}

// ---- Bars ----

/** How thick a bar is in a band of `step` px, with a cap so that three bars do not become three slabs. */
export const barSize = (o: ChartOptions, step: number, cap = 64): number => Math.max(1, Math.min(cap, step * (1 - Math.min(90, Math.max(0, o.gap)) / 100)));

/**
 * A bar from a to b px along the value axis, `size` px thick around `mid` on the other one. Only the end the data
 * reaches is rounded, so the bar stands flat on its baseline.
 */
export function bar(s: Sheet, horizontal: boolean, mid: number, size: number, a: number, b: number, fill: string, name: string, round: 'end' | 'both' | 'none' = 'end'): RectMark {
  const lo = Math.min(a, b);
  const length = Math.max(0.5, Math.abs(b - a));
  const radius = round === 'none' ? 0 : Math.min(s.o.radius, size / 2, round === 'both' ? length / 2 : length);
  const far = radius;
  const near = round === 'both' ? radius : 0;
  if (horizontal) {
    const right = b >= a;
    return { kind: 'rect', name, x: lo, y: mid - size / 2, w: length, h: size, fill, r: right ? [near, far, far, near] : [far, near, near, far] };
  }
  const up = b <= a;
  return { kind: 'rect', name, x: mid - size / 2, y: lo, w: size, h: length, fill, r: up ? [far, far, near, near] : [near, near, far, far] };
}

// ---- Labels that must not run into each other ----

export class Crowd {
  private boxes: Rect[] = [];
  skipped = 0;

  constructor(private bounds: Rect) {}

  /** Keep a part of the drawing free of labels. */
  block(r: Rect): void {
    this.boxes.push(r);
  }

  free(r: Rect): boolean {
    const b = this.bounds;
    if (r.x < b.x - 0.5 || r.y < b.y - 0.5 || r.x + r.w > b.x + b.w + 0.5 || r.y + r.h > b.y + b.h + 0.5) return false;
    return !this.boxes.some((o) => r.x < o.x + o.w && o.x < r.x + r.w && r.y < o.y + o.h && o.y < r.y + r.h);
  }

  /** The first place that is free, which is then taken, or -1. */
  take(places: ReadonlyArray<Rect>): number {
    for (let i = 0; i < places.length; i++) {
      if (this.free(places[i])) {
        this.boxes.push(places[i]);
        return i;
      }
    }
    this.skipped++;
    return -1;
  }
}

/** Whether a straight line passes through a rectangle (Liang and Barsky's clipping test). */
export function crosses(a: Point, b: Point, r: Rect): boolean {
  let t0 = 0;
  let t1 = 1;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const edges: Array<[number, number]> = [
    [-dx, a.x - r.x],
    [dx, r.x + r.w - a.x],
    [-dy, a.y - r.y],
    [dy, r.y + r.h - a.y],
  ];
  for (const [p, q] of edges) {
    if (p === 0) {
      if (q < 0) return false;
      continue;
    }
    const t = q / p;
    if (p < 0) t0 = Math.max(t0, t);
    else t1 = Math.min(t1, t);
  }
  return t0 <= t1;
}

/** Whether any of these lines, given as points with gaps, runs through a rectangle. */
export function anyCrosses(lines: ReadonlyArray<ReadonlyArray<Point | null>>, r: Rect): boolean {
  return lines.some((line) => line.some((p, i) => i > 0 && p !== null && line[i - 1] !== null && crosses(line[i - 1] as Point, p, r)));
}

export const textRect = (t: string, size: number, x: number, y: number, anchor: Anchor, baseline: Baseline): Rect => {
  const w = textWidth(t, size) + 2;
  const h = size * 1.15;
  return { x: x - 1 - (anchor === 'middle' ? (w - 2) / 2 : anchor === 'end' ? w - 2 : 0), y: y - (baseline === 'middle' ? h / 2 : baseline === 'bottom' ? h : 0), w, h };
};

/** Move points on a line apart until each has `gap` px, staying inside lo..hi. Order is kept. */
export function spread(wanted: ReadonlyArray<number>, gap: number, lo: number, hi: number): number[] {
  const order = wanted.map((_, i) => i).sort((a, b) => wanted[a] - wanted[b] || a - b);
  const at = order.map((i) => Math.min(hi, Math.max(lo, wanted[i])));
  const need = Math.min(gap, order.length > 1 ? (hi - lo) / (order.length - 1) : gap);
  for (let i = 1; i < at.length; i++) at[i] = Math.max(at[i], at[i - 1] + need);
  if (at.length > 0 && at[at.length - 1] > hi) {
    at[at.length - 1] = hi;
    for (let i = at.length - 2; i >= 0; i--) at[i] = Math.min(at[i], at[i + 1] - need);
  }
  const out: number[] = [];
  order.forEach((i, k) => {
    out[i] = at[k];
  });
  return out;
}

export const flat = (points: ReadonlyArray<Point>): number[] => {
  const out: number[] = [];
  for (const p of points) out.push(p.x, p.y);
  return out;
};

export const straight = (points: ReadonlyArray<Point>, close = false): string => polylinePath(flat(points), close);

export { MAX_COLORS, textOn, textWidth, fitText };
export const low = (list: ReadonlyArray<number | null>): number => list.reduce<number>((m, v) => (v === null ? m : Math.min(m, v)), Infinity);
export const high = (list: ReadonlyArray<number | null>): number => list.reduce<number>((m, v) => (v === null ? m : Math.max(m, v)), -Infinity);
